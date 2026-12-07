import asyncio
import json
import math
from copy import deepcopy
from contextlib import contextmanager
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer
from pydantic import Field
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from .auth import identity
from .catalog import asset, runtime_nav, scene_people
from .clock import instant, stamp, timings
from .gateway import account_version, configured
from .life import (
    DEFAULTS,
    Intent,
    Resident,
    Strict,
    execute,
    new_agent,
    remember,
)
from .simulation import advance, log, record, save
from .living_world import FURNITURE_VERSION, prepare_furniture
from .resident_visuals import distinct_appearances


class FixtureIntent(Intent):
    action: Literal["typing", "drinking", "eating"]


class Command(Strict):
    agent_id: UUID
    intent: Intent | FixtureIntent


class Message(Strict):
    agent_id: UUID
    text: str = Field(min_length=1, max_length=360)


class Rules(Strict):
    rule: str = Field(max_length=400)
    time_scale: int = Field(ge=1, le=60)


def display_time(event):
    if event.get("sim_time") is not None:
        return {
            **event,
            "at": stamp(event["sim_time"]).isoformat(),
            "clock_kind": "simulation",
        }
    return {**event, "clock_kind": "legacy_wall"}


def routes(transaction, accessible):
    router = APIRouter(prefix="/api/worlds")

    def runtime(ctx, wid, roles=None):
        db, _ = ctx
        world = accessible(ctx, wid)
        if roles and world["role"] not in roles:
            raise HTTPException(403, "权限不足")
        query = "SELECT * FROM world_runtime WHERE world_id=:w" + (
            " FOR UPDATE" if roles else ""
        )
        row = db.execute(text(query), {"w": wid}).mappings().first()
        if not row:
            raise HTTPException(
                409, "此世界的场景尚无可运行的三维资产，原场景选择已保留。"
            )
        if roles:
            # A newer manual command supersedes in-flight reasoning on the old snapshot.
            row["state"].pop("reason_job", None)
        return db, row

    editors = ("OWNER", "EDITOR")

    @router.get("/defaults/residents")
    def defaults(asset_id: str | None = None, ctx=Depends(transaction)):
        if asset_id:
            scene = asset("scene", asset_id)
            if not scene:
                raise HTTPException(404, "场景不存在")
            if scene.get("defaultResidents"):
                return [
                    {key: person[key] for key in Resident.model_fields if key in person}
                    for person in scene_people(scene, include_capacity=True)
                ]
        return DEFAULTS

    @router.get("/{wid}/runtime")
    def snapshot(wid: UUID, response: Response, ctx=Depends(transaction)):
        response.headers["Cache-Control"] = "no-store"
        return view(wid, ctx)

    def view(wid, ctx):
        db, row = runtime(ctx, wid)
        world = dict(accessible(ctx, wid))
        clock = timings(db, wid)
        world.update(simulated_at=clock["sim_time"], status=clock["simulation_status"], time_scale=clock["time_scale"])
        events = db.scalars(
            text(
                "SELECT payload FROM world_events WHERE world_id=:w ORDER BY sequence_number DESC LIMIT 80"
            ),
            {"w": wid},
        ).all()
        # Consolidation queues and retrieval indexes are worker-only. Keep the
        # public v2 fields (including each resident's working memory) intact.
        state = dict(row["state"])
        if state.get("furniture_version") != FURNITURE_VERSION or not state.get("objects"):
            state = deepcopy(state)
            prepare_furniture(state)
        state.pop("reason_job", None)
        state.pop("memory_job", None)
        state["agents"] = [
            {
                k: v
                for k, v in a.items()
                if k
                not in (
                    "episodes",
                    "consolidate",
                    "semantic",
                    "relationship_memory",
                    "personality_basis",
                    "daily_journal",
                    "observed_preferences",
                    "emotional_memory",
                )
            }
            for a in state["agents"]
        ]
        for actor, look in zip(state["agents"], distinct_appearances(state["agents"])):
            actor["visual_appearance"] = look
        if world["status"] == "RUNNING":
            from .scene_runtime import motion_preview

            paths = motion_preview(state, world["time_scale"])
            for actor in state["agents"]:
                if actor["id"] in paths:
                    actor["motion_preview"] = paths[actor["id"]]
        state.pop("generated_navigation", None)
        conversation = state.get("conversation") or {}
        if conversation.get("status") == "active":
            turn = next((item for item in reversed(conversation.get("turn_history", []))
                         if item.get("speech")), None)
            if turn and turn.get("target") not in (None, "participant"):
                state["active_dialogue"] = {"speaker": turn["actor"], "listener": turn["target"]}
        return {
            "world": world,
            "clock": dict(clock),
            "waiting_for_model": bool((job := row["state"].get("reason_job")) and not job.get("result")),
            "state": state,
            "last_tick": row["last_tick"],
            "events": [display_time(e) for e in events],
            "revision": row["revision"],
            "ai_configured": configured(db, world["owner_id"], wid, "dialogue"),
            "ai_calls_enabled": account_version(db, world["owner_id"]) is not None,
        }

    @router.get("/{wid}/runtime/stream")
    def stream(wid: UUID, token=Depends(HTTPBearer(auto_error=False))):
        def read(previous):
            # Each read rechecks JWT expiry, account status and world membership.
            # No DB connection is retained while waiting for the next revision.
            with contextmanager(transaction)(identity(token)) as ctx:
                db, _ = ctx
                revision = db.scalar(
                    text("SELECT revision FROM world_runtime WHERE world_id=:w"),
                    {"w": wid},
                )
                if revision is None:
                    accessible(ctx, wid)
                    raise HTTPException(409, "此场景尚无可运行的三维资产")
                if previous == revision:
                    return None
                return view(wid, ctx)

        first = read(None)

        async def frames():
            snapshot = first
            revision = None
            for _ in range(50):
                if snapshot:
                    revision = snapshot["revision"]
                    payload = json.dumps(
                        jsonable_encoder(snapshot),
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    yield f"id: {revision}\nevent: runtime\ndata: {payload}\n\n"
                else:
                    yield ": heartbeat\n\n"
                await asyncio.sleep(0.85)
                try:
                    snapshot = await run_in_threadpool(read, revision)
                except HTTPException:
                    return

        return StreamingResponse(
            frames(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
        )

    @router.get("/{wid}/agents/{agent_id}/dialogue")
    def dialogue(
        wid: UUID, agent_id: UUID, before: UUID | None = None, ctx=Depends(transaction)
    ):
        db, row = runtime(ctx, wid)
        if not any(a["id"] == str(agent_id) for a in row["state"]["agents"]):
            raise HTTPException(404, "未找到人物")
        query = """SELECT payload FROM world_events WHERE world_id=:w AND payload->>'speech'<>''
            AND (payload->>'actor'=:agent OR payload->>'target'=:agent)"""
        if before:
            query += " AND (occurred_at,id)<(SELECT occurred_at,id FROM world_events WHERE world_id=:w AND id=:before)"
        rows = db.scalars(
            text(query + " ORDER BY occurred_at DESC,id DESC LIMIT 41"),
            {"w": wid, "agent": str(agent_id), "before": before},
        ).all()
        return {
            "events": [display_time(e) for e in rows[:40]],
            "next": rows[39]["id"] if len(rows) > 40 else None,
        }

    @router.post("/{wid}/actions")
    def action(wid: UUID, data: Command, ctx=Depends(transaction)):
        db, row = runtime(ctx, wid, editors)
        state = row["state"]
        objects = prepare_furniture(state)
        actor = next(
            (a for a in state["agents"] if a["id"] == str(data.agent_id)), None
        )
        if actor is None:
            raise HTTPException(422, "请选择在场人物")
        if actor.get("construction_site") or (
            data.intent.action == "talk" and any(
                person["id"] == data.intent.target and person.get("construction_site") for person in state["agents"]
            )
        ):
            raise HTTPException(409, "该人物正在前往工地或施工")
        original = actor["position"].copy()
        heading = actor["heading"]
        world = accessible(ctx, wid)
        city = state.get("city")
        if city and data.intent.action == "walk_to" and world["status"] != "RUNNING":
            raise HTTPException(409, "请先运行世界，再指定跨区步行")
        if isinstance(data.intent, FixtureIntent):
            from .interactions import occupy
            from .social import ConversationOrchestrator

            if world["status"] != "RUNNING":
                raise HTTPException(409, "请先运行或恢复世界，再让人物使用设施")
            verb = data.intent.action
            slot = state["agents"].index(actor)
            professional = actor.get("scene_category") in ("office", "city")
            kind = {"typing": "working" if professional else "studying",
                    "drinking": "drinking", "eating": "eating"}[verb]
            current = instant(db, wid)
            now = current.timestamp()
            until = now + max(90, 14 * world["time_scale"])
            ConversationOrchestrator.close(state, now, "创作者指定动作")
            actor["activity"] = {
                "kind": kind, "started": now, "ends": until, "status": "active",
                "next": actor.get("habit", ""), "creator": True,
            }
            if not occupy(actor, objects, slot, now, world["time_scale"], keep_seat=True, nav=runtime_nav(state)):
                raise HTTPException(409, "场景中没有可用的设施，或设施正被其他人物使用")
            for key in ("manual_goal", "manual_seat", "motion_history", "restore_activity", "accepted_activity"):
                actor.pop(key, None)
            event_id = str(uuid4())
            actor.update(action_id=event_id, manual_until=until, next_decision=until)
            label = {"typing": "用电脑", "drinking": "喝水", "eating": "吃饭"}[verb]
            event = {"id": event_id, "source": "Creator", "actor": actor["id"], "action": verb,
                     "text": actor["name"] + " · " + label, "speech": "", "at": current.isoformat()}
            remember(actor, event)
            state["priority"] = None
            log(db, wid, event)
            save(db, wid, state)
            return event
        try:
            event = execute(
                row["state"],
                str(data.agent_id),
                data.intent,
                "Creator",
                instant(db, wid),
                destinations={district["id"]: district["point"] for district in city["locations"]} if city else None,
            )
        except (KeyError, ValueError) as e:
            raise HTTPException(422, str(e))
        from .interactions import release, reserve_seat, set_bed_contact, travel_to
        from .social import ConversationOrchestrator

        sim_time = instant(db, wid).timestamp()
        state = row["state"]
        ConversationOrchestrator.close(state, sim_time, "创作者指定动作")
        touched = {str(data.agent_id)}
        if data.intent.action == "talk":
            touched.add(data.intent.target)
        for a in state["agents"]:
            if a["id"] in touched:
                a.update(manual_until=sim_time + 90, next_decision=sim_time + 90)
                a.pop("travel", None)
                if a.get("activity"):
                    a["activity"]["ends"] = sim_time
        verb = data.intent.action
        goal, actor["position"] = actor["position"], original
        actor.pop("manual_goal", None)
        if verb in ("walk_to", "sit_down", "lie_down", "stand_up"):
            posture = {"sit_down": "seated", "lie_down": "reclined"}.get(verb)
            if posture:
                try:
                    seat = reserve_seat(
                        objects, actor, state["agents"], data.intent.target, posture
                    )
                except ValueError as exc:
                    raise HTTPException(409, str(exc))
                goal = seat["interaction_anchor"]
            else:
                bed = next((obj for obj in objects.values() if obj.get("posture") == "reclined"
                            and obj["occupancy"] == actor["id"]), None)
                release(objects, actor["id"])
                actor.pop("manual_seat", None)
                support = actor.get("seat")
                at_transfer = (
                    support and math.dist(original, (support[0], support[2])) >= 0.24
                )
                if verb == "stand_up" and bed:
                    goal = bed["approach"]
                    actor["heading"] = heading
                elif verb == "stand_up" and at_transfer:
                    goal = original
                    actor["heading"] = heading
                elif state.get("asset_id"):
                    nav = runtime_nav(state)
                    choices = [
                        p
                        for p in (
                            nav["walkable"] if verb == "walk_to" else nav["spawns"]
                        )
                        if all(
                            q is actor or math.dist(q["position"], p) > 0.47
                            for q in state["agents"]
                        )
                    ]
                    if not choices:
                        raise HTTPException(409, "没有可用位置")
                    goal = min(choices, key=lambda p: math.dist(p, goal))
            rising = actor.get("posture") in ("seated", "reclined")
            actor.pop("seat", None)
            actor.pop("bed", None)
            actor.pop("motion_history", None)
            actor["posture"] = "standing"
            if world["status"] == "RUNNING" and goal != original:
                travel_to(actor, goal, sim_time, world["time_scale"], rising=rising,
                          nav=runtime_nav(state) if city else None)
                actor.update(manual_goal=verb, action="walk_to")
                if city:
                    actor["manual_until"] = sim_time + max(90, actor["travel"]["duration"] * 1.7 + 45)
                    actor["next_decision"] = actor["manual_until"]
            else:
                actor["position"] = goal.copy()
                actor["action"] = "idle"
                if posture:
                    actor.update(
                        posture=posture,
                        action="sit" if verb == "sit_down" else "lying",
                        heading=seat["heading"],
                    )
                    if seat.get("seat"):
                        actor["seat"] = seat["seat"]
                    set_bed_contact(actor, seat)
                    seat["interaction_state"] = "in_use"
        elif actor.get("posture") in ("seated", "reclined"):
            actor["heading"] = heading
        if verb in ("talk", "listen", "turn_to"):
            actor["gaze_target"] = data.intent.target
            if verb == "talk":
                next(a for a in state["agents"] if a["id"] == data.intent.target)[
                    "gaze_target"
                ] = actor["id"]
        if city and verb == "walk_to":
            destination = next(district["name"] for district in city["locations"] if district["id"] == data.intent.target)
            event["text"] = actor["name"] + " · 步行前往" + destination
        state["priority"] = None
        log(db, wid, event)
        save(db, wid, row["state"])
        return event

    @router.post("/{wid}/residents")
    def add(wid: UUID, data: Resident, ctx=Depends(transaction)):
        db, row = runtime(ctx, wid, editors)
        state = row["state"]
        generated = state.get("generated_scene")
        if not generated and len(state["agents"]) >= state.get("city", {}).get("capacity", 4):
            raise HTTPException(409, "当前场景没有空余位置")
        if state.get("asset_id"):
            scene = asset("scene", state["asset_id"])
            nav = runtime_nav(state)
            capacity = scene["capacity"] if scene else state["scene_capacity"]
            spot = next(
                (
                    p
                    for p in nav["spawns"]
                    if all(math.dist(p, a["position"]) >= 0.62 for a in state["agents"])
                ),
                None,
            )
            if spot is None or len(state["agents"]) >= capacity:
                raise HTTPException(409, "当前场景没有空余位置")
            agent = new_agent(data.model_dump(), len(state["agents"]) % 4)
            agent.update(
                position=spot.copy(),
                scene_category=state.get("scene_category") if generated else scene["category"],
                scene_name=state["scene_name"],
                city_citizen=bool(state.get("city")),
            )
        else:
            agent = new_agent(data.model_dump(), len(state["agents"]))
        state["agents"].append(agent)
        save(db, wid, state)
        record(db, wid, data.name + " 加入世界", "Creator", instant(db, wid))
        return agent

    @router.patch("/{wid}/rules")
    def rules(wid: UUID, data: Rules, ctx=Depends(transaction)):
        db, row = runtime(ctx, wid, editors)
        advance(db, wid)
        db.execute(
            text("UPDATE worlds SET time_scale=:scale WHERE id=:w"),
            {"w": wid, "scale": data.time_scale},
        )
        previous_rule = row["state"].get("rule", "")
        row["state"]["rule"] = data.rule
        save(db, wid, row["state"])
        event = record(
            db,
            wid,
            "更新世界规则与时间倍率",
            "Creator",
            instant(db, wid),
            rule=data.rule,
            previous_rule=previous_rule,
            time_scale=data.time_scale,
        )
        return {**event, **clock_change(db, wid, row["revision"] + 1)}

    @router.patch("/{wid}/residents/{agent_id}")
    def edit_resident(
        wid: UUID, agent_id: UUID, data: Resident, ctx=Depends(transaction)
    ):
        db, row = runtime(ctx, wid, editors)
        agent = next(
            (a for a in row["state"]["agents"] if a["id"] == str(agent_id)), None
        )
        if not agent:
            raise HTTPException(404, "未找到人物")
        agent.update(data.model_dump(exclude_unset=True))
        save(db, wid, row["state"])
        return record(db, wid, data.name + " 的档案已更新", "Creator", instant(db, wid))

    @router.post("/{wid}/messages")
    def message(wid: UUID, data: Message, ctx=Depends(transaction)):
        db, row = runtime(ctx, wid, (*editors, "PARTICIPANT"))
        state = row["state"]
        target = next(
            (a for a in state["agents"] if a["id"] == str(data.agent_id)), None
        )
        if not target:
            raise HTTPException(404, "未找到人物")
        event = {
            "id": str(uuid4()),
            "source": "Participant",
            "target": target["id"],
            "text": ctx[1]["display_name"] + " → " + target["name"] + "：" + data.text,
            "at": instant(db, wid).isoformat(),
            "speech": data.text,
        }
        log(db, wid, event)
        remember(target, event)
        target.setdefault("inbox", []).append(event["id"])
        target["next_decision"] = 0
        state.update(priority=target["id"], was_reply=False, social_due=0)
        save(db, wid, state)
        db.execute(
            text("UPDATE world_runtime SET ai_due=now() WHERE world_id=:w"), {"w": wid}
        )
        return event

    def clock_change(db, wid, revision):
        return {"clock": dict(timings(db, wid)), "revision": revision}

    def control(wid, ctx, expected, status, label):
        db, row = runtime(ctx, wid, editors)
        old = db.scalar(
            text("SELECT status FROM worlds WHERE id=:w FOR UPDATE"), {"w": wid}
        )
        if old == status:
            return {"status": status, **clock_change(db, wid, row["revision"])}
        if old != expected:
            raise HTTPException(409, "世界当前状态不允许该操作")
        advance(db, wid)
        db.execute(
            text("UPDATE worlds SET status=:status,updated_at=now() WHERE id=:w"),
            {"status": status, "w": wid},
        )
        save(db, wid, row["state"])
        db.execute(
            text("UPDATE world_runtime SET due_at=now() WHERE world_id=:w"), {"w": wid}
        )
        record(db, wid, label, "系统", instant(db, wid))
        return {"status": status, **clock_change(db, wid, row["revision"] + 1)}

    @router.post("/{wid}/start")
    def start(wid: UUID, ctx=Depends(transaction)):
        return control(wid, ctx, "CREATED", "RUNNING", "世界开始运行")

    @router.post("/{wid}/pause")
    def pause(wid: UUID, ctx=Depends(transaction)):
        return control(wid, ctx, "RUNNING", "PAUSED", "世界已暂停")

    @router.post("/{wid}/resume")
    def resume(wid: UUID, ctx=Depends(transaction)):
        return control(wid, ctx, "PAUSED", "RUNNING", "世界恢复运行")

    return router
