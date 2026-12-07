"""Validated, persistent joint construction on the Empty Valley map."""

import math
from typing import Literal
from uuid import uuid4

VALLEY = "empty-valley"
CAPACITY = 16
BuildKind = Literal["house", "workshop", "storehouse", "meeting_hall"]
RECIPES = {
    "house": {"label": "住宅", "size": [7, 6], "wood": 16, "stone": 10, "seconds": 45},
    "workshop": {"label": "工坊", "size": [9, 6], "wood": 21, "stone": 14, "seconds": 55},
    "storehouse": {"label": "仓库", "size": [8, 7], "wood": 12, "stone": 14, "seconds": 40},
    "meeting_hall": {"label": "议事厅", "size": [11, 8], "wood": 24, "stone": 17, "seconds": 62},
}
SETTLERS = (
    ("顾青禾", "务实善于统筹，愿意听取别人的意见", "先同伴商量盖一间能住人的房子，再照顾大家长期生活的需要"),
    ("宋木生", "耐心细致，擅长木工，也乐意带新人", "用手边有限的木料与同伴一起盖屋，留出余料做工坊"),
    ("许远岚", "思路开阔，善于看地形，重视通行和邻里关系", "找到合适的地块，帮助居民分工建设一个小聚落"),
    ("林小满", "直率热心，对储存、工具和物资有条理", "优先满足住宿，之后建设仓库和公共空间"),
    ("陈石安", "有耐心，谨慎，喜欢石工和向他人请教", "用合适的石料做好地基，和同伴完成稳固的建筑"),
    ("周听雨", "善于记录和调解，喜欢处理具体问题", "记录各人的贡献，给居民找一个能一起开会的地方"),
    ("罗书言", "冷静，关注物资开销", "帮助大家商量建造顺序，减少浪费"),
    ("江暮", "行动力强，遇到分歧会提出折中方案", "与邻居合作建设住宅、工坊和仓库"),
)


def residents():
    return [
        dict(name=name, personality=personality, goal=goal, appearance=i)
        for i, (name, personality, goal) in enumerate(SETTLERS)
    ]


def new_map():
    plots = {}
    for row, z in enumerate((-52, -24, 15, 43, 71), 1):
        for column, x in enumerate((-48, -24, 0, 24, 48), 1):
            key = f"{chr(64 + row)}{column}"
            plots[key] = [x, z]
    spawns = [[(i % 4 - 1.5) * 1.7, (i // 4 - 1.5) * 1.7] for i in range(CAPACITY)]
    land = {
        "capacity": CAPACITY, "plots": plots, "materials": {"wood": 100, "stone": 76},
        "buildings": {}, "recipes": RECIPES,
    }
    layout = {"name": "开拓谷地", "setting": "outdoor", "palette": "forest", "width": 240, "depth": 180, "fixtures": []}
    floor = [-120, -90, 120, 90]
    nav = {
        "floor": floor, "bounds": floor, "spawns": spawns, "walkable": spawns + list(plots.values()),
        "actorRadius": 0.23, "obstacles": {}, "interactions": {},
    }
    return land, layout, nav


def context(state, actor):
    land = state.get("construction")
    if land is None:
        return None
    active = any(b["status"] not in ("completed", "cancelled") for b in land["buildings"].values())
    available = {kind: recipe for kind, recipe in RECIPES.items()
                 if all(land["materials"][material] >= recipe[material] for material in land["materials"])}
    vacant = sorted(
        ((plot, point) for plot, point in land["plots"].items() if plot not in land["buildings"]),
        key=lambda entry: math.dist(entry[1], actor["position"]),
    )
    offer = (state.get("conversation") or {}).get("building_offer")
    return {
        "materials": land["materials"],
        "available_recipes": {} if active else available,
        "vacant_plots": dict(vacant) if not active and available else {},
        "completed": [b["kind"] for b in land["buildings"].values() if b["status"] == "completed"],
        "offer": {"kind": offer["kind"], "plot": offer["plot"]} if offer else None,
        "can_answer": bool(offer and offer["to"] == actor["id"]),
        "active": active,
    }


def validate_turn(state, actor, intent):
    if intent.act not in ("propose_build", "accept_build", "decline_build"):
        return None
    land = state.get("construction")
    conversation = state["conversation"]
    if land is None:
        raise ValueError("当前世界不支持建设")
    if intent.act == "propose_build":
        if conversation.get("building_offer"):
            raise ValueError("已有待答复的建设提议")
        offer = {"from": actor["id"], "to": intent.target, "kind": intent.build_kind, "plot": intent.plot}
    else:
        offer = conversation.get("building_offer")
        if not offer or offer["to"] != actor["id"] or offer["from"] != intent.target:
            raise ValueError("只能答复对方向你发出的建设提议")
        if intent.act == "decline_build":
            return offer
    a, b = (next((p for p in state["agents"] if p["id"] == offer[key]), None) for key in ("from", "to"))
    if not a or not b or a is b or any(p.get("construction_site") for p in (a, b)):
        raise ValueError("需要两位可以参加施工的居民")
    plot, kind = offer["plot"], offer["kind"]
    if plot not in land["plots"] or plot in land["buildings"] or kind not in RECIPES:
        raise ValueError("建筑类型或空地不在当前建设选项中")
    if any(b["status"] not in ("completed", "cancelled") for b in land["buildings"].values()):
        raise ValueError("请先完成正在进行的工程")
    if any(stock < RECIPES[kind][name] for name, stock in land["materials"].items()):
        raise ValueError("该项目的建材不足")
    x, z = land["plots"][plot]
    w, d = RECIPES[kind]["size"]
    if any(abs(p["position"][0] - x) <= w / 2 + .4 and abs(p["position"][1] - z) <= d / 2 + .4
           for p in state["agents"]):
        raise ValueError("该地块上有人，请选择其他空地或稍后再提议")
    return offer


def start_project(state, offer, start_at):
    land = state["construction"]
    plot, kind = offer["plot"], offer["kind"]
    recipe = RECIPES[kind]
    x, z = land["plots"][plot]
    w, d = recipe["size"]
    ids = [offer["from"], offer["to"]]
    for resource in land["materials"]:
        land["materials"][resource] -= recipe[resource]
    land["buildings"][plot] = {
        "plot": plot, "kind": kind, "status": "queued", "progress": 0,
        "workers": ids, "start_at": start_at, "last_work": None,
    }
    state["generated_navigation"]["obstacles"]["construction_" + plot] = [x - w / 2, z - d / 2, x + w / 2, z + d / 2]
    for actor in state["agents"]:
        if actor["id"] in ids:
            actor["construction_site"] = plot


def advance_construction(state, now, stamp, scale):
    from .interactions import release, travel_to
    from .experience import MemoryEngine

    if not (land := state.get("construction")):
        return []
    events = []
    people = {actor["id"]: actor for actor in state["agents"]}
    nav = state["generated_navigation"]
    for plot, building in land["buildings"].items():
        status = building["status"]
        if status in ("completed", "cancelled") or now < building["start_at"]:
            continue
        recipe = RECIPES[building["kind"]]
        actors = [people[uid] for uid in building["workers"] if uid in people]
        x, z = land["plots"][plot]
        w, d = recipe["size"]
        if status == "queued":
            targets = _work_positions(nav, actors, x, z, w, d)
            if not targets:
                building.update(status="travelling", timeout=now, targets=[])
                continue
            building["targets"] = targets
            building.update(status="travelling", timeout=now + 135)
            for actor, target in zip(actors, targets):
                rising = actor.get("posture") == "seated"
                release(state["objects"], actor["id"])
                for key in ("seat", "bed", "restore_activity", "social_override"):
                    actor.pop(key, None)
                actor.update(action="walk_to", posture="standing", plan=f"前往{plot}地块建设{recipe['label']}",
                             gaze_target=None, action_id=str(uuid4()))
                travel_to(actor, target, now, scale, rising=rising, nav=nav)
        elif status == "travelling":
            targets = building["targets"]
            arrived = len(actors) == len(targets) == 2 and all(math.dist(actor["position"], target) < .35
                                                for actor, target in zip(actors, targets))
            if arrived:
                building.update(status="building", last_work=now)
                for actor in actors:
                    actor.pop("travel", None)
                    px, pz = actor["position"]
                    actor.update(action="build", heading=math.atan2(x - px, z - pz),
                                 plan=f"合作建造{recipe['label']}", action_id=str(uuid4()))
                events.append(_event(building, now, stamp, f"{plot} 地块开工 · {recipe['label']}"))
            elif now >= building["timeout"] or any((p.get("travel") or {}).get("blocked") for p in actors):
                building["status"] = "cancelled"
                nav["obstacles"].pop("construction_" + plot, None)
                for resource in land["materials"]:
                    land["materials"][resource] += recipe[resource]
                events.append(_event(building, now, stamp, f"{plot} 地块暂未开工 · 建材已归还"))
        elif status == "building":
            previous = building["progress"]
            building["progress"] = min(1, previous + max(0, now - building["last_work"]) / recipe["seconds"])
            building["last_work"] = now
            for milestone, label in ((.22, "地基完成"), (.63, "墙体完工"), (1, "建筑完成")):
                if previous < milestone <= building["progress"]:
                    event = _event(building, now, stamp, f"{plot} 地块 · {recipe['label']} · {label}")
                    events.append(event)
                    if milestone == 1:
                        for actor in actors:
                            MemoryEngine.observe(actor, {**event, "actor": actor["id"]})
            if building["progress"] >= 1:
                building["status"] = "completed"
        if building["status"] in ("completed", "cancelled"):
            for actor in actors:
                actor.pop("construction_site", None)
                actor.pop("travel", None)
                actor.update(action="idle", next_decision=now, restore_activity=True)
            if building["status"] == "cancelled":
                # Leave the plot available for a subsequent proposal.
                continue
    land["buildings"] = {plot: b for plot, b in land["buildings"].items() if b["status"] != "cancelled"}
    return events


def _work_positions(nav, actors, x, z, w, d):
    from .physics_v6 import navigation_mesh

    if len(actors) != 2:
        return None
    mesh = navigation_mesh(nav)
    options = []
    for sign in (-1, 1):
        edge_x, edge_z = x + sign * (w / 2 + .9), z + sign * (d / 2 + .9)
        options.extend((
            [[x - w / 4, edge_z], [x + w / 4, edge_z]],
            [[edge_x, z - d / 4], [edge_x, z + d / 4]],
        ))
    best_cost, best = math.inf, None
    for side in options:
        for pair in (side, side[::-1]):
            paths = [mesh.route(actor["position"], position) for actor, position in zip(actors, pair)]
            if all(paths):
                cost = sum(math.dist(a, b) for path in paths for a, b in zip(path, path[1:]))
                if cost < best_cost:
                    best_cost, best = cost, pair
    return best


def _event(building, now, stamp, message):
    return {"id": str(uuid4()), "source": "建设系统", "action": "build", "plot": building["plot"],
            "speech": "", "text": message, "sim_time": now, "at": stamp.isoformat()}
