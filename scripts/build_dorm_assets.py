"""Rebuild the dormitory GLBs. Requires numpy and Pillow; run from any directory."""

import copy
import argparse
import hashlib
import io
import json
import math
import struct
import urllib.request
from collections import defaultdict
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".local/asset-build"
OUT = ROOT / "frontend/public/assets"
SOURCE = "https://raw.githubusercontent.com/druboni/find-the-cat/0ee6eb153807ebff3c50cdff5778830b74e36b5a/assets/"
CACHE.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)


def source(local, remote):
    path = CACHE / local
    if not path.exists():
        path.write_bytes(urllib.request.urlopen(SOURCE + remote, timeout=40).read())
    expected = {
        "person.glb": "48536b0e0ea375f0831dbf5154b4c2eafda8b6c9c19ba0996dd298f2fcc9164c",
        "floor.jpg": "59ddc1c1d488c82d455e994c2053b107d24e4eca0a80d63c925b65a97f874057",
        "wall.jpg": "440310f05af089f2c93353167573403cbc3f805948203237b5d26431eeb9e19c",
    }
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected[local]:
        raise ValueError(f"Source asset hash mismatch: {local}")
    return path


def color(hexcode):
    rgb = np.array(list(bytes.fromhex(hexcode))) / 255.0
    return np.where(
        rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4
    ).tolist() + [1]


class GLB:
    def __init__(self, doc=None, blob=b""):
        self.g = doc or dict(
            asset=dict(version="2.0", generator="COFATE dormitory asset builder"),
            scenes=[dict(nodes=[])],
            scene=0,
            nodes=[],
            buffers=[{}],
            meshes=[],
            accessors=[],
            bufferViews=[],
            materials=[],
        )
        self.blob = bytearray(blob)

    def view(self, data):
        self.blob.extend(b"\0" * (-len(self.blob) % 4))
        self.g["bufferViews"].append(
            dict(buffer=0, byteOffset=len(self.blob), byteLength=len(data))
        )
        self.blob.extend(data)
        return len(self.g["bufferViews"]) - 1

    def accessor(self, a, kind, dtype="<f4"):
        a = np.array(a, dtype=dtype)
        entry = dict(
            bufferView=self.view(a.tobytes()),
            componentType={"<f4": 5126, "<u4": 5125, "<u2": 5123}[dtype],
            type=kind,
            count=len(a),
        )
        if kind in ("VEC3", "SCALAR"):
            entry.update(
                min=np.atleast_1d(a.min(axis=0)).tolist(),
                max=np.atleast_1d(a.max(axis=0)).tolist(),
            )
        self.g["accessors"].append(entry)
        return len(self.g["accessors"]) - 1

    def array(self, i):
        acc = self.g["accessors"][i]
        v = self.g["bufferViews"][acc["bufferView"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
        dt = {5126: "<f4", 5123: "<u2", 5121: "u1", 5125: "<u4"}[acc["componentType"]]
        return np.frombuffer(
            bytes(self.blob),
            dtype=dt,
            count=acc["count"] * width,
            offset=v.get("byteOffset", 0) + acc.get("byteOffset", 0),
        ).reshape(-1, width)

    def save(self, path):
        self.g["buffers"][0]["byteLength"] = len(self.blob)
        data = json.dumps(self.g, separators=(",", ":")).encode()
        data += b" " * (-len(data) % 4)
        blob = bytes(self.blob) + b"\0" * (-len(self.blob) % 4)
        path.write_bytes(
            struct.pack("<4sII", b"glTF", 2, 28 + len(data) + len(blob))
            + struct.pack("<I4s", len(data), b"JSON")
            + data
            + struct.pack("<I4s", len(blob), b"BIN\0")
            + blob
        )

    @classmethod
    def read(cls, path):
        data = path.read_bytes()
        size = struct.unpack_from("<I", data, 12)[0]
        return cls(json.loads(data[20 : 20 + size]), data[28 + size :])


def dormitory():
    asset = GLB()
    g = asset.g
    palette = {
        "plaster": "E0DDD1",
        "teal": "51746D",
        "wood": "AF8762",
        "woodedge": "805F4B",
        "oak": "C6AB85",
        "metal": "48555C",
        "dark": "243640",
        "cream": "E6DBBE",
        "linen": "DDE5DE",
        "sage": "62857E",
        "blue": "738D9C",
        "clay": "AE7460",
        "ochre": "BC995F",
        "brass": "C09D69",
        "sky": "ABCBD3",
        "white": "F2EADB",
        "screen": "294756",
        "signal": "9FD7C5",
        "green": "688665",
        "olive": "94A57B",
        "black": "263033",
        "brick": "AB8375",
        "porcelain": "C2BAAF",
        "grout": "A39B90",
    }
    mats = {}
    for name, value in palette.items():
        mats[name] = len(g["materials"])
        mat = dict(
            name=name,
            pbrMetallicRoughness=dict(
                baseColorFactor=color(value),
                roughnessFactor=0.82,
                metallicFactor=0.28 if name in ["metal", "brass"] else 0,
            ),
        )
        if name in ("sky", "signal"):
            mat["emissiveFactor"] = [x * 0.48 for x in color(value)[:3]]
        g["materials"].append(mat)
    for filename, remote, name, shade in [
        ("floor.jpg", "textures/floor_wood.jpg", "floor", "FFFFFF"),
        ("wall.jpg", "textures/wall_plaster.jpg", "paint", "E4E1D6"),
    ]:
        im = Image.open(source(filename, remote)).convert("RGB")
        im.thumbnail((1024, 1024))
        stream = io.BytesIO()
        im.save(stream, format="JPEG", quality=83)
        view = asset.view(stream.getvalue())
        images = g.setdefault("images", [])
        images.append(dict(bufferView=view, mimeType="image/jpeg", name=remote))
        textures = g.setdefault("textures", [])
        textures.append(dict(source=len(images) - 1))
        mats[name] = len(g["materials"])
        g["materials"].append(
            dict(
                name=name,
                pbrMetallicRoughness=dict(
                    baseColorFactor=color(shade),
                    baseColorTexture=dict(index=len(textures) - 1),
                    roughnessFactor=0.92,
                    metallicFactor=0,
                ),
            )
        )
    batches = defaultdict(lambda: [[], [], [], []])
    group = "Architecture"

    def geom(mat, v, n, uv, f):
        verts, norms, tex, idx = batches[(group, mat)]
        idx.extend((np.array(f) + len(verts)).tolist())
        verts.extend(v)
        norms.extend(n)
        tex.extend(uv)

    def box(mat, x, y, z, w, h, d, r=0, rotation=None):
        half = np.array([w, h, d]) * 0.5
        radius = min(r, min(half) * 0.95)
        for a, b, c in [(0, 1, 2), (1, 2, 0), (2, 0, 1)]:
            for sign in [-1, 1]:

                def coords(axis):
                    if radius <= 0:
                        return [-half[axis], half[axis]]
                    return np.unique(
                        [
                            -half[axis],
                            -half[axis] + radius,
                            half[axis] - radius,
                            half[axis],
                        ]
                    )

                vx, vn, vu, faces = [], [], [], []
                uu, vv = coords(b), coords(c)
                for i, u in enumerate(uu):
                    for j, v in enumerate(vv):
                        p = np.zeros(3)
                        p[a] = half[a] * sign
                        p[b] = u
                        p[c] = v
                        if radius:
                            base = p.clip(-half + radius, half - radius)
                            normal = p - base
                            normal /= np.linalg.norm(normal)
                            p = base + normal * radius
                        else:
                            normal = np.zeros(3)
                            normal[a] = sign
                        if rotation is not None:
                            p = rotation @ p
                            normal = rotation @ normal
                        vert = p + [x, y, z]
                        vx.append(vert)
                        vn.append(normal)
                        vu.append([vert[b] / 2.4, vert[c] / 2.4])
                        if i and j:
                            k = i * len(vv) + j
                            q = [k - len(vv) - 1, k - 1, k, k - len(vv)]
                            if sign < 0:
                                q.reverse()
                            faces.extend([[q[0], q[1], q[2]], [q[0], q[2], q[3]]])
                geom(mat, vx, vn, vu, faces)

    def rod(mat, base, tip, r1, r2=None, n=12):
        origin = np.array(base)
        end = np.array(tip)
        axis = end - origin
        length = np.linalg.norm(axis)
        axis = axis / length
        u = np.cross(axis, [0, 0, 1] if abs(axis[2]) < 0.9 else [0, 1, 0])
        u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        r2 = r1 if r2 is None else r2
        pos = []
        norm = []
        uv = []
        faces = []
        for i in range(n):
            t = 2 * math.pi * i / n
            q = np.cos(t) * u + np.sin(t) * v
            for o, r in [(origin, r1), (end, r2)]:
                pos.append(o + r * q)
                norm.append(q)
                uv.append([i / n, float(len(pos) % 2)])
            j = 2 * i
            k = 2 * ((i + 1) % n)
            faces.extend([[j, k, j + 1], [k, k + 1, j + 1]])
        for k in range(1, n - 1):
            faces.extend([[0, (k + 1) * 2, k * 2], [1, k * 2 + 1, (k + 1) * 2 + 1]])
        geom(mat, pos, norm, uv, faces)

    box("woodedge", 0, -0.177, 0, 10.2, 0.3, 8.2, 0.04)
    box("porcelain", 0, -0.018, 0, 10, 0.036, 8)
    for x in np.arange(-4.8, 4.81, .6):
        box("grout", x, 0.001, 0, .009, .002, 8)
    for z in np.arange(-3.6, 3.61, .6):
        box("grout", 0, 0.001, z, 10, .002, .009)
    # North wall with three glazed bays; west side has an inset door.
    box("teal", 0, 0.49, -4, 10.1, 0.98, 0.16)
    box("paint", 0, 2.83, -4, 10.1, 0.44, 0.16)
    for x, w in [(-4.65, 0.7), (-1.55, 0.3), (1.55, 0.3), (4.65, 0.7)]:
        box("paint", x, 1.8, -4, w, 1.63, 0.16)
    for x in [-3, 0, 3]:
        box("sky", x, 1.82, -4.08, 2.72, 1.62, 0.035)
        for xx in [-1.36, 0, 1.36]:
            box("cream", x + xx, 1.8, -3.96, 0.065, 1.65, 0.1)
        for yy in [1, 1.95, 2.62]:
            box("cream", x, yy, -3.96, 2.75, 0.065, 0.1)
        box("oak", x, 0.95, -3.91, 2.96, 0.08, 0.3, 0.025)
        for j in range(5):
            box("cream", x, 2.57 - j * 0.052, -3.90, 2.72, 0.023, 0.056, 0.01)
        rod("brass", [x + 1.2, 1.66, -3.88], [x + 1.2, 2.58, -3.88], 0.008)
    box("paint", -5, 1.52, 0, 0.16, 3.05, 8.15)
    box("teal", -4.905, 0.44, 0, 0.045, 0.88, 8.15)
    group = "Door"
    for z in [-0.65, 0.65]:
        box("woodedge", -4.84, 1.12, z, 0.12, 2.24, 0.11)
    box("woodedge", -4.84, 2.23, 0, 0.12, 0.12, 1.41)
    box("oak", -4.84, 1.08, 0, 0.13, 2.16, 1.18, 0.04)
    box("sky", -4.76, 1.58, 0, 0.035, 0.43, 0.62, 0.04)
    rod("brass", [-4.74, 1.04, 0.44], [-4.63, 1.04, 0.44], 0.042)
    prop_origins = {}
    for side, x in enumerate([-1.43, 1.43]):
        group = f"Wardrobe_{side + 1}"
        box("woodedge", x, 1.04, -3.63, 0.91, 2.08, 0.56, 0.035)
        for sx in [-0.21, 0.21]:
            box("oak", x + sx, 1.05, -3.33, 0.407, 1.98, 0.04, 0.014)
            box("metal", x + sx * 0.28, 1.04, -3.28, 0.023, 0.22, 0.045, 0.009)
        box("oak", x, 0.80, -3.30, 0.80, 0.04, 0.31, 0.012)
        group = f"Laundry_{side + 1}"
        prop_origins[group] = [x, 0.858, -3.26]
        box("blue", x, 0.85, -3.26, 0.34, 0.052, 0.20, 0.025)
        for dx in [-0.107, 0.107]:
            box("sage", x + dx, 0.88, -3.27, 0.095, 0.018, 0.16, 0.008)
        box("cream", x, 0.882, -3.32, 0.095, 0.018, 0.044, 0.007)
    group = "Basin"
    box("wood", 0, 0.40, -3.63, 0.89, 0.80, 0.58, 0.025)
    box("cream", 0, 0.815, -3.58, 0.95, 0.07, 0.63, 0.024)
    for x in [-0.40, 0.40]:
        box("white", x, 0.875, -3.58, 0.065, 0.09, 0.50, 0.02)
    for z in [-3.80, -3.36]:
        box("white", 0, 0.875, z, 0.78, 0.09, 0.065, 0.02)
    rod("metal", [0.26, 0.85, -3.80], [0.26, 1.08, -3.80], 0.018)
    rod("metal", [0.26, 1.08, -3.80], [0.26, 1.08, -3.58], 0.018)
    rod("metal", [0.26, 1.08, -3.58], [0.26, 1.03, -3.58], 0.018)
    # Geometry on the workstations doubles as the source for hand-held props.
    for i, (x, z) in enumerate(
        [(-3.65, -2.48), (3.65, -2.48), (-3.65, 2.58), (3.65, 2.58)]
    ):
        group = f"Bed_{i + 1}"
        accent = ["sage", "blue", "clay", "ochre"][i]
        s = 1 if x > 0 else -1
        for sx in [-0.98, 0.98]:
            for sz in [-0.43, 0.43]:
                box("oak", x + sx, 0.22, z + sz, 0.093, 0.44, 0.093, 0.025)
        box("wood", x, 0.34, z, 2.21, 0.18, 1.03, 0.055)
        box("linen", x, 0.49, z, 2.13, 0.18, 0.98, 0.08)
        box(accent, x - 0.31 * s, 0.587, z, 1.4, 0.11, 1.005, 0.065)
        for j in range(3):
            box("cream", x + (0.235 - j * 0.055) * s, 0.646, z, 0.023, 0.01, 0.97)
        box("cream", x + 0.73 * s, 0.627, z, 0.49, 0.15, 0.78, 0.073)
        box("oak", x + 1.09 * s, 0.55, z, 0.11, 0.75, 1.05, 0.045)
        zdesk = z + (0.98 if z < 0 else -1.38)
        group = f"Desk_{i + 1}"
        box("oak", x, 0.753, zdesk, 1.55, 0.078, 0.67, 0.035)
        for sx in [-0.68, 0.68]:
            for sz in [-0.25, 0.25]:
                box("metal", x + sx, 0.36, zdesk + sz, 0.045, 0.72, 0.045, 0.014)
        for j in range(3):
            box(
                ["clay", "linen", "sage"][j],
                x - 0.56,
                0.81 + j * 0.043,
                zdesk + 0.035,
                0.27,
                0.041,
                0.32,
                0.011,
            )
        rod("brass", [x + 0.57, 0.8, zdesk], [x + 0.57, 1.1, zdesk], 0.017)
        rod("brass", [x + 0.57, 1.1, zdesk], [x + 0.43, 1.2, zdesk], 0.017)
        rod("ochre", [x + 0.43, 1.2, zdesk], [x + 0.40, 1.13, zdesk], 0.045, 0.085)
        group = f"Laptop_{i + 1}"
        deck_y = 0.792
        box("blue", x, deck_y + 0.009, zdesk, 0.37, 0.018, 0.25, 0.007)
        box("metal", x, deck_y + 0.019, zdesk - 0.033, 0.335, 0.004, 0.142)
        box("metal", x, deck_y + 0.019, zdesk + 0.077, 0.126, 0.004, 0.063)
        for row in range(4):
            for col in range(11):
                box(
                    "dark", x - 0.15 + col * 0.03, deck_y + 0.023,
                    zdesk - 0.087 + row * 0.027, 0.024, 0.004, 0.022,
                )
        box("dark", x, deck_y + 0.023, zdesk + 0.018, 0.135, 0.004, 0.020)
        hinge = np.array([x, deck_y + 0.023, zdesk - 0.112])
        rod("black", hinge + [-0.16, 0, 0], hinge + [0.16, 0, 0], 0.0115)
        cos, sin = math.cos(-0.26), math.sin(-0.26)
        display = np.array([[1, 0, 0], [0, cos, -sin], [0, sin, cos]])
        for mat, px, py, pz, w, h, d in [
            ("blue", 0, 0.117, 0, 0.37, 0.234, 0.012),
            ("black", 0, 0.117, 0.007, 0.352, 0.219, 0.004),
            ("sky", 0, 0.116, 0.01, 0.332, 0.194, 0.003),
            ("white", 0.028, 0.116, 0.012, 0.218, 0.147, 0.002),
            ("screen", 0.028, 0.180, 0.014, 0.218, 0.019, 0.002),
            ("sage", 0.01, 0.149, 0.014, 0.135, 0.006, 0.002),
            ("sage", 0.028, 0.124, 0.014, 0.172, 0.006, 0.002),
            ("sage", 0.014, 0.102, 0.014, 0.144, 0.006, 0.002),
            ("sage", 0.02, 0.080, 0.014, 0.156, 0.006, 0.002),
        ]:
            center = hinge + display @ [px, py, pz]
            box(mat, *center, w, h, d, rotation=display)
        xx, yy, zz = x + 0.40, 0.80, zdesk + 0.14
        group = f"Bottle_{i + 1}"
        prop_origins[group] = [xx, yy + 0.094, zz]
        rod("sage", [xx, yy, zz], [xx, yy + 0.155, zz], 0.037)
        rod("cream", [xx, yy + 0.155, zz], [xx, yy + 0.185, zz], 0.037, 0.021)
        rod("metal", [xx, yy + 0.185, zz], [xx, yy + 0.206, zz], 0.022)
        group = f"Book_{i + 1}"
        xx, yy, zz = x - 0.56, 0.94, zdesk + 0.035
        prop_origins[group] = [xx, yy + 0.012, zz]
        box("blue", xx, yy, zz, 0.21, 0.011, 0.27, 0.005)
        box("cream", xx, yy + 0.012, zz, 0.196, 0.012, 0.254, 0.003)
        box("oak", xx, yy + 0.020, zz, 0.008, 0.003, 0.24)
        for line in range(6):
            for leaf in [-1, 1]:
                box(
                    "wood",
                    xx + leaf * 0.051,
                    yy + 0.020,
                    zz - 0.10 + line * 0.035,
                    0.07,
                    0.001,
                    0.004,
                )
        group = f"Phone_{i + 1}"
        xx, yy, zz = x - 0.39, 0.808, zdesk + 0.22
        prop_origins[group] = [xx, yy, zz]
        box("black", xx, yy, zz, 0.081, 0.014, 0.15, 0.005)
        box("sky", xx, yy + 0.008, zz, 0.070, 0.003, 0.133, 0.003)
        group = f"Snack_{i + 1}"
        xx, yy, zz = x + 0.67, 0.813, zdesk + 0.16
        prop_origins[group] = [xx, yy + 0.02, zz]
        for j, mat in enumerate(["ochre", "green", "clay", "cream"]):
            box(mat, xx, yy + 0.014 * j, zz, 0.12, 0.014, 0.10, 0.005)
        group = f"Chair_{i + 1}"
        cz = zdesk + 0.63
        box(accent, x, 0.46, cz, 0.48, 0.09, 0.49, 0.04)
        for sx in [-0.18, 0.18]:
            for sz in [-0.19, 0.19]:
                rod(
                    "woodedge",
                    [x + sx * 1.17, 0.014, cz + sz * 1.15],
                    [x + sx, 0.43, cz + sz],
                    0.023,
                    0.032,
                )
            rod("metal", [x + sx, 0.45, cz + 0.2], [x + sx, 0.88, cz + 0.24], 0.018)
        box(accent, x, 0.84, cz + 0.237, 0.49, 0.23, 0.058, 0.025)
    # Bulletin board and built-in shelves.
    group = "Wall furnishings"
    for z in [-2.5, 2.4]:
        box("wood", -4.87, 1.79, z, 0.16, 0.92, 1.49, 0.04)
        for j in range(3):
            box(
                ["cream", "sage", "ochre"][j],
                -4.779,
                1.79 + 0.08 * (j % 2),
                z - 0.43 + j * 0.41,
                0.018,
                0.51,
                0.3,
                0.018,
            )
        box("oak", -4.72, 1.19, z, 0.46, 0.06, 1.68, 0.018)
        for j in range(7):
            height = 0.26 + 0.07 * math.sin(j * 2)
            box(
                ["clay", "sage", "linen", "ochre", "blue"][j % 5],
                -4.70,
                1.23 + height / 2,
                z - 0.65 + j * 0.09,
                0.22,
                height,
                0.078,
                0.005,
            )
    group = "SharedTable"
    box("oak", -.1, .742, 1.08, 1.55, .058, .76, .035)
    for x in [-.76, .56]:
        for z in [.77, 1.39]:
            box("metal", x, .36, z, .058, .72, .058)
    box("clay", .29, .799, 1.23, .38, .055, .25, .028)
    for x in [-.42, -.14]:
        rod("sage", [x, .774, .92], [x, .91, .92], .041, .035)
    group = "Dorm room services"
    for x in [-3.65, 3.65]:
        box("white", x, 2.71, -3.81, .92, .225, .23, .021)
        box("dark", x, 2.645, -3.688, .78, .036, .014)
        box("signal", x + .30, 2.68, -3.686, .041, .011, .013)
    for x in [-4.44, -1.7, 1.7, 4.44]:
        rod("metal", [x - .35, 2.62, -3.83], [x + .35, 2.62, -3.83], .011)
        for j in range(11):
            box("linen" if j % 2 else "blue", x + (j - 5) * .061, 1.80,
                -3.84 + .039 * math.sin(j * 1.52), .067, 1.58, .022)
    for z in [-2.69, -1.64, 1.42, 2.53]:
        box("white", -4.89, 1.07, z, .028, .10, .117, .009)
        for offset in [-.025, .025]:
            box("metal", -4.872, 1.069, z + offset, .006, .029, .021)
    box("woodedge", 0, 1.59, -3.86, .70, .71, .055, .025)
    box("sky", 0, 1.595, -3.823, .636, .641, .019, .008)
    group = "Window plants"
    for x in [-3.78, -3.35, 0.85, 3.65]:
        rod("clay", [x, 0.995, -3.88], [x, 1.17, -3.88], 0.08, 0.12, 18)
        for j in range(9):
            phi = 2.4 * j
            leaf = np.array(
                [math.cos(phi) * 0.17, 0.1 + 0.12 * (j % 3), math.sin(phi) * 0.11]
            )
            start = np.array([x, 1.16, -3.88])
            rod("green", start, start + leaf * 0.58, 0.008, 0.006, 7)
            rod(
                "olive" if j % 3 else "green",
                start + leaf * 0.45,
                start + leaf * 0.79,
                0.012,
                0.04,
                6,
            )
            rod(
                "olive" if j % 3 else "green",
                start + leaf * 0.79,
                start + leaf,
                0.04,
                0.001,
                6,
            )
    # One mesh per semantic object, grouped by material.
    for name in dict.fromkeys(k[0] for k in batches):
        parts = []
        for (group_name, m), (v, n, uv, faces) in batches.items():
            if group_name != name:
                continue
            attrs = dict(
                POSITION=asset.accessor(v, "VEC3"), NORMAL=asset.accessor(n, "VEC3")
            )
            if m in ("floor", "paint"):
                attrs["TEXCOORD_0"] = asset.accessor(uv, "VEC2")
            parts.append(
                dict(
                    attributes=attrs,
                    indices=asset.accessor(np.array(faces).flatten(), "SCALAR", "<u4"),
                    material=mats[m],
                )
            )
        g["meshes"].append(dict(name=name, primitives=parts))
        g["scenes"][0]["nodes"].append(len(g["nodes"]))
        g["nodes"].append(dict(name=name, mesh=len(g["meshes"]) - 1))
    g["asset"]["extras"] = {"propOrigins": prop_origins}
    asset.save(OUT / "dormitory.glb")
    navigation_manifest(asset)


def navigation_manifest(asset):
    """Export world-space XZ obstacle bounds measured from rendered meshes."""
    manifest = dict(
        schema=1,
        unit="metre",
        floor=[-5, -4, 5, 4],
        actorRadius=0.23,
        obstacles={},
        interactions={},
    )
    for node in asset.g["nodes"]:
        name = node["name"]
        if not name.startswith(
            ("Desk_", "Chair_", "Bed_", "Wardrobe_", "Basin", "Door", "SharedTable")
        ):
            continue
        primitives = asset.g["meshes"][node["mesh"]]["primitives"]
        points = np.concatenate(
            [asset.array(p["attributes"]["POSITION"]) for p in primitives]
        )
        low, high = points.min(axis=0), points.max(axis=0)
        manifest["obstacles"][name] = [
            round(float(v), 3) for v in (low[0], low[2], high[0], high[2])
        ]

    def add(key, approach, dock, height, heading, resource):
        manifest["interactions"][key] = dict(
            approach=approach,
            dock=dock,
            height=height,
            heading=heading,
            resource=resource,
        )

    for slot, (x, zb) in enumerate(
        [(-3.65, -2.48), (3.65, -2.48), (-3.65, 2.58), (3.65, 2.58)], 1
    ):
        side = 1 if x > 0 else -1
        zseat = -0.87 if slot <= 2 else 1.83
        add(
            f"Bed_{slot}",
            [1.98 * side, zb],
            [x, zb],
            0.66,
            side * math.pi / 2,
            f"bed{slot - 1}",
        )
        for kind in ["Desk", "Chair", "Bottle", "Book", "Phone", "Snack"]:
            add(
                f"{kind}_{slot}",
                [2.70 * side, -0.87 if slot <= 2 else 1.77],
                [x, zseat],
                0,
                math.pi,
                f"seat{slot - 1}",
            )
    for i, s in enumerate([-1, 1], 1):
        point = [1.43 * s, -2.86]
        add(f"Wardrobe_{i}", point, point, 0, math.pi, f"Wardrobe{s}")
    for name, point, angle in [
        ("Basin", [0, -2.95], math.pi),
        ("Door", [-4.34, 0], -math.pi / 2),
    ]:
        add(name, point, point, 0, angle, name)
    for name, interaction in manifest["interactions"].items():
        p = np.asarray(interaction["approach"])
        for obstacle, b in manifest["obstacles"].items():
            clearance = np.linalg.norm(p - np.clip(p, b[:2], b[2:]))
            if clearance < manifest["actorRadius"]:
                raise ValueError(f"{name} approach intersects {obstacle}")
    (OUT / "dormitory-navigation.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf8"
    )


def multiply(a, b):
    x, y, z, w = a
    i, j, k, r = b
    return [
        w * i + x * r + y * k - z * j,
        w * j + y * r + z * i - x * k,
        w * k + z * r + x * j - y * i,
        w * r - x * i - y * j - z * k,
    ]


def portrait(asset, index):
    # Orthographic render of the rest mesh, cropped to the head and shoulders.
    size = 384
    canvas = Image.new(
        "RGB", (size, size), ["#465e5b", "#4d5966", "#6e554e", "#5a604e"][index % 4]
    )
    draw = ImageDraw.Draw(canvas)
    triangles = []
    for part in asset.g["meshes"][0]["primitives"]:
        verts = asset.array(part["attributes"]["POSITION"]).copy()
        faces = asset.array(part["indices"]).reshape(-1, 3)
        rgb = np.array(
            asset.g["materials"][part["material"]]["pbrMetallicRoughness"][
                "baseColorFactor"
            ][:3]
        )
        # Slight three-quarter view from the resident's right.
        xyz = np.column_stack(
            (
                verts[:, 0] * 0.94 + verts[:, 1] * 0.34,
                verts[:, 2],
                verts[:, 0] * 0.34 - verts[:, 1] * 0.94,
            )
        )
        for f in faces:
            tri = xyz[f]
            if tri[:, 1].max() < 0.033:
                continue
            n = np.cross(tri[1] - tri[0], tri[2] - tri[0])
            n /= max(1e-12, np.linalg.norm(n))
            brightness = 0.75 + 0.4 * max(0, np.dot(n, [-0.4, 0.75, 0.52]))
            tint = (255 * np.minimum(1, (brightness * rgb) ** (1 / 2.2))).astype(int)
            pixels = [
                (
                    round(size * (0.5 + p[0] / 0.016)),
                    round(size * ((0.0505 - p[1]) / 0.016)),
                )
                for p in tri
            ]
            triangles.append((tri[:, 2].mean(), pixels, tuple(tint)))
    for _, poly, col in sorted(triangles, key=lambda t: t[0]):
        draw.polygon(poly, fill=col)
    canvas.resize((128, 128), Image.Resampling.LANCZOS).save(
        OUT / f"portrait-{index}.png"
    )


WOMEN = [
    (
        "51d5abdd-bb87-4b8d-9967-21738ffb8437",
        "99c4df0aaabd19022809facc68f5fb5f564d35df3a9893c273a31fdaacf68e96",
    ),
    (
        "906a0cbe-b0a4-4312-b898-0f974b6f6771",
        "bae371b11e0dcd5dbd26442025567ca9f7041781f3410259d6ec379bffcbac27",
    ),
    (
        "9a6a3e55-23ce-4d5c-89bc-7d3f30307ed0",
        "9809532f4562ebfd3976bd96eeebd1efc1008d781aa71a15048db5bf5ae7344c",
    ),
    (
        "a642af96-e239-4c5f-b50d-7661ff51deec",
        "53db49ba84193beb60173e94396764c86f7805752582a81dfdfd7f0889a10783",
    ),
]


def woman_source(index):
    model, sha = WOMEN[index]
    path = CACHE / f"woman-{index}.glb"
    if not path.exists():
        path.write_bytes(
            urllib.request.urlopen(
                f"https://static.poly.pizza/{model}.glb", timeout=40
            ).read()
        )
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Source asset hash mismatch: {path.name}")
    return path


def resident(index):
    female = index >= 4
    cut = index % 4
    a = GLB.read(
        woman_source(cut) if female else source("person.glb", "characters/person_a.glb")
    )
    g = a.g
    g["nodes"][0]["scale"] = [0.36, 0.354 + cut * 0.003, 0.36]
    g["nodes"][44]["name"] = "BaseHuman"
    # In glTF skinning the joint transforms already carry the model-space basis.
    # Keep the skinned mesh at the scene root so loaders agree on its bind frame.
    g["nodes"][0]["children"].remove(44)
    g["scenes"][0]["nodes"].append(44)
    for key in ("rotation", "translation", "scale"):
        g["nodes"][44].pop(key, None)
    colors = [
        ("57857D", "414C59", "C49579", "463930"),
        ("566D91", "454951", "D7AE8F", "302E2B"),
        ("B47C59", "45565F", "B98772", "514239"),
        ("9A9B75", "515B54", "D8B095", "36312D"),
    ][cut]
    if female:
        g["asset"]["extras"] = {"source": "Quaternius Animated Women Pack / CC0"}
    for mat in g["materials"]:
        base = mat["pbrMetallicRoughness"]
        for name, col in zip(["Shirt", "Pants", "Skin", "Hair"], colors):
            if mat["name"] == name:
                base["baseColorFactor"] = color(col)
        base.update(roughnessFactor=0.84, metallicFactor=0)
    mesh = g["meshes"][0]
    for p in mesh["primitives"]:
        material = g["materials"][p["material"]]["name"]
        position = a.array(p["attributes"]["POSITION"]).copy()
        if cut and not female and material == "Hair":
            crown = np.clip((position[:, 2] - 0.045) / 0.0025, 0, 1)
            position[:, 0] *= 1 + crown * [0, -0.1, 0.12, 0.045][cut]
            position[:, 2] += crown * [0, -0.00135, 0.00075, -0.00035][cut]
            position[:, 0] += crown * [0, 0.00012, -0.00028, 0.0005][cut]
            p["attributes"]["POSITION"] = a.accessor(position, "VEC3")
        if female:
            position[:, 2] += 0.0014
        cheek = np.exp(
            -(
                ((abs(position[:, 0]) - 0.00165) / 0.0013) ** 2
                + ((position[:, 2] - 0.043) / 0.0011) ** 2
            )
        )
        cheek *= position[:, 1] < -0.0008
        jaw = np.exp(-(((position[:, 2] - 0.042) / 0.0015) ** 2)) * (
            position[:, 1] < -0.001
        )
        offsets = np.zeros_like(position)
        offsets[:, 0] = np.sign(position[:, 0]) * cheek * 0.00029
        offsets[:, 2] = cheek * 0.00052
        mouth = np.zeros_like(position)
        mouth[:, 2] = -jaw * 0.00055
        mouth[:, 1] = -jaw * 0.00012
        blink = np.zeros_like(position)
        eye = (
            (position[:, 2] > 0.04420)
            & (position[:, 2] < 0.04515)
            & (position[:, 1] < -0.0013)
        )
        if material == "Eyes":
            blink[eye, 2] = (0.04455 - position[eye, 2]) * 0.99
            blink[eye, 1] = 0.00018
        p["targets"] = [
            {"POSITION": a.accessor(offsets, "VEC3")},
            {"POSITION": a.accessor(mouth, "VEC3")},
            {"POSITION": a.accessor(blink, "VEC3")},
        ]
    mesh.update(
        weights=[0, 0, 0], extras=dict(targetNames=["Smile", "JawOpen", "Blink"])
    )
    original = {anim["name"].split("_")[-1]: anim for anim in g["animations"]}
    clips = []

    def use(src, name):
        clip = copy.deepcopy(original[src])
        clip["name"] = name
        clips.append(clip)
        return clip

    use("Idle", "idle")
    use("Walk", "walk")
    sitting = use("Sitting", "sit_down")
    use("Standing", "stand_up")

    # Sitting source contains a long hold; take its middle pose for a seated loop.
    def set_track(clip, node, path, times, values, kind):
        clip["channels"] = [
            c for c in clip["channels"] if c["target"] != {"node": node, "path": path}
        ]
        idx = len(clip["samplers"])
        clip["samplers"].append(
            dict(input=a.accessor(times, "SCALAR"), output=a.accessor(values, kind))
        )
        clip["channels"].append(dict(sampler=idx, target=dict(node=node, path=path)))

    sit = dict(name="sit", channels=[], samplers=[])
    for track in sitting["channels"]:
        samp = sitting["samplers"][track["sampler"]]
        ts = a.array(samp["input"]).ravel()
        vs = a.array(samp["output"])
        val = vs[abs(ts - 4.2).argmin()]
        set_track(
            sit,
            **track["target"],
            times=[0, 1],
            values=[val, val],
            kind="VEC4" if track["target"]["path"] == "rotation" else "VEC3",
        )
    clips.append(sit)
    for name in ["talk", "listen", "turn_to", "smile"]:
        clip = use("Idle", name)
        duration = 2.4
        head = 10
        axis = 1 if name == "turn_to" else 0
        degrees = {
            "talk": [0, 6, -3, 5, 0],
            "listen": [0, 9, 3, 8, 0],
            "turn_to": [0, 14, 25, 14, 0],
            "smile": [0, -3, -4, -3, 0],
        }[name]
        values = []
        for degree in degrees:
            q = [0.0, 0.0, 0.0, math.cos(math.radians(degree / 2))]
            q[axis] = math.sin(math.radians(degree / 2))
            values.append(multiply(g["nodes"][head]["rotation"], q))
        set_track(
            clip,
            head,
            "rotation",
            np.linspace(0, duration, len(values)),
            values,
            "VEC4",
        )
        if name in ("talk", "smile"):
            weights = (
                [0, 0.1, 0.1, 0.98, 0.1, 0.1, 0.14, 0.8, 0.04, 0.09, 0.1, 0.86, 0, 0.05]
                if name == "talk"
                else [0, 0, 0.6, 0, 1, 0, 0.8, 0, 0, 0]
            )
            set_track(
                clip,
                44,
                "weights",
                np.linspace(0, duration, len(weights) // 2),
                np.column_stack(
                    (np.array(weights).reshape(-1, 2), np.zeros(len(weights) // 2))
                ).ravel(),
                "SCALAR",
            )
    from resident_motion import extend_clips

    extend_clips(a, clips, GLB.read(OUT / "dormitory.glb"), set_track)
    from resident_face import facial_detail

    if not female:
        facial_detail(a, clips)
    g["animations"] = clips
    portrait(a, index)
    a.save(OUT / f"resident-{index}.glb")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    parser.add_argument("--women-only", action="store_true")
    parser.add_argument("--residents-only", action="store_true")
    parser.add_argument("--dorm-only", action="store_true")
    args = parser.parse_args()
    OUT = args.output.resolve()
    OUT.mkdir(exist_ok=True, parents=True)
    if not (args.women_only or args.residents_only):
        dormitory()
    if not args.dorm_only:
        for i in range(4 if args.women_only else 0, 8):
            resident(i)
