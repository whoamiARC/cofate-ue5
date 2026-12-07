"""Bind generative scenes to the same life engine using measured model anchors."""

from .catalog import asset, runtime_nav
from .interactions import BINDINGS, fixture


def objects_for(state):
    nav = runtime_nav(state)
    objects = {}
    translate = {
        "typing": ["studying", "gaming"],
        "meeting": ["social"],
        "observe": ["window"],
        "studying": ["studying"],
        "reading": ["reading"],
    }
    scene = asset("scene", state["asset_id"])
    category = scene["category"] if scene else state.get("scene_category")
    professional = category in ("office", "city")
    if professional:
        translate.update(
            typing=["working"],
            meeting=["coordination", "social"],
            observe=["survey", "window"],
        )
    for key, v in nav["interactions"].items():
        supported = [
            kind
            for act in v["actions"]
            for kind in translate.get(act, [act])
            if kind in BINDINGS
        ]
        if state["asset_id"] == "compact-loft-dorm" and v.get("keyboard"):
            supported = list(dict.fromkeys([*supported, "eating", "drinking"]))
        if not supported:
            continue
        objects[key] = {
            **fixture(key, v["dock"], v["dock"], v.get("resource", key), supported),
            **v,
            "available_actions": supported,
            "generic": True,
        }
    for item in (state.get("generated_scene") or {}).get("fixtures", []):
        if item["id"] in objects:
            objects[item["id"]]["label"] = item["label"]
    for i, p in enumerate(nav["spawns"]):
        # A standing area supports a break or conversation even when every chair is taken.
        objects[f"zone_{i}"] = {
            **fixture(
                "Zone",
                p,
                p,
                f"zone_{i}",
                ["social", "door", "resting", "phone"]
                + (["coordination", "survey"] if professional else []),
            ),
            "generic": True,
            "approach": p,
            "heading": 0,
            "posture": "standing",
            "height": 0,
        }
    return objects


def motion_preview(state, scale):
    """Check the current routes ahead of the snapshot without committing predicted actions."""
    from copy import deepcopy

    from .physics_v6 import advance_agents

    if not any(a.get("travel") for a in state["agents"]):
        return {}
    group = [
        {
            "id": a["id"],
            "position": list(a["position"]),
            "travel": deepcopy(a.get("travel")),
        }
        for a in state["agents"]
    ]
    latest = max(
        a["travel"].get("physics_at", a["travel"]["start"])
        for a in group
        if a.get("travel")
    )
    horizon = min(12, max(3.5, scale * 1.3))
    nav = runtime_nav(state)
    advance_agents(group, latest + horizon, nav)
    return {a["id"]: a["travel_trace"] for a in group if a.get("travel_trace")}


def advance_variables(state, now):
    """Advance the baseline equations at each elapsed scenario period."""
    from uuid import uuid4

    from .forecast import ForecastInput, trajectory

    spec = state.get("scenario_spec")
    if not spec:
        return []
    period = spec["time_horizon"]
    seconds = {
        "hour": 3600,
        "day": 86400,
        "week": 604800,
        "month": 30 * 86400,
        "year": 365 * 86400,
    }[period["unit"]]
    origin = state.setdefault("scenario_origin", now)
    step = min(period["value"], int((now - origin) // seconds))
    previous = state.get("scenario_step", 0)
    if step <= previous:
        return []
    data = ForecastInput(
        steps=step,
        step_unit=period["unit"],
        variables=spec["variables"],
        edges=spec.get("edges", []),
        actors=spec.get("agents", []),
    )
    values = trajectory(data, {})
    state.update(scenario_step=step, variables=values[-1])
    return [
        {
            "id": str(uuid4()),
            "source": "数值推演",
            "text": f"基准情景进入第 {i} 期",
            "speech": "",
            "sim_time": origin + i * seconds,
            "event_type": "world_variables",
            "variables": values[i],
        }
        for i in range(previous + 1, step + 1)
    ]


def learn(agent, previous, now):
    if not previous or previous.get("started") == agent.get("last_reflected"):
        return
    agent["last_reflected"] = previous["started"]
    history = agent.setdefault("learning", {})
    kind = previous["kind"]
    entry = history.setdefault(kind, {"completed": 0, "interrupted": 0, "utility": 0})
    entry["completed" if previous["status"] == "completed" else "interrupted"] += 1
    entry["utility"] = max(
        -6, min(6, entry["completed"] * 0.5 - entry["interrupted"] * 0.8)
    )
    agent["self_model"] = {
        "strongest_preference": max(history, key=lambda k: history[k]["utility"]),
        "goal": agent["goal"],
        "confidence": min(
            0.95,
            sum(x["completed"] for x in history.values())
            / (4 + sum(x["completed"] for x in history.values())),
        ),
    }
    agent["reflection"] = {
        "at": now,
        "activity": kind,
        "outcome": previous["status"],
        "next_bias": entry["utility"],
    }
