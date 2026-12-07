"""Facial detail for Quaternius' existing head. Model-space forward is -Y."""

import math
import numpy as np


NAMES = [
    "Smile",
    "JawOpen",
    "Blink",
    "Frown",
    "Surprise",
    "LookRight",
    "LookLeft",
    "LookUp",
    "LookDown",
]


def indices_of_brows(points, indices):
    """Identify the two detached eyebrow islands; the scalp shares their material."""
    welded, back = np.unique(np.round(points, 7), axis=0, return_inverse=True)
    links = [set() for _ in welded]
    for tri in back[indices]:
        for vertex in tri:
            links[vertex].update(tri)
    seen = set()
    brows = set()
    for i in range(len(welded)):
        if i in seen:
            continue
        stack = [i]
        component = set()
        while stack:
            current = stack.pop()
            if current not in component:
                component.add(current)
                stack.extend(links[current] - component)
        seen.update(component)
        coords = welded[list(component)]
        if coords[:, 1].max() < -0.0017 and min(coords[:, 2]) > 0.0448:
            brows.update(component)
    mask = np.isin(back, list(brows))
    if not np.any(mask):
        raise ValueError("Expected independent eyebrow geometry")
    return mask


def facial_detail(asset, clips):
    doc = asset.g
    mesh = doc["meshes"][0]
    component_names = [m["name"] for m in doc["materials"]]
    dark = next(
        p for p in mesh["primitives"] if component_names[p["material"]] == "Eyes"
    )
    pos = asset.array(dark["attributes"]["POSITION"])
    faces = asset.array(dark["indices"]).reshape(-1, 3)
    eye = pos[:, 2] > 0.044
    eye_faces = eye[faces].all(axis=1)
    if not eye_faces.any() or not np.all(eye[faces].any(axis=1) == eye_faces):
        raise ValueError("Unexpected eye topology")
    dark["indices"] = asset.accessor(faces[~eye_faces].ravel(), "SCALAR", "<u4")
    zeros = {}

    def delta(data):
        if np.any(data):
            return {"POSITION": asset.accessor(data, "VEC3")}
        count = len(data)
        if count not in zeros:
            zeros[count] = len(doc["accessors"])
            doc["accessors"].append(
                dict(
                    componentType=5126,
                    type="VEC3",
                    count=count,
                    min=[0, 0, 0],
                    max=[0, 0, 0],
                )
            )
        return {"POSITION": zeros[count]}

    for p in mesh["primitives"]:
        v = asset.array(p["attributes"]["POSITION"])
        f = asset.array(p["indices"]).reshape(-1, 3)
        frown = np.zeros_like(v)
        surprise = np.zeros_like(v)
        x = np.abs(v[:, 0])
        material = component_names[p["material"]]
        if material == "Hair":
            mask = indices_of_brows(v, f)
            inner = np.clip((0.00186 - x) / 0.00135, 0, 1)
            frown[mask, 2] = 0.00010 - 0.00044 * inner[mask]
            frown[mask, 0] = -np.sign(v[mask, 0]) * 0.00015 * inner[mask]
            surprise[mask, 2] = 0.00031 + 0.00016 * inner[mask]
        if material == "Skin":
            front = v[:, 1] < -0.00085
            lower = (
                np.exp(
                    -(
                        ((x - 0.00091) / 0.0008) ** 2
                        + ((v[:, 2] - 0.0424) / 0.00085) ** 2
                    )
                )
                * front
            )
            frown[:, 2] = -lower * 0.00034
            # Round the lips about their centre. Eyebrow lift conveys most
            # of this subtle expression on the low-resolution face.
            lip = (
                np.exp(-(((v[:, 2] - 0.04279) / 0.0005) ** 2))
                * np.exp(-((x / 0.00095) ** 4))
                * front
            )
            surprise[:, 0] = -v[:, 0] * lip * 0.24
            surprise[:, 2] = -lower * 0.00007
            brow = (
                np.exp(
                    -(
                        ((x - 0.00080) / 0.0009) ** 2
                        + ((v[:, 2] - 0.04512) / 0.00055) ** 2
                    )
                )
                * front
            )
            frown[:, 2] -= brow * 0.00014
            surprise[:, 2] += brow * 0.00019
        empty = delta(np.zeros_like(v))
        p["targets"] += [delta(frown), delta(surprise), empty, empty, empty, empty]

    def material(name, rgb):
        doc["materials"].append(
            dict(
                name=name,
                pbrMetallicRoughness=dict(
                    baseColorFactor=[*rgb, 1], roughnessFactor=0.56, metallicFactor=0
                ),
            )
        )
        return len(doc["materials"]) - 1

    def add(name, vertices, normals, tri, targets, rgb):
        vertices = np.array(vertices)
        n = len(vertices)
        joints = np.zeros((n, 4), dtype="<u2")
        joints[:, 0] = 7  # Quaternius Head joint, identical to the source eye weights
        weights = np.zeros((n, 4))
        weights[:, 0] = 1
        attrs = dict(
            POSITION=asset.accessor(vertices, "VEC3"),
            NORMAL=asset.accessor(normals, "VEC3"),
            JOINTS_0=asset.accessor(joints, "VEC4", "<u2"),
            WEIGHTS_0=asset.accessor(weights, "VEC4"),
        )
        mesh["primitives"].append(
            dict(
                material=material(name, rgb),
                attributes=attrs,
                indices=asset.accessor(np.array(tri).ravel(), "SCALAR", "<u4"),
                targets=[delta(x) for x in targets],
            )
        )

    # Retain the existing two ocular surfaces, tint the visible sclera, then fit
    # small iris/pupil caps to the front. Only the caps travel over the sclera.
    selected, order = np.unique(faces[eye_faces], return_inverse=True)
    coords = pos[selected].copy()
    norms = asset.array(dark["attributes"]["NORMAL"])[selected]
    centers = np.array(
        [
            (
                coords[(coords[:, 0] * side) > 0].min(0)
                + coords[(coords[:, 0] * side) > 0].max(0)
            )
            * 0.5
            for side in [-1, 1]
        ]
    )
    center = centers[(coords[:, 0] > 0).astype(int)]
    zero = np.zeros_like(coords)
    blink = zero.copy()
    blink[:, 2] = -(coords[:, 2] - center[:, 2]) * 0.98
    blink[:, 1] = 0.00029
    wide = zero.copy()
    wide[:, 2] = (coords[:, 2] - center[:, 2]) * 0.17
    narrow = -wide * 0.9
    add(
        "Sclera",
        coords,
        norms,
        order,
        [zero, zero, blink, narrow, wide, zero, zero, zero, zero],
        [0.71, 0.65, 0.56],
    )
    for name, size, radius, col in [
        ("Iris", 0.64, 0.00045, [0.105, 0.062, 0.031]),
        ("Pupil", 0.32, 0.000456, [0.008, 0.006, 0.005]),
    ]:
        ps = []
        ns = []
        cs = []
        tris = []
        for c in centers:
            # Local disk on a spherical shell, with a slight elliptical outline.
            index = len(ps)
            for i in range(21):
                phi = 2 * math.pi * (i - 1) / 20
                nx = size * math.cos(phi) if i else 0.0
                nz = size * math.sin(phi) if i else 0.0
                normal = np.array([nx, -math.sqrt(1 - nx * nx - nz * nz), nz])
                ns.append(normal)
                cs.append(c)
                ps.append(c + radius * normal)
                if i:
                    tris.append([index, index + i, index + 1 + i % 20])
        ps = np.array(ps)
        cs = np.array(cs)
        ns = np.array(ns)
        zero = np.zeros_like(ps)
        blink = zero.copy()
        blink[:, 2] = -(ps[:, 2] - cs[:, 2]) * 0.98
        blink[:, 1] = 0.00031
        wide = zero.copy()
        wide[:, 2] = (ps[:, 2] - cs[:, 2]) * 0.10
        poses = []
        for axis, sign, degrees in [(2, 1, 29), (2, -1, 29), (0, -1, 18), (0, 1, 18)]:
            theta = math.radians(degrees) * sign
            direction = np.eye(3)[axis]
            rotated = (
                ns * math.cos(theta)
                + np.cross(direction, ns) * math.sin(theta)
                + np.outer(ns @ direction, direction) * (1 - math.cos(theta))
            )
            poses.append((rotated - ns) * radius)
        add(name, ps, ns, tris, [zero, zero, blink, -wide, wide, *poses], col)
    # A narrow crease appears at full closure; on the rest pose its ribbon is
    # collapsed behind the skin so it cannot obscure the open eye.
    eyelids = []
    closure = []
    lid_faces = []
    for c in centers:
        first = len(eyelids)
        for i, u in enumerate(np.linspace(-1, 1, 11)):
            closed = c + np.array(
                [u * 0.00048, -0.00051 + 0.000055 * u * u, -0.00008 * (1 - u * u)]
            )
            hidden = closed + [0, 0.00069, 0]
            for border in [-1, 1]:
                eyelids.append(hidden)
                closure.append(
                    closed + [0, 0, border * 0.000025 * (1 - u * u)] - hidden
                )
            if i:
                b = first + i * 2
                lid_faces.extend([[b - 2, b, b + 1], [b - 2, b + 1, b - 1]])
    zero = np.zeros_like(eyelids)
    add(
        "LidCrease",
        eyelids,
        np.tile([0, -1, 0], (len(eyelids), 1)),
        lid_faces,
        [zero, zero, closure, zero, zero, zero, zero, zero, zero],
        [0.12, 0.068, 0.045],
    )
    # A thin, curved mouth interior follows the original lip seam. Its height
    # opens with the existing JawOpen control and the rounded surprise shape.
    ring = np.linspace(0, 2 * math.pi, 21)[:-1]
    h = np.r_[0, np.sin(ring)]
    u = np.r_[0, np.cos(ring)]
    coords = np.column_stack(
        (0.00061 * u, -0.002475 + 0.00025 * u * u, 0.04264 + 0.000011 * h)
    )
    tri = [[0, i + 1, 1 + (i + 1) % 20] for i in range(20)]
    zero = np.zeros_like(coords)
    jaw = zero.copy()
    surprise = zero.copy()
    frown = zero.copy()
    smile = zero.copy()
    jaw[:, 2] = h * 0.00019 - 0.00016
    surprise[:, 0] = -u * 0.00023
    surprise[:, 2] = h * 0.00014 - 0.000065
    surprise[:, 1] = -0.00004 * np.abs(u)
    frown[:, 2] = -0.00024 * u * u
    smile[:, 2] = 0.00022 * u * u
    add(
        "LipInterior",
        coords,
        np.tile([0, -1, 0], (len(coords), 1)),
        tri,
        [smile, jaw, zero, frown, surprise, zero, zero, zero, zero],
        [0.09, 0.035, 0.028],
    )
    old = len(mesh["weights"])
    new = len(NAMES)
    # glTF stores animation morph output as flattened [frame][target]. Widen
    # each referenced sampler exactly once, even across derived animation clips.
    converted = {}
    for clip in clips:
        for channel in clip["channels"]:
            if channel["target"]["path"] != "weights":
                continue
            sampler = clip["samplers"][channel["sampler"]]
            key = sampler["output"]
            if key not in converted:
                values = asset.array(key).reshape(-1, old)
                converted[key] = asset.accessor(
                    np.pad(values, ((0, 0), (0, new - old))).ravel(), "SCALAR"
                )
            sampler["output"] = converted[key]
    mesh["weights"] = [0] * new
    mesh["extras"]["targetNames"] = NAMES
