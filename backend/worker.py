"""Run independently with python -m backend.worker."""

import logging
import os
import time
from threading import Event, Thread
from uuid import uuid4

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

from .clock import SIM_TIME
from .clock import stamp as simstamp
from .experience import MemoryEngine
from .gateway import configured, last_provider, scope
from .living_world import apply_turn, checkpoint, social_actor
from .reasoning import reason
from .routed_tasks import assigned, summarize_pending
from .scene_runtime import advance_variables
from .simulation import advance, log, record, save
from .social import ConversationOrchestrator, SocialIntent

load_dotenv()
logger = logging.getLogger("cofate.worker")


def checkpoint_delay(state, now, scale):
    delay = min(3, 10 / scale)
    job = state.get("reason_job")
    if job and job.get("result"):
        wake_at = job["publish_at"]
    elif not job and (conversation := state.get("conversation") or {}).get("status") == "active":
        wake_at = max(state.get("social_due", 0), conversation.get("prefetch_at", conversation["next_at"]))
        if wake_at <= now:
            wake_at = conversation["next_at"]
    else:
        return delay
    return min(delay, max(0.15, (wake_at - now) / scale)) if wake_at > now else delay


def tick(engine):
    with engine.begin() as db:
        row = (
            db.execute(
                text(f"""SELECT r.world_id,r.state,w.time_scale,w.owner_id,
            {SIM_TIME} AS sim_now, now()>=ai_due AS decide_now,
            (SELECT extract(epoch FROM max(sim_at)) FROM simulation_frames f WHERE f.world_id=r.world_id) AS recorded_at
            FROM world_runtime r JOIN worlds w ON w.id=r.world_id
            WHERE w.status='RUNNING' AND due_at<=now() AND (lease_until IS NULL OR lease_until<now())
            ORDER BY due_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED""")
            )
            .mappings()
            .first()
        )
        if not row:
            return False
        wid, state, now = row["world_id"], row["state"], float(row["sim_now"])
        last = max(state.get("checkpoint_time", now), float(row["recorded_at"] or 0))
        # Catch up ordinary activities in simulation seconds; bound the cost of a long outage.
        step = max(10, (now - last) / 180)

        events = []
        while last + step < now:
            last += step
            subevents = checkpoint(
                state, last, row["time_scale"], simstamp(last)
            ) + advance_variables(state, last)
            if subevents:
                db.execute(
                    text("SELECT set_config('cofate.frame_time',:t,true)"),
                    {"t": simstamp(last).isoformat()},
                )
                for event in subevents:
                    log(db, wid, event)
                state["checkpoint_time"] = last
                save(db, wid, state)
        db.execute(text("SELECT set_config('cofate.frame_time','',true)"))
        events.extend(checkpoint(state, now, row["time_scale"], simstamp(now)))
        events.extend(advance_variables(state, now))
        state["checkpoint_time"] = now
        job = state.get("reason_job")
        if job and job.get("result") and job["publish_at"] <= now:
            result = job["result"]
            complete_turn(db, wid, state, job, SocialIntent.model_validate(result["intent"]), now, result["provider"])
        if (
            row["decide_now"]
            and now >= state.get("social_due", 0)
            and not state.get("reason_job")
            and (
                configured(db, row["owner_id"], wid, "dialogue")
                or assigned(db, row["owner_id"], wid, "decision")
            )
        ):
            actor = social_actor(state, now, row["time_scale"], anticipate=True)
            if actor:
                c = state["conversation"]
                task = "dialogue"
                if not c["turn_history"] and assigned(
                    db, row["owner_id"], wid, "decision"
                ):
                    task = "decision"
                elif (
                    c["turn_history"]
                    and c["turn_history"][-1].get("act")
                    in ("disagree", "decline", "complain")
                    and assigned(db, row["owner_id"], wid, "reasoning")
                ):
                    task = "reasoning"
                state["reason_job"] = {
                    "task": task,
                    "actor": actor["id"],
                    "conversation": state["conversation"]["id"],
                    "planned": actor["activity"]["started"],
                    "sim_requested": now,
                    "publish_at": max(now, c["next_at"]),
                    "retry_at": 0,
                    "lease": None,
                }
        advance(db, wid)
        state["tick"] += 1
        for event in events:
            log(db, wid, event)
        save(db, wid, state)
        db.execute(
            text("""UPDATE world_runtime SET due_at=now()+make_interval(secs=>:delay),
            last_tick=now() WHERE world_id=:w"""),
            {"w": wid, "delay": checkpoint_delay(state, now, row["time_scale"])},
        )
    return True


def claim_reasoning(engine):
    with engine.begin() as db:
        row = (
            db.execute(
                text("""SELECT r.world_id,r.state,extract(epoch FROM now()) AS wall_now
            FROM world_runtime r JOIN worlds w ON w.id=r.world_id
            LEFT JOIN model_account_settings m ON m.owner_id=w.owner_id
            WHERE w.status='RUNNING' AND state ? 'reason_job' AND
            coalesce(m.enabled,true) AND
            NOT (state->'reason_job' ? 'result') AND
            (state->'reason_job'->>'retry_at')::numeric <= extract(epoch FROM now())
            ORDER BY ai_due LIMIT 1 FOR UPDATE OF r SKIP LOCKED""")
            )
            .mappings()
            .first()
        )
        if not row:
            return None
        state = row["state"]
        job = state["reason_job"]
        job.update(lease=str(uuid4()), retry_at=float(row["wall_now"]) + 90)
        save(db, row["world_id"], state)
        return row["world_id"], state


def complete_turn(db, wid, state, job, intent, now, provider, *, allow_prepare=False):
    conversation = state.get("conversation") or {}
    actor = next((a for a in state["agents"] if a["id"] == job["actor"]), None)
    if (
        not actor
        or (
            job.get("planned") is not None
            and actor.get("activity", {}).get("started") != job["planned"]
        )
        or now - job.get("sim_requested", now) > 900
        or conversation.get("id") != job["conversation"]
        or conversation.get("status") != "active"
    ):
        state.pop("reason_job")
        return False
    if allow_prepare and intent is not None and now < job.get("publish_at", now):
        job["result"] = {"intent": intent.model_dump(mode="json"), "provider": provider}
        return True
    state.pop("reason_job")
    stamp = simstamp(now)
    if intent is not None:
        try:
            event = apply_turn(state, actor, intent, now, stamp, provider)
        except ValueError:
            intent = None
        else:
            log(db, wid, event)
    if intent is None:
        state["ai_error"] = "模型请求失败或行为无效；日常生活继续运行"
        ConversationOrchestrator.close(state, now, "模型暂不可用")
        if not state.get("last_error_logged"):
            record(db, wid, state["ai_error"], "系统", stamp)
        state["social_due"] = now + 7
    else:
        state["ai_error"] = ""
        state["social_due"] = (
            conversation["prefetch_at"]
            if conversation.get("status") == "active"
            else now + event.get("speech_duration", 1) + 0.55
        )
    state["last_error_logged"] = intent is None
    db.execute(
        text("""UPDATE world_runtime SET ai_due=now()+make_interval(secs=>:delay)
        WHERE world_id=:w"""),
        {"w": wid, "delay": 60 if intent is None else 0},
    )
    return True


def finish_reasoning(engine, wid, lease, intent, provider="模型"):
    # Draining a completed reply still checks the latest world state and lease.
    with engine.begin() as db:
        row = db.execute(
            text(f"""SELECT r.state, w.time_scale, {SIM_TIME} AS sim_now FROM world_runtime r
            JOIN worlds w ON w.id=r.world_id WHERE r.world_id=:w AND w.status='RUNNING'
            FOR UPDATE OF r"""), {"w": wid},
        ).mappings().first()
        if not row:
            return False
        state = row["state"]
        job = state.get("reason_job")
        if not job or job["lease"] != lease or job.get("result"):
            return False
        now = float(row["sim_now"])
        applied = complete_turn(db, wid, state, job, intent, now, provider, allow_prepare=True)
        save(db, wid, state)
        db.execute(
            text("""UPDATE world_runtime SET due_at=least(due_at,now()+make_interval(secs=>:delay))
            WHERE world_id=:w"""), {"w": wid, "delay": checkpoint_delay(state, now, row["time_scale"])},
        )
        return applied


def run_reasoning(engine):
    claimed = claim_reasoning(engine)
    if not claimed:
        return False
    wid, state = claimed
    job = state["reason_job"]
    actor = next(a for a in state["agents"] if a["id"] == job["actor"])
    try:
        with scope(world=wid, actor=actor["id"], task=job.get("task", "dialogue")):
            intent = reason(actor, state)
    except Exception as exc:
        logger.warning("Decision rejected for world %s (%s)", wid, type(exc).__name__)
        intent = None
    finish_reasoning(engine, wid, job["lease"], intent, last_provider.get())
    return True


def consolidate_pending(engine):
    # Queue entries are part of the observed checkpoint. Avoid racing a model lease.
    with engine.begin() as db:
        row = (
            db.execute(
                text("""SELECT r.world_id,r.state,w.owner_id FROM world_runtime r JOIN worlds w ON w.id=r.world_id
            WHERE (lease_id IS NULL OR lease_until<now()) AND
            jsonb_path_exists(state,'$.agents[*].consolidate[0]')
            ORDER BY due_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED""")
            )
            .mappings()
            .first()
        )
        if not row:
            return False
        state = row["state"]
        for a in state["agents"]:
            MemoryEngine.consolidate(a)
            count = sum(f["count"] for f in a.get("semantic", {}).values())
            if not state.get("memory_job") and count - a.get("summary_at", 0) >= 24:
                cfg = assigned(db, row["owner_id"], row["world_id"], "memory")
                if cfg:
                    state["memory_job"] = {
                        "actor": a["id"],
                        "config": str(cfg),
                        "observed": [e["text"] for e in a["memory"][-12:]],
                    }
                a["summary_at"] = count
        save(db, row["world_id"], row["state"])
        return True


def background_loop(engine, stop, task, interval):
    while not stop.is_set():
        try:
            if not task(engine):
                stop.wait(interval)
        except Exception:
            logger.exception("%s failed", task.__name__)
            stop.wait(3)


def main():
    engine = create_engine(os.environ["WORKER_DATABASE_URL"], pool_pre_ping=True)
    logging.basicConfig(level=logging.INFO)
    stop = Event()
    for task, interval in (
        (consolidate_pending, 1.5),
        (summarize_pending, 2),
        (run_reasoning, 0.5),
        (run_reasoning, 0.65),
    ):
        Thread(
            target=background_loop,
            args=(engine, stop, task, interval),
            daemon=True,
            name=task.__name__,
        ).start()
    while True:
        try:
            if not tick(engine):
                time.sleep(0.15)
        except Exception:
            logger.exception("Simulation checkpoint failed")
            time.sleep(3)


if __name__ == "__main__":
    main()
