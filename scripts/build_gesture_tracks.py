"""Author wrist trajectories on the existing CC0 rig. Output is shared by its four body variants."""

import json
from pathlib import Path

import numpy as np
from build_dorm_assets import GLB, OUT
from resident_motion import arm_pose, basis

model = GLB.read(OUT / "resident-0.glb")
ids = {n["name"]: i for i, n in enumerate(model.g["nodes"])}
# Deliberate holds separate the anticipation, reach, accent, and recovery.
gestures = {
    "seated_ease": (
        "sit",
        9.6,
        [
            (0.09, 0.60, 0.23),
            (0.04, 0.62, 0.24),
            (-0.04, 0.64, 0.20),
            (-0.07, 0.65, 0.22),
            (-0.05, 0.64, 0.21),
            (0.04, 0.61, 0.22),
            (0.09, 0.60, 0.23),
        ],
    ),
    "shelf_reach": (
        "idle",
        3.5,
        [
            (0.20, 0.95, 0.15),
            (0.21, 1.18, 0.29),
            (0.16, 1.40, 0.32),
            (0.14, 1.39, 0.34),
            (0.14, 1.38, 0.32),
            (0.13, 1.23, 0.31),
            (0.12, 1.14, 0.25),
        ],
    ),
    "seated_rest": (
        "sit",
        10.4,
        [
            (0.20, 0.60, 0.19),
            (0.19, 0.60, 0.20),
            (0.16, 0.64, 0.23),
            (0.13, 0.73, 0.22),
            (0.12, 0.74, 0.21),
            (0.17, 0.63, 0.21),
            (0.20, 0.60, 0.19),
        ],
    ),
    "adjust_sleeve": (
        "idle",
        5.2,
        [
            (0.22, 0.88, 0.09),
            (0.18, 0.94, 0.15),
            (0.01, 1.05, 0.23),
            (-0.09, 1.08, 0.23),
            (-0.06, 1.06, 0.22),
            (0.13, 0.97, 0.14),
            (0.22, 0.88, 0.09),
        ],
    ),
    "relaxed": (
        "idle",
        7.6,
        [
            (0.24, 0.88, 0.08),
            (0.25, 0.89, 0.09),
            (0.22, 0.94, 0.10),
            (0.15, 1.01, 0.14),
            (0.14, 1.01, 0.15),
            (0.21, 0.92, 0.10),
            (0.24, 0.88, 0.08),
        ],
    ),
    "consider": (
        "idle",
        6.8,
        [
            (0.16, 1.03, 0.17),
            (0.14, 1.04, 0.18),
            (0.08, 1.30, 0.16),
            (0.045, 1.43, 0.12),
            (0.056, 1.42, 0.13),
            (0.13, 1.15, 0.18),
            (0.16, 1.03, 0.17),
        ],
    ),
    "explain": (
        "idle",
        3.7,
        [
            (0.19, 1.01, 0.2),
            (0.14, 1.12, 0.22),
            (0.31, 1.27, 0.33),
            (0.35, 1.24, 0.31),
            (0.27, 1.13, 0.24),
            (0.16, 1.14, 0.22),
            (0.19, 1.01, 0.2),
        ],
    ),
    "board": (
        "idle",
        4.9,
        [
            (0.19, 1.06, 0.19),
            (0.2, 1.26, 0.34),
            (0.24, 1.45, 0.41),
            (0.12, 1.41, 0.43),
            (0.19, 1.36, 0.42),
            (0.10, 1.34, 0.42),
            (0.19, 1.06, 0.19),
        ],
    ),
    "lookout": (
        "idle",
        6.2,
        [
            (0.23, 0.87, 0.11),
            (0.25, 0.89, 0.1),
            (0.18, 1.11, 0.2),
            (0.09, 1.48, 0.15),
            (0.1, 1.48, 0.15),
            (0.2, 1.12, 0.2),
            (0.23, 0.87, 0.11),
        ],
    ),
    "seated_explain": (
        "sit",
        3.7,
        [
            (0.2, 0.70, 0.20),
            (0.17, 0.80, 0.25),
            (0.30, 1.00, 0.29),
            (0.32, 0.96, 0.32),
            (0.23, 0.82, 0.26),
            (0.16, 0.79, 0.24),
            (0.2, 0.70, 0.20),
        ],
    ),
    "seated_listen": (
        "sit",
        6.8,
        [
            (0.21, 0.68, 0.17),
            (0.19, 0.68, 0.19),
            (0.11, 0.93, 0.17),
            (0.045, 1.15, 0.09),
            (0.058, 1.13, 0.12),
            (0.15, 0.78, 0.2),
            (0.21, 0.68, 0.17),
        ],
    ),
}


def build():
    tracks = {}
    for name, (base, duration, keys) in gestures.items():
        pose = basis(model, next(c for c in model.g["animations"] if c["name"] == base))
        names = {}
        times = np.linspace(0, duration, 37)
        for t in times:
            k = t / duration * (len(keys) - 1)
            i = min(int(k), len(keys) - 2)
            u = k - i
            u = u * u * (3 - 2 * u)
            target = np.array(keys[i]) * (1 - u) + np.array(keys[i + 1]) * u
            for side in ("R", "L"):
                if side == "R":
                    p = target * [-1, 1, 1]
                else:
                    moving = (target - np.array(keys[0])) * [0.26, 0.18, 0.25]
                    p = np.array([0.20, 0.61 if base == "sit" else 0.89, 0.15]) + moving
                    if name == "adjust_sleeve":
                        p += (
                            np.array([-0.07, 0.18, 0.09])
                            * np.sin(np.pi * t / duration) ** 2
                        )
                rotations, _ = arm_pose(pose, ids, side, p)
                for joint, q in rotations.items():
                    values = names.setdefault(
                        model.g["nodes"][joint]["name"].replace(".", ""), []
                    )
                    if values and np.dot(values[-1], q) < 0:
                        q = -q
                    values.append(q.round(6).tolist())
        tracks[name] = dict(base=base, duration=duration, rotations=names)
    destination = (
        Path(__file__).resolve().parents[1] / "frontend/src/world/gestureTracks.json"
    )
    destination.write_text(
        json.dumps(tracks, separators=(",", ":")) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    build()
