"""Compile a bounded scene plan into the shared geometry and navigation data."""

import math
from typing import Literal

from pydantic import Field

from .life import Strict

GENERATED_SCENE = "generated-scene"
MAX_RESIDENTS = 30
OUTFITS = Literal["blazer", "hoodie", "field", "cardigan", "apron", "scholar", "rider"]
FixtureKind = Literal[
    "workbench",
    "bench",
    "bed",
    "storage",
    "machine",
    "building",
    "tree",
    "water",
    "vehicle",
    "stall",
    "monument",
    "plant",
]
Side = Literal["north", "south", "west", "east"]

# Each footprint is in the fixture's local frame. The front faces the central aisle.
FOOTPRINTS = {
    "workbench": (1.6, 0.76),
    "bench": (1.65, 0.61),
    "bed": (2.14, 1.0),
    "storage": (1.28, 0.55),
    "machine": (1.35, 1.05),
    "building": (3.2, 2.25),
    "tree": (0.55, 0.55),
    "water": (2.6, 1.8),
    "vehicle": (2.8, 1.28),
    "stall": (2.2, 1.3),
    "monument": (1.6, 1.6),
    "plant": (0.8, 0.76),
}
SIDES = ("north", "east", "south", "west")


class Facility(Strict):
    kind: FixtureKind
    label: str = Field(min_length=1, max_length=60)
    side: Side | None = None


class Layout(Strict):
    name: str = Field(min_length=1, max_length=100)
    setting: Literal["indoor", "outdoor"]
    palette: Literal[
        "urban", "industrial", "forest", "snow", "ocean", "desert", "warm"
    ] = "urban"
    width: float = Field(default=12, ge=8, le=56)
    depth: float = Field(default=10, ge=8, le=56)
    fixtures: list[Facility] = Field(default_factory=list, max_length=20)


class CharacterLook(Strict):
    presentation: Literal["masculine", "feminine"] | None = None
    outfit: OUTFITS | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    description: str = Field(default="", max_length=200)


def default_layout(environment, catalogue_scene):
    name = (
        environment.location.strip()
        or (catalogue_scene or {}).get("name")
        or "自定义场景"
    )
    description = " ".join(
        [name, environment.scene_type, *environment.conditions]
    ).lower()
    outdoor = any(
        word in description
        for word in (
            "露天",
            "户外",
            "街",
            "花园",
            "广场",
            "营地",
            "森林",
            "沙漠",
            "月面",
            "海滩",
            "outdoor",
            "park",
            "street",
            "garden",
            "beach",
            "camp",
        )
    )
    palette = next(
        (
            p
            for p, words in (
                ("snow", ("雪", "冰原", "极地", "snow")),
                ("ocean", ("海", "ocean", "underwater")),
                ("desert", ("沙漠", "desert", "月面")),
                ("forest", ("公园", "森林", "花园", "forest", "garden")),
                (
                    "industrial",
                    ("工厂", "车间", "基地", "空间站", "station", "factory"),
                ),
            )
            if any(word in description for word in words)
        ),
        "urban",
    )
    fixtures = (
        [Facility(kind="bench", label="休息区"), Facility(kind="plant", label="绿化区")]
        if outdoor
        else [
            Facility(kind="workbench", label="工作台"),
            Facility(kind="bench", label="休息座位"),
            Facility(kind="storage", label="收纳区"),
        ]
    )
    return Layout(
        name=name[:100],
        setting="outdoor" if outdoor else "indoor",
        palette=palette,
        fixtures=fixtures,
    )


def compile_layout(layout: Layout, residents: int):
    """Keep central routes clear and derive every blocking box and dock from its mesh footprint."""
    groups = {side: [] for side in SIDES}
    lengths = {side: 0.0 for side in SIDES}
    for fixture in layout.fixtures:
        side = fixture.side or min(SIDES, key=lengths.get)
        if lengths[side] > 34:
            side = min(SIDES, key=lengths.get)
        groups[side].append(fixture)
        lengths[side] += FOOTPRINTS[fixture.kind][0] + 0.65
    # Leave the corners empty so buildings along perpendicular edges cannot overlap.
    width = round(
        max(
            layout.width,
            10 + max(lengths["north"], lengths["south"]),
            7 + math.sqrt(residents),
        ),
        2,
    )
    depth = round(
        max(
            layout.depth,
            10 + max(lengths["east"], lengths["west"]),
            7 + math.sqrt(residents),
        ),
        2,
    )
    floor = [-width / 2, -depth / 2, width / 2, depth / 2]
    obstacles, interactions, fixtures = {}, {}, []
    for side, angle in zip(SIDES, (0, -math.pi / 2, math.pi, math.pi / 2)):
        along_x = side in ("north", "south")
        sign = -1 if side in ("north", "west") else 1
        along = -lengths[side] / 2
        for item in groups[side]:
            key = f"{item.kind}_{len(fixtures) + 1}"
            w, d = FOOTPRINTS[item.kind]
            edge = sign * ((depth if along_x else width) / 2 - 0.72 - d / 2)
            center = along + (w + 0.65) / 2
            x, z = (center, edge) if along_x else (edge, center)
            along += w + 0.65
            dx, dz = (w / 2, d / 2) if along_x else (d / 2, w / 2)
            obstacles[key] = [round(n, 3) for n in (x - dx, z - dz, x + dx, z + dz)]
            fixtures.append(
                {
                    "id": key,
                    "kind": item.kind,
                    "label": item.label,
                    "position": [x, z],
                    "size": [w, d],
                    "heading": angle,
                }
            )
            front = [
                round(x + math.sin(angle) * (d / 2 + 0.45), 3),
                round(z + math.cos(angle) * (d / 2 + 0.45), 3),
            ]
            contact = {
                "dock": front,
                "approach": front,
                "heading": angle + math.pi,
                "resource": key,
                "height": 0,
                "posture": "standing",
            }
            if item.kind == "bench":
                contact.update(
                    actions=["resting", "reading", "social", "phone"],
                    seat=[x, 0.46, z],
                    heading=angle,
                    posture="seated",
                )
            elif item.kind == "bed":
                contact.update(
                    actions=["resting", "sleeping"],
                    height=0.58,
                    bed=[x, 0.58, z],
                    heading=angle + math.pi / 2,
                    posture="reclined",
                )
            else:
                contact["actions"] = {
                    "workbench": ["typing", "studying", "reading"],
                    "storage": ["tidying"],
                    "stall": ["social", "eating"],
                }.get(item.kind, ["observe", "social"])
            interactions[key] = contact

    # A central grid has independent spawn points plus free standing destinations.
    columns = max(3, math.ceil(math.sqrt(residents + 4)))
    rows = max(3, math.ceil((residents + 4) / columns))
    spots = [
        [
            round((i - (columns - 1) / 2) * 0.94, 3),
            round((j - (rows - 1) / 2) * 0.94, 3),
        ]
        for i in range(columns)
        for j in range(rows)
    ]
    spots.sort(key=lambda p: (abs(p[0]) + abs(p[1]), p))
    nav = {
        "floor": floor,
        "actorRadius": 0.23,
        "obstacles": obstacles,
        "interactions": interactions,
        "spawns": spots,
        "walkable": spots + [i["approach"] for i in interactions.values()],
    }
    return (
        {
            "name": layout.name,
            "setting": layout.setting,
            "palette": layout.palette,
            "width": width,
            "depth": depth,
            "fixtures": fixtures,
        },
        nav,
    )
