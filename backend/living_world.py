"""One deterministic local checkpoint; complex social reasoning is selected separately."""

import math
from uuid import uuid4

from .catalog import runtime_nav
from .construction import advance_construction
from .daily import DURATION, LABELS, DailyLifeEngine, DailyScheduleEngine
from .experience import MemoryEngine, RelationshipEngine
from .interactions import (
    arrive,
    free,
    inventory,
    key_for,
    occupy,
    release,
    reserve_seat,
    set_bed_contact,
    travel_to,
)
from .physics_v6 import advance_agents, navigation_mesh
from .scene_runtime import learn, objects_for
from .social import ConversationOrchestrator, EmotionEngine


FURNITURE_VERSION = 7


def prepare_furniture(state):
    if state.get("furniture_version") == FURNITURE_VERSION and state.get("objects"):
        return state["objects"]
    old = state.get("objects", {})
    custom = state.get("asset_id") and (
        state["asset_id"] != "university-dormitory" or len(state["agents"]) > 4
    )
    objects = objects_for(state) if custom else inventory()
    for key in old.keys() & objects.keys():
        o = objects[key]
        prior = old[key]
        o.update(
            occupancy=prior["occupancy"], interaction_state=prior["interaction_state"]
        )
        for a in state["agents"]:
            if (
                o["occupancy"] != a["id"]
                and (a.get("activity") or {}).get("location") != key
            ):
                continue
            before, after = prior["interaction_anchor"], o["interaction_anchor"]
            if a.get("travel") and a["travel"]["to"] == before and before != after:
                # Actors already on the old docking leg are inside the old footprint.
                if math.dist(a["position"], before) < math.dist(
                    prior.get("approach", before), before
                ):
                    a["position"] = list(after)
                travel_to(
                    a, after, a["travel"].get("physics_at", a["travel"]["start"]), 1,
                    nav=runtime_nav(state),
                )
            elif not a.get("travel") and math.dist(a["position"], before) < 0.04:
                a["position"] = list(after)
                a.pop("motion_history", None)
                if o.get("seat"):
                    a.update(seat=o["seat"], heading=o["heading"], posture="seated")
                    if a["action"] in ("lying", "sleeping"):
                        a["action"] = "sit"
    # Earlier manual commands could store a dormitory coordinate in another room.
    # Rebind these seated residents once, keeping existing occupied seats intact.
    if custom:
        for a in state["agents"]:
            if (
                a.get("seat")
                or a.get("travel")
                or not (
                    a.get("posture") == "seated" or a["action"] in ("sit", "sit_down")
                )
            ):
                continue
            try:
                seat = reserve_seat(objects, a, state["agents"])
            except ValueError:
                clear = [
                    p
                    for p in runtime_nav(state)["spawns"]
                    if all(
                        other is a or math.dist(p, other["position"]) > 0.47
                        for other in state["agents"]
                    )
                ]
                if clear:
                    a.update(
                        position=min(
                            clear, key=lambda p: math.dist(p, a["position"])
                        ).copy(),
                        posture="standing",
                        action="idle",
                    )
                    a.pop("motion_history", None)
                continue
            a.update(
                position=seat["interaction_anchor"].copy(),
                seat=seat["seat"],
                heading=seat["heading"],
                posture="seated",
                action="sit",
            )
            seat["interaction_state"] = "in_use"
            a.pop("motion_history", None)
    state.update(objects=objects, furniture_version=FURNITURE_VERSION)
    return objects


def checkpoint(state, now, scale, stamp):
    events = []
    for pending in state.pop("lifecycle_events", []):
        events.append({**pending, "at": stamp.isoformat()})
    objects = prepare_furniture(state)
    nav = runtime_nav(state)
    for a in state["agents"]:
        a.pop("travel_trace", None)
    advance_agents(state["agents"], now, nav)
    events.extend(advance_construction(state, now, stamp, scale))
    conversation = state.get("conversation") or {}
    if conversation.get("status") == "active" and (site := conversation.get("worksite")):
        project = state["construction"]["buildings"].get(site)
        if not project or project["status"] != "building":
            ConversationOrchestrator.close(state, now, "工地上的交流结束")
    for a in state["agents"]:
        old = a.get("motion_history", [])
        new = a.get("travel_trace", [])
        tail = [p for p in old if p[0] >= now - max(6, scale * 2.5)]
        after = tail[-1][0] if tail else float("-inf")
        tail.extend(p for p in new if p[0] > after)
        if not tail or tail[-1][0] < now:
            tail.append([now, *a["position"]])
        a["motion_history"] = tail[-180:]
    noise = {
        p["id"]: sum(
            max(0, 1 - math.dist(p["position"], q["position"]) / 5)
            for q in state["agents"]
            if q is not p and q["action"] in ("talk", "typing", "tidy")
        )
        for p in state["agents"]
    }
    for slot, a in enumerate(state["agents"]):
        DailyLifeEngine.hydrate(a, slot, now)
        DailyLifeEngine.integrate(a, now, noise[a["id"]])
        EmotionEngine.update(a, now)
        if a.get("construction_site"):
            continue
        if a.get("blocked_fixtures"):
            a["blocked_fixtures"] = {key: until for key, until in a["blocked_fixtures"].items() if until > now}
        reached = not a.get("travel")
        travel = a.get("travel")
        if travel and (travel.get("blocked") == "no_route"
                       or now - travel["start"] > max(150, travel.get("duration", 0) * 1.6 + 30)):
            a.pop("travel", None)
            release(objects, a["id"])
            activity = a.get("activity")
            if activity and activity.get("status") == "approaching" and activity.get("location"):
                a.setdefault("blocked_fixtures", {})[activity["location"]] = now + 300
                a.update(action="idle", posture="standing")
            if a.pop("manual_goal", None):
                a.pop("manual_seat", None)
                a.update(action="idle", posture="standing")
                a.pop("manual_until", None)
            a.pop("social_override", None)
            if a.get("activity"):
                a["activity"].update(ends=now, status="interrupted")
                if a["activity"].get("creator"):
                    a.pop("manual_until", None)
            a["next_decision"] = now
        if a.get("manual_until", 0) > now:
            task = a.get("activity", {})
            if reached and task.get("creator") and task["status"] == "approaching":
                obj = objects[task["location"]]
                if math.dist(a["position"], obj["interaction_anchor"]) <= 0.025:
                    arrive(a, objects)
            if reached and a.get("manual_goal"):
                goal = a.pop("manual_goal")
                seat = objects.get(a.get("manual_seat"))
                if goal in ("sit_down", "lie_down") and seat and seat["occupancy"] == a["id"]:
                    a.update(heading=seat["heading"], posture=seat["posture"],
                             action="sit" if goal == "sit_down" else "lying")
                    if seat.get("seat"):
                        a["seat"] = seat["seat"]
                    set_bed_contact(a, seat)
                    seat["interaction_state"] = "in_use"
                else:
                    a.update(action="idle", posture="standing")
            continue
        if a.get("restore_activity"):
            a.pop("restore_activity")
            if a.get("activity") and not a.get("accepted_activity"):
                remaining = a["activity"].pop(
                    "remaining", max(0, a["activity"]["ends"] - now)
                )
                a["activity"]["ends"] = now + remaining
                if not occupy(a, objects, slot, now, scale, nav=nav):
                    a["activity"]["ends"] = now
        if a.get("social_override"):
            continue
        if (
            reached
            and not a.get("travel")
            and a.get("activity", {}).get("status") == "approaching"
        ):
            obj = objects[a["activity"]["location"]]
            if math.dist(a["position"], obj["interaction_anchor"]) > 0.025:
                travel_to(a, obj["interaction_anchor"], now, scale, nav=nav)
            else:
                arrive(a, objects)
        if a.get("travel"):
            continue
        if now < a["next_decision"] and not a.get("accepted_activity"):
            continue
        available = lambda kind: free(objects, key_for(kind, slot, objects, a), a["id"])
        accepted = a.pop("accepted_activity", None)
        if accepted and available(accepted):
            if a.get("activity"):
                a["previous_activity"] = {**a["activity"], "status": "interrupted"}
            a["activity"] = {
                "kind": accepted,
                "goal": a["goal"],
                "started": now,
                "ends": now + DURATION[accepted],
                "priority": 90,
                "next": a["habit"],
                "interruptions": ["urgent_need", "creator"],
                "status": "active",
            }
            event = {
                "id": str(uuid4()),
                "actor": a["id"],
                "source": "生活引擎",
                "action": accepted,
                "speech": "",
                "text": a["name"] + " 接受邀请，开始" + LABELS[accepted],
                "sim_time": now,
            }
        else:
            event = DailyLifeEngine.transition(a, now, available)
        if not a.get("activity"):
            a["next_decision"] = now + 20
            continue
        a["next_decision"] = min(
            a["activity"]["ends"], now + 20 + a["traits"]["patience"] * 0.4
        )
        if event:
            learn(a, a.get("previous_activity"), now)
            if a.get("reflection", {}).get("at") == now:
                event["previous_outcome"] = dict(a["reflection"])
            occupy(a, objects, slot, now, scale, nav=nav)
            if a["activity"]["kind"] in ("working", "coordination", "survey"):
                a["plan"] = LABELS[a["activity"]["kind"]] + " · " + a["goal"]
                event["text"] = a["name"] + " · " + a["plan"]
            a["action_id"] = event["id"]
            event.update(at=stamp.isoformat(), object=a["activity"]["location"])
            MemoryEngine.observe(a, event)
            events.append(event)
    state["life_version"] = 3
    return events


def social_actor(state, now, scale, *, anticipate=False):
    active = state.get("conversation")
    if active and active["status"] == "active":
        if any(
            DailyScheduleEngine.current(a, now)[0] == "sleeping"
            and free(state["objects"], key_for("sleeping", slot, state["objects"], a), a["id"])
            for slot, a in enumerate(state["agents"])
            if a["id"] in active["participants"]
        ):
            ConversationOrchestrator.close(state, now, "夜深了，回去睡觉")
            return None
        if any(
            max(a["needs"]["thirst"], a["needs"]["sleepiness"]) > 92
            for a in state["agents"]
            if a["id"] in active["participants"]
        ):
            ConversationOrchestrator.close(state, now, "紧急生活需求")
            return None
    a = ConversationOrchestrator.select(state, now, anticipate=anticipate)
    if not a:
        return None
    c = state["conversation"]
    if a.get("manual_until", 0) > now:
        ConversationOrchestrator.close(state, now, "创作者正在控制人物")
        return None
    if a.get("travel"):
        return None
    if not c["turn_history"] and not c.get("worksite"):
        other = next(
            (b for b in state["agents"] if b["id"] in c["participants"] and b is not a),
            None,
        )
        if other and math.dist(a["position"], other["position"]) > 2.5:
            if c.get("approached"):
                ConversationOrchestrator.close(state, now, "对方走远了")
                return None
            nav = runtime_nav(state)
            mesh = navigation_mesh(nav)
            x, z = other["position"]
            face = mesh.docks.get((x, z), (x, z))
            offsets = ((1.5, 0), (-1.5, 0), (0, 1.5), (0, -1.5),
                       (1.05, 1.05), (-1.05, 1.05), (1.05, -1.05), (-1.05, -1.05))
            candidates = sorted(([x + dx, z + dz] for dx, dz in offsets),
                                key=lambda p: math.dist(a["position"], p))
            target = next((
                p for p in candidates
                if all(q is a or math.dist(q["position"], p) > 0.65 for q in state["agents"])
                and mesh.clear(p, face)
                and mesh.route(a["position"], p)
            ), None)
            if target is None:
                ConversationOrchestrator.close(state, now, "暂时无法走近对方")
                return None
            release(state["objects"], a["id"])
            rising = a.get("posture") == "seated"
            a.pop("seat", None)
            a.update(
                action="walk_to",
                posture="standing",
                social_override=True,
                gaze_target=other["id"],
                action_id=str(uuid4()),
            )
            travel_to(a, target, now, scale, rising=rising, nav=nav)
            c["approached"] = True
            return None
    return a


def apply_turn(state, a, intent, now, stamp, provider="模型"):
    event = ConversationOrchestrator.commit(state, a, intent, now, stamp, provider)
    if not event:
        return {
            "id": str(uuid4()),
            "actor": a["id"],
            "source": "社交系统",
            "speech": "",
            "action": "end",
            "text": a["name"] + " 结束了这次交谈",
            "sim_time": now,
            "at": stamp.isoformat(),
            "conversation_id": state["conversation"]["id"],
        }
    b = next((p for p in state["agents"] if p["id"] == intent.target), None)
    MemoryEngine.observe(a, event)
    if b:
        MemoryEngine.observe(b, event)
        for person, partner in ((a, b), (b, a)):
            if not person.get("construction_site") and person.get("posture", "standing") == "standing":
                person["heading"] = math.atan2(
                    partner["position"][0] - person["position"][0],
                    partner["position"][1] - person["position"][1],
                )
        RelationshipEngine.apply(a, b, event, False)
        RelationshipEngine.apply(b, a, event, True)
        event["relationship_after"] = {
            a["id"]: dict(a["relations"].get(b["id"], {})),
            b["id"]: dict(b["relations"].get(a["id"], {})),
        }
    event["audience"] = [a["id"]] + ([b["id"]] if b else [])
    # Hearing is evaluated at the event, not inferred retroactively at the next turn.
    for p in state["agents"]:
        if p is a or p is b or not b or p.get("activity", {}).get("kind") == "sleeping":
            continue
        attention = 3.3 + p["traits"]["openness"] * 0.014
        if p.get("activity", {}).get("kind") == "studying":
            attention -= 1.6
        if math.dist(p["position"], a["position"]) <= attention:
            event["audience"].append(p["id"])
            MemoryEngine.observe(p, event)
    return event
