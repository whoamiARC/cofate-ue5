"""Dormitory affordances. Coordinates are shared with the GLB authoring layout."""

import json
import math
from functools import lru_cache
from pathlib import Path

from .daily import LABELS
from .life import SEATS, SPOTS

BINDINGS = {
    "working": ("Desk", "typing"),
    "coordination": ("Aisle", "listen"),
    "survey": ("Window", "idle"),
    "studying": ("Desk", "typing"),
    "gaming": ("Computer", "typing"),
    "reading": ("Books", "reading"),
    "eating": ("Desk", "eating"),
    "drinking": ("WaterBottle", "drinking"),
    "resting": ("Bed", "lying"),
    "sleeping": ("Bed", "sleeping"),
    "phone": ("Phone", "using_phone"),
    "tidying": ("Wardrobe", "tidy"),
    "washing": ("Basin", "wash"),
    "window": ("Window", "idle"),
    "door": ("Door", "idle"),
    "social": ("Aisle", "idle"),
}


def fixture(kind, point, anchor, resource, actions):
    return {
        "kind": kind,
        "position": point,
        "interaction_anchor": anchor,
        "resource": resource,
        "available_actions": actions,
        "occupancy": None,
        "interaction_state": "available",
    }


@lru_cache
def navigation():
    path = (
        Path(__file__).resolve().parents[1]
        / "frontend/public/assets/dormitory-navigation.json"
    )
    return json.loads(path.read_text(encoding="utf8"))


def inventory():
    objects = {}
    for slot, (sx, sz) in enumerate(SEATS):
        side = 1 if sx > 0 else -1
        bed = [sx, -2.48 if slot < 2 else 2.58]
        seat = [sx, sz]
        for kind in ("Desk", "Chair", "Computer", "Phone", "WaterBottle", "Books"):
            objects[f"{kind}{slot}"] = fixture(
                kind,
                seat if kind == "Chair" else [sx, round(sz - 0.63, 2)],
                seat,
                "seat" + str(slot),
                [k for k, (v, _) in BINDINGS.items() if v == kind] or ["sit_down"],
            )
        objects[f"Bed{slot}"] = fixture(
            "Bed", bed, bed, "bed" + str(slot), ["resting", "sleeping"]
        )
        for kind, anchor in [
            ("Wardrobe", [side * 1.43, -2.86]),
            ("Basin", [0, -2.95]),
            ("Door", [-4.34, 0]),
            ("Window", [side * 0.92, -2.9]),
            ("Aisle", list(SPOTS.values())[slot]),
        ]:
            key = kind + str(slot)
            resource = kind + (
                str(side)
                if kind in ("Window", "Wardrobe")
                else str(slot)
                if kind == "Aisle"
                else ""
            )
            objects[key] = fixture(
                kind,
                anchor.copy(),
                anchor,
                resource,
                [k for k, (v, _) in BINDINGS.items() if v == kind],
            )
    for slot in range(4):
        for kind, node in {
            "Desk": "Desk",
            "Chair": "Chair",
            "Computer": "Desk",
            "WaterBottle": "Bottle",
            "Books": "Book",
            "Phone": "Phone",
            "Bed": "Bed",
            "Wardrobe": "Wardrobe",
            "Door": "Door",
            "Basin": "Basin",
        }.items():
            suffix = (
                ""
                if node in ("Door", "Basin")
                else "_" + str(slot % 2 + 1 if node == "Wardrobe" else slot + 1)
            )
            name = node + suffix
            spec = navigation()["interactions"][name]
            o = objects[kind + str(slot)]
            o.update(
                approach=spec["approach"],
                interaction_anchor=spec["dock"],
                node=name,
                height=spec["height"],
                heading=spec["heading"],
            )
            if o["resource"].startswith("seat"):
                o.update(
                    seat=[spec["dock"][0], 0.505, spec["dock"][1]], posture="seated"
                )
            if kind == "Bed":
                o["posture"] = "reclined"
            bounds = navigation()["obstacles"].get(name)
            if bounds:
                o["position"] = [
                    (bounds[0] + bounds[2]) / 2,
                    (bounds[1] + bounds[3]) / 2,
                ]
    return objects


def key_for(kind, slot, objects=None, agent=None):
    if objects and next(iter(objects.values())).get("generic"):
        choices = [
            k
            for k, o in objects.items()
            if kind in o["available_actions"] and free(objects, k, agent["id"])
            and k not in agent.get("blocked_fixtures", {})
        ]
        if not choices:
            return None
        if kind == "survey" and agent.get("city_citizen"):
            next_district = [key for key in choices if key.startswith("district_")
                             and math.dist(agent["position"], objects[key]["approach"]) >= 35]
            if next_district:
                choices = next_district
        return min(
            choices,
            key=lambda k: (
                objects[k]["kind"] == "Zone",
                math.dist(agent["position"], objects[k]["approach"]),
            ),
        )

    return BINDINGS[kind][0] + str(slot)


def free(objects, key, agent_id):
    if key is None:
        return False
    lock = objects[key]["resource"]
    return all(
        o["occupancy"] in (None, agent_id)
        for o in objects.values()
        if o["resource"] == lock
    )


def release(objects, agent_id):
    for o in objects.values():
        if o["occupancy"] == agent_id:
            o.update(occupancy=None, interaction_state="available")


def reserve_seat(objects, actor, agents, target="", posture="seated"):
    """Creator commands and daily activities share furniture reservations."""
    choices = [
        (key, o)
        for key, o in objects.items()
        if (bool(o.get("seat")) if posture == "seated" else o.get("posture") == "reclined")
        and (not target or o["resource"] == target)
        and free(objects, key, actor["id"])
        and all(
            other is actor
            or math.dist(other["position"], o["interaction_anchor"]) > 0.47
            for other in agents
        )
    ]
    if not choices:
        label = "床位" if posture == "reclined" else "座位"
        raise ValueError(f"指定{label}不可用" if target else f"没有可用{label}")
    key, seat = min(
        choices,
        key=lambda item: math.dist(actor["position"], item[1]["interaction_anchor"]),
    )
    release(objects, actor["id"])
    seat.update(occupancy=actor["id"], interaction_state="reserved")
    actor["manual_seat"] = key
    return seat


def route(start, end, nav=None):
    from .physics_v6 import navigation_mesh

    return navigation_mesh(nav).route(start, end)


def travel_to(a, end, now, scale, *, rising=False, nav=None):
    points = route(a["position"], end, nav)
    length = sum(math.dist(x, y) for x, y in zip(points, points[1:]))
    a["travel"] = {
        "points": points,
        "to": end.copy(),
        "start": now + (0.82 * scale if rising else 0),
        "duration": length / 1.7,
        "length": length,
    }


def progress(a, now):
    tr = a.get("travel")
    if not tr:
        return True
    ratio = min(1, max(0, now - tr["start"]) / max(0.001, tr["duration"]))
    if ratio >= 1 or tr["length"] == 0:
        a["position"] = tr["to"]
        a.pop("travel")
        return True
    left = ratio * tr["length"]
    for u, v in zip(tr["points"], tr["points"][1:]):
        d = math.dist(u, v)
        if left <= d:
            a["position"] = [u[j] + (v[j] - u[j]) * left / d for j in range(2)]
            a["heading"] = math.atan2(v[0] - u[0], v[1] - u[1])
            break
        left -= d
    return False


def occupy(a, objects, slot, now, scale, *, keep_seat=False, nav=None):
    activity = a["activity"]
    kind = activity["kind"]
    key = key_for(kind, slot, objects, a)
    if key is None:
        return False
    o = objects[key]
    if not free(objects, key, a["id"]):
        return False
    release(objects, a["id"])
    for obj in objects.values():
        if obj["resource"] == o["resource"]:
            obj.update(occupancy=a["id"], interaction_state="reserved")
    activity.update(location=key, status="approaching")
    a.update(
        action="walk_to", plan=LABELS[kind], gesture="", gaze_target=None, speech=""
    )
    if keep_seat and math.dist(a["position"], o["interaction_anchor"]) < 0.025:
        a.pop("travel", None)
        arrive(a, objects)
        return True
    rising = a.get("posture") in ("seated", "reclined")
    a["posture"] = "standing"
    a.pop("seat", None)
    a.pop("bed", None)
    travel_to(a, o["interaction_anchor"], now, scale, rising=rising, nav=nav)
    return True


def arrive(a, objects):
    task = a["activity"]
    o = objects[task["location"]]
    a["position"] = o["interaction_anchor"].copy()
    for obj in objects.values():
        if obj["occupancy"] == a["id"]:
            seated = obj["kind"] == "Chair" and o["resource"].startswith("seat")
            obj["interaction_state"] = "in_use" if obj is o or seated else "reserved"
    a["action"] = BINDINGS[task["kind"]][1]
    a["heading"] = (
        math.copysign(math.pi / 2, a["position"][0])
        if o["kind"] == "Bed"
        else -math.pi / 2
        if o["kind"] == "Door"
        else math.pi
    )
    task["status"] = "active"
    if "seat" in o:
        a["seat"] = o["seat"]
    else:
        a.pop("seat", None)
    set_bed_contact(a, o)
    if o.get("generic"):
        a.update(
            heading=o["heading"],
            posture=o.get("posture", "standing"),
            height=o.get("height", 0),
        )
        if a["action"] in ("lying", "sleeping") and a["posture"] != "reclined":
            a["action"] = "sit" if a["posture"] == "seated" else "idle"
        return
    a["posture"] = (
        "seated"
        if o["resource"].startswith("seat")
        else "reclined"
        if o["kind"] == "Bed"
        else "standing"
    )


def set_bed_contact(actor, support):
    if support.get("posture") != "reclined":
        actor.pop("bed", None)
        return
    x, z = support["interaction_anchor"]
    actor["bed"] = support.get("bed", [x, support["height"], z])
