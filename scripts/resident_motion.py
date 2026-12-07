"""Author dormitory-specific joint animation in model space for the CC0 human rig."""

import copy
import math
import numpy as np


def unit(v):
    return v / max(np.linalg.norm(v), 1e-10)


def qmul(a, b):
    a, b = np.asarray(a), np.asarray(b)
    return unit(
        np.r_[
            a[3] * b[:3] + b[3] * a[:3] + np.cross(a[:3], b[:3]),
            a[3] * b[3] - a[:3] @ b[:3],
        ]
    )


def conjugate(q):
    return np.r_[-q[:3], q[3]]


def rotate(q, v):
    return v + 2 * np.cross(q[:3], np.cross(q[:3], v) + q[3] * v)


def basis(asset, clip):
    """Sample the base clip's initial pose and accumulate its hierarchy."""
    nodes = asset.g["nodes"]
    locals_ = [
        {
            k: np.array(n.get(k, default))
            for k, default in [
                ("translation", [0.0, 0.0, 0.0]),
                ("rotation", [0.0, 0.0, 0.0, 1.0]),
                ("scale", [1.0, 1.0, 1.0]),
            ]
        }
        for n in nodes
    ]
    for channel in clip["channels"]:
        target = channel["target"]
        if target["path"] in locals_[target["node"]]:
            locals_[target["node"]][target["path"]] = asset.array(
                clip["samplers"][channel["sampler"]]["output"]
            )[0].astype(float)
    parents = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
    world = {}

    def visit(i):
        if i in world:
            return world[i]
        p, q, s = (
            visit(parents[i])
            if i in parents
            else (np.zeros(3), np.array([0.0, 0.0, 0.0, 1.0]), np.ones(3))
        )
        t = locals_[i]
        world[i] = (
            p + rotate(q, t["translation"] * s),
            qmul(q, t["rotation"]),
            s * t["scale"],
        )
        return world[i]

    for i in range(len(nodes)):
        visit(i)
    return locals_, world, parents


def arm_pose(skeleton, ids, side, target):
    """Two-bone IK, bending the elbow outwards and toward the floor."""
    locals_, world, parents = skeleton
    upper, forearm, hand = (
        ids[name + "." + side] for name in ["UpperArm", "LowerArm", "Palm"]
    )
    p = world[upper][0]
    u = world[forearm][0] - p
    v = world[hand][0] - world[forearm][0]
    l1, l2 = np.linalg.norm(u), np.linalg.norm(v)
    desired = np.array(target) - p
    axis = unit(desired)
    distance = np.clip(np.linalg.norm(desired), abs(l1 - l2) + 1e-6, l1 + l2 - 0.001)
    along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance)
    pole = np.array([0.34 if side == "L" else -0.34, -0.86, -0.23])
    elbow = (
        p
        + along * axis
        + np.sqrt(max(0, l1 * l1 - along * along)) * unit(pole - axis * (axis @ pole))
    )
    palm = p + distance * axis

    def between(a, b):
        a, b = unit(a), unit(b)
        return unit(np.r_[np.cross(a, b), 1 + np.dot(a, b)])

    shoulder_delta = between(u, elbow - p)
    shoulder_world = qmul(shoulder_delta, world[upper][1])
    qw = qmul(conjugate(world[parents[upper]][1]), shoulder_world)
    elbow_delta = between(rotate(shoulder_delta, v), palm - elbow)
    forearm_world = qmul(elbow_delta, qmul(shoulder_delta, world[forearm][1]))
    return {upper: qw, forearm: qmul(conjugate(shoulder_world), forearm_world)}, palm


def handheld(asset, room, source):
    name = source + "_1"
    original = next(n for n in room.g["nodes"] if n["name"] == name)
    origin = np.array(room.g["asset"]["extras"]["propOrigins"][name])
    primitives = []
    for p in room.g["meshes"][original["mesh"]]["primitives"]:
        color = copy.deepcopy(room.g["materials"][p["material"]])
        try:
            mat = asset.g["materials"].index(color)
        except ValueError:
            mat = len(asset.g["materials"])
            asset.g["materials"].append(color)
        attrs = dict(
            POSITION=asset.accessor(
                room.array(p["attributes"]["POSITION"]) - origin, "VEC3"
            ),
            NORMAL=asset.accessor(room.array(p["attributes"]["NORMAL"]), "VEC3"),
        )
        primitives.append(
            dict(
                attributes=attrs,
                material=mat,
                indices=asset.accessor(
                    room.array(p["indices"]).ravel(), "SCALAR", "<u4"
                ),
            )
        )
    mesh = len(asset.g["meshes"])
    asset.g["meshes"].append(dict(name="Handheld" + source, primitives=primitives))
    node = len(asset.g["nodes"])
    asset.g["nodes"].append(dict(name="Held" + source, mesh=mesh, scale=[0, 0, 0]))
    asset.g["scenes"][0]["nodes"].append(node)
    return node


def extend_clips(asset, clips, room, track):
    by_name = {c["name"]: c for c in clips}
    ids = {n["name"]: i for i, n in enumerate(asset.g["nodes"])}
    # The source sitting clip shifts the pelvis backward during the descent.
    for name in ["sit", "sit_down", "stand_up"]:
        clip = by_name[name]
        end = max(float(asset.array(s["input"])[-1, 0]) for s in clip["samplers"])
        z0, z1 = {"sit": (0.20, 0.20), "sit_down": (0, 0.20), "stand_up": (0.20, 0)}[
            name
        ]
        track(
            clip,
            0,
            "translation",
            [0, min(0.8, end), end] if end > 0.8 else [0, end],
            [[0, 0, z0], [0, 0, z1], [0, 0, z1]]
            if end > 0.8
            else [[0, 0, z0], [0, 0, z1]],
            "VEC3",
        )
    for name in ["idle", "listen", "walk"]:
        clip = by_name[name]
        duration = max(float(asset.array(s["input"])[-1, 0]) for s in clip["samplers"])
        times = [
            0,
            duration * 0.67,
            duration * 0.67 + 0.055,
            duration * 0.67 + 0.16,
            duration,
        ]
        track(
            clip,
            ids["BaseHuman"],
            "weights",
            times,
            np.array([[0, 0, b] for b in [0, 0, 1, 0, 0]]).ravel(),
            "SCALAR",
        )
    props = {
        kind: handheld(asset, room, kind)
        for kind in ["Book", "Phone", "Bottle", "Snack", "Laundry"]
    }

    def social(name, rotations, expression=None):
        clip = copy.deepcopy(by_name["idle"])
        clip["name"] = name
        for bone, axis, angles in rotations:
            node = ids[bone]
            frames = []
            for degrees in angles:
                theta = np.deg2rad(degrees) / 2
                r = np.r_[np.zeros(3), np.cos(theta)]
                r[axis] = np.sin(theta)
                frames.append(qmul(asset.g["nodes"][node]["rotation"], r))
            track(
                clip, node, "rotation", np.linspace(0, 2.4, len(frames)), frames, "VEC4"
            )
        if expression:
            track(
                clip,
                ids["BaseHuman"],
                "weights",
                np.linspace(0, 2.4, len(expression)),
                np.array(expression).ravel(),
                "SCALAR",
            )
        clips.append(clip)

    social("nodding", [("Head", 0, [0, 12, 1, 8, 0])])
    social(
        "laughing",
        [("Head", 0, [0, -9, -5, -11, -2, 0]), ("Torso", 0, [0, 5, 2, 5, 1, 0])],
        [
            [0, 0, 0],
            [0.8, 0.8, 0.4],
            [1, 0.3, 0.2],
            [1, 0.9, 0.3],
            [0.6, 0.3, 0],
            [0, 0, 0],
        ],
    )
    for name in ["lying", "sleeping"]:
        clip = copy.deepcopy(by_name["idle"])
        clip["name"] = name
        # In the bed frame the blanket is at y=0; head points toward +Z, face up.
        track(clip, 0, "rotation", [0, 3.2], [[0, 2**-0.5, 2**-0.5, 0]] * 2, "VEC4")
        track(
            clip,
            0,
            "translation",
            [0, 1.6, 3.2],
            [[0, 0.135, -0.85], [0, 0.145, -0.85], [0, 0.135, -0.85]],
            "VEC3",
        )
        track(
            clip,
            ids["BaseHuman"],
            "weights",
            [0, 3.2],
            [0, 0, 1 if name == "sleeping" else 0] * 2,
            "SCALAR",
        )
        clips.append(clip)
    # Targets are wrist positions in physical meters. Hand-held geometry follows
    # the solved wrists, including their reach limit.
    actions = {
        "typing": ("sit", None, 1.0),
        "reading": ("sit", "Book", 3.2),
        "using_phone": ("sit", "Phone", 2.4),
        "drinking": ("sit", "Bottle", 3.3),
        "eating": ("sit", "Snack", 3.0),
        "tidy": ("idle", "Laundry", 2.7),
        "wash": ("idle", None, 1.7),
        "gesturing": ("idle", None, 2.7),
        "shrugging": ("idle", None, 2.1),
    }
    for name, (pose, prop, duration) in actions.items():
        clip = copy.deepcopy(by_name[pose])
        clip["name"] = name
        skeleton = basis(asset, clip)
        tracks = {}
        prop_pos = []
        prop_q = []
        times = np.linspace(0, duration, 13)
        for t in times:
            phase = 2 * math.pi * t / duration
            wave = np.sin(phase)
            lift = (1 - np.cos(phase)) * 0.5
            wrists = {}
            for side, s in [("L", 1), ("R", -1)]:
                if name == "typing":
                    target = [
                        s * 0.15,
                        0.862 + 0.023 * np.sin(phase + s),
                        0.36 + 0.027 * s * wave,
                    ]
                elif name == "reading":
                    target = [s * 0.106, 0.99 + 0.016 * wave, 0.22]
                elif name == "using_phone":
                    target = [s * (0.043 + 0.01 * wave), 1.02, 0.25 + s * 0.01]
                elif name == "drinking":
                    target = (
                        [s * 0.11, 0.86 + 0.39 * lift, 0.22 - 0.35 * lift]
                        if s < 0
                        else [0.24, 0.68, -0.02]
                    )
                elif name == "eating":
                    target = (
                        [-0.10, 0.88 + 0.36 * lift, 0.22 - 0.34 * lift]
                        if s < 0
                        else [0.22, 0.66, 0.035]
                    )
                elif name == "tidy":
                    target = [s * 0.18, 0.91 + 0.24 * lift, 0.32 + 0.07 * wave]
                elif name == "wash":
                    target = [s * (0.055 + 0.025 * wave), 0.94 + 0.035 * s * wave, 0.40]
                elif name == "gesturing":
                    target = [
                        s * (0.22 + 0.11 * lift),
                        1.01 + 0.19 * lift,
                        0.13 + 0.14 * s * wave,
                    ]
                else:
                    target = [
                        s * (0.26 + 0.13 * lift),
                        0.86 + 0.33 * lift,
                        0.07 + 0.09 * lift,
                    ]
                joints, wrists[side] = arm_pose(skeleton, ids, side, target)
                for joint, q in joints.items():
                    tracks.setdefault(joint, []).append(q)
            if prop:
                angle = {
                    "Book": 33,
                    "Phone": 55,
                    "Snack": -20 * lift,
                    "Bottle": -68 * lift,
                    "Laundry": 12 * wave,
                }[prop]
                if prop in ["Book", "Phone", "Laundry"]:
                    p = (wrists["L"] + wrists["R"]) / 2 + [0, 0.019, 0.012]
                else:
                    p = wrists["R"] + [0.024, 0.04, 0]
                prop_pos.append(p)
                prop_q.append(
                    [
                        math.sin(math.radians(angle / 2)),
                        0,
                        0,
                        math.cos(math.radians(angle / 2)),
                    ]
                )
        for joint, qs in tracks.items():
            # Choose consistent quaternion signs for interpolation.
            for i in range(1, len(qs)):
                if np.dot(qs[i - 1], qs[i]) < 0:
                    qs[i] = -qs[i]
            track(clip, joint, "rotation", times, qs, "VEC4")
        if prop:
            node = props[prop]
            track(clip, node, "scale", [0, duration], [[1, 1, 1], [1, 1, 1]], "VEC3")
            track(clip, node, "translation", times, prop_pos, "VEC3")
            track(clip, node, "rotation", times, prop_q, "VEC4")
        if name == "eating":
            track(
                clip,
                ids["BaseHuman"],
                "weights",
                times,
                np.array(
                    [[0, 0.2 + 0.23 * abs(np.sin(4 * t)), 0] for t in times]
                ).ravel(),
                "SCALAR",
            )
        clips.append(clip)
