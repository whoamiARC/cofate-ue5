"""Read immutable keyframes and state deltas. Reading never schedules an agent."""

import json
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import text

from .life import Strict
from .scenarios import ScenarioSpec
from .simulation import record


class Fork(Strict):
    at: datetime
    name: str = Field(min_length=1, max_length=100)
    frame_seq: int | None = Field(default=None, ge=1)
    variables: dict[str, float] = Field(default_factory=dict, max_length=20)
    rule: str = Field(default="", max_length=400)


def restore(db, wid, at, seq=None):
    if at.tzinfo is None:
        raise HTTPException(422, "需要带时区的模拟时间")
    params = {"w": wid, "t": at, "cap": seq if seq is not None else 9223372036854775807}
    if seq is not None and not db.scalar(
        text(
            "SELECT 1 FROM simulation_frames WHERE world_id=:w AND seq=:cap AND sim_at<=:t"
        ),
        params,
    ):
        raise HTTPException(422, "录像游标与该时刻不匹配")
    if not db.scalar(
        text(
            "SELECT 1 FROM simulation_frames WHERE world_id=:w AND sim_at>=:t LIMIT 1"
        ),
        params,
    ):
        raise HTTPException(422, "时刻超出录像范围")
    frame = (
        db.execute(
            text("""SELECT seq,sim_at,delta,rate,clock_status FROM simulation_frames
        WHERE world_id=:w AND seq<=:cap AND full_frame AND sim_at<=:t ORDER BY sim_at DESC,seq DESC LIMIT 1"""),
            params,
        )
        .mappings()
        .first()
    )
    if not frame:
        raise HTTPException(404, "该时刻尚无录像")
    state = frame["delta"]
    for change in db.execute(
        text("""SELECT seq,sim_at,delta,full_frame,rate,clock_status FROM simulation_frames
        WHERE world_id=:w AND seq>:s AND seq<=:cap AND sim_at<=:t ORDER BY seq"""),
        {**params, "s": frame["seq"]},
    ).mappings():
        delta = change["delta"]
        if change["full_frame"]:
            state = delta
            frame = change
            continue
        state.update(delta["set"])
        for k in delta["remove"]:
            state.pop(k, None)
        frame = change
    for a in state.get("agents", []):
        a["pose_phase"] = max(
            0, at.timestamp() - a.get("activity", {}).get("started", at.timestamp())
        )
        # Positions during the next interval come from its actual physics trace.
    future = (
        None
        if at == frame["sim_at"]
        else db.scalar(
            text(
                "SELECT delta FROM simulation_frames WHERE world_id=:w AND sim_at>:t ORDER BY sim_at,seq LIMIT 1"
            ),
            params,
        )
    )
    next_agents = (future or {}).get("agents") or (future or {}).get("set", {}).get(
        "agents", []
    )
    by_id = {a["id"]: a for a in state.get("agents", [])}
    for nxt in next_agents:
        actor = by_id.get(nxt["id"])
        if not actor:
            continue
        for p, q in zip(
            nxt.get("motion_history", []), nxt.get("motion_history", [])[1:]
        ):
            if p[0] <= at.timestamp() <= q[0] and q[0] > p[0]:
                t = (at.timestamp() - p[0]) / (q[0] - p[0])
                actor["position"] = [p[i] + t * (q[i] - p[i]) for i in (1, 2)]
                break
    state.pop("memory_job", None)
    return state, frame


def routes(transaction, accessible):
    router = APIRouter(prefix="/api/worlds")

    def access(ctx, wid, edit=False):
        w = accessible(ctx, wid)
        if edit and w["role"] not in ("OWNER", "EDITOR"):
            raise HTTPException(403, "需要编辑权限")
        return ctx[0], w

    @router.get("/{wid}/recording")
    def timeline(wid: UUID, after: int = 0, ctx=Depends(transaction)):
        db, _ = access(ctx, wid)
        times = db.execute(
            text(
                "SELECT min(sim_at),max(sim_at),count(*),min(seq),max(seq) FROM simulation_frames WHERE world_id=:w"
            ),
            {"w": wid},
        ).one()
        events = db.execute(
            text("""SELECT sequence_number,occurred_at,frame_seq,payload FROM world_events WHERE world_id=:w
           AND sequence_number>:a AND payload ? 'sim_time' AND to_timestamp((payload->>'sim_time')::float)>=:start
           ORDER BY sequence_number LIMIT 501"""),
            {"w": wid, "a": after, "start": times[0]},
        ).all()
        return {
            "start": times[0],
            "end": times[1],
            "frames": times[2],
            "first_seq": times[3],
            "last_seq": times[4],
            "events": [
                {
                    **p,
                    "event_id": p["id"],
                    "simulation_id": wid,
                    "agent_id": p.get("actor"),
                    "event_type": p.get(
                        "event_type",
                        "dialogue"
                        if p.get("speech")
                        else "agent_action"
                        if p.get("actor")
                        else "world_event",
                    ),
                    "sequence_number": n,
                    "frame_seq": seq,
                    "wall_timestamp": wall,
                }
                for n, wall, seq, p in events[:500]
            ],
            "next": events[499][0] if len(events) > 500 else None,
        }

    @router.get("/{wid}/recording/frame")
    def frame(
        wid: UUID, at: datetime, frame_seq: int | None = None, ctx=Depends(transaction)
    ):
        db, w = access(ctx, wid)
        state, f = restore(db, wid, at, frame_seq)
        return {
            "state": state,
            "at": at,
            "world": {**w, "status": f["clock_status"], "time_scale": f["rate"]},
            "sequence_number": f["seq"],
        }

    @router.post("/{wid}/recording/snapshot")
    def snapshot(wid: UUID, ctx=Depends(transaction)):
        db, _ = access(ctx, wid, True)
        db.execute(text("SELECT set_config('cofate.keyframe','1',true)"))
        db.execute(
            text(
                "UPDATE world_runtime SET state=state,revision=revision+1 WHERE world_id=:w"
            ),
            {"w": wid},
        )
        return {"saved": True}

    @router.post("/{wid}/branches", status_code=201)
    def branch(wid: UUID, data: Fork, ctx=Depends(transaction)):
        db, w = access(ctx, wid, True)
        state, f = restore(db, wid, data.at, data.frame_seq)
        latest = db.scalar(
            text("SELECT max(sim_at) FROM simulation_frames WHERE world_id=:w"),
            {"w": wid},
        )
        if data.at > latest:
            raise HTTPException(422, "分支时间超出录像")
        if data.rule:
            state["rule"] = data.rule
        child = db.scalar(
            text(
                "INSERT INTO worlds(owner_id,name,description,scene_id) VALUES(:u,:n,:d,:s) RETURNING id"
            ),
            {
                "u": ctx[1]["id"],
                "n": data.name,
                "d": w["description"],
                "s": w["scene_id"],
            },
        )
        db.execute(
            text(
                """UPDATE worlds SET parent_world=:w,branch_at=:t,simulated_at=:t,time_scale=:r,status='PAUSED' WHERE id=:c"""
            ),
            {"w": wid, "c": child, "t": data.at, "r": f["rate"]},
        )
        if data.variables.keys() - state.get("variables", {}).keys():
            raise HTTPException(422, "未定义的情景变量")
        if state.get("scenario_spec"):
            spec = ScenarioSpec.model_validate(state["scenario_spec"])
            spec.title = data.name
            for v in spec.variables:
                v.initial = data.variables.get(v.id, state["variables"][v.id])
                if v.id in data.variables:
                    v.provenance = "ASSUMPTION"
                    v.source = "用户在录像分支中修改初值"
            if data.rule:
                spec.rules.append(data.rule)
                spec.assumptions.append(data.rule)
            try:
                spec = ScenarioSpec.model_validate(spec.model_dump())
            except ValueError:
                raise HTTPException(422, "分支条件超出变量范围")
            pid = db.scalar(
                text(
                    "INSERT INTO scenario_projects(owner_id,description,spec,world_id) VALUES(:u,:d,CAST(:s AS jsonb),:w) RETURNING id"
                ),
                {
                    "u": ctx[1]["id"],
                    "d": state.get("original_description", spec.description),
                    "s": spec.model_dump_json(),
                    "w": child,
                },
            )
            state.update(
                project_id=str(pid),
                scenario_spec=spec.model_dump(),
                scenario_origin=data.at.timestamp(),
                scenario_step=0,
                variables={v.id: v.initial for v in spec.variables},
            )
        db.execute(
            text(
                "INSERT INTO world_runtime(world_id,state) VALUES(:w,CAST(:s AS jsonb))"
            ),
            {"w": child, "s": json.dumps(state)},
        )
        record(db, child, "从录像创建分支", "Creator", data.at)
        return {"id": child}

    return router
