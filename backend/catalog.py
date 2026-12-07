import json
from functools import lru_cache
from pathlib import Path

from .life import new_agent, snapshot
from .construction import VALLEY, new_map, residents as valley_residents

PUBLIC = Path(__file__).resolve().parents[1] / "frontend/public"


@lru_cache
def registry():
    return json.loads((PUBLIC / "assets/v6/registry.json").read_text(encoding="utf8"))


def asset(kind, id):
    return next(
        (
            r
            for r in registry()["scenes" if kind == "scene" else "characters"]
            if r["id"] == id
        ),
        None,
    )


@lru_cache
def scene_nav(id, model=None):
    if id == VALLEY:
        return new_map()[2]
    scene = asset("scene", id)
    path = (
        scene["navigation"]
        if not model or model == scene["model"]
        else scene.get("legacyNavigation", scene["navigation"])
    )
    return json.loads((PUBLIC / path.lstrip("/")).read_text(encoding="utf8"))


def runtime_nav(state):
    if state.get("generated_navigation") is not None:
        return state["generated_navigation"]
    if state.get("asset_id"):
        return scene_nav(state["asset_id"], state.get("scene_model"))
    return None


def scene_people(scene, *, include_capacity=False):
    if scene["id"] == VALLEY:
        return valley_residents()[:8 if include_capacity else scene["defaultResidents"]]
    cast = registry()["characters"]
    people = [dict(a) for a in cast if a["category"] == scene["category"]]
    if scene.get("defaultResidents"):
        people.extend(dict(a) for a in cast if a["category"] == "office")
        people.extend(dict(a) for a in cast if a["category"] == "home")
    count = scene["capacity"] if include_capacity else scene.get("defaultResidents", 4)
    return people[: min(count, scene["capacity"])]


def build_state(scene, people, rule, *, generated=None):
    state = snapshot([], rule)
    if scene["id"] == VALLEY:
        land, layout, nav = new_map()
        generated = (layout, nav)
        state["construction"] = land
    if generated is None:
        nav = scene_nav(scene["id"])
    else:
        layout, nav = generated
        state.update(
            generated_scene=layout,
            generated_navigation=nav,
            scene_category=scene["category"],
        )
    if len(people) > min(scene["capacity"], len(nav["spawns"])):
        raise ValueError("人物数超过该空间的出生位")
    if nav.get("locations"):
        state["city"] = {"locations": nav["locations"], "bounds": nav["bounds"], "capacity": scene["capacity"]}
    for i, p in enumerate(people):
        a = new_agent(p, i % 4)
        a.update(
            scene_category=scene["category"],
            scene_name=scene["name"],
            identity=p.get("identity", p.get("role", "居民")),
            position=nav["spawns"][i].copy(),
            city_citizen=bool(state.get("city")),
        )
        state["agents"].append(a)
    state.update(
        scene_name=scene["name"], scene_model=scene.get("model"), asset_id=scene["id"]
    )
    return state
