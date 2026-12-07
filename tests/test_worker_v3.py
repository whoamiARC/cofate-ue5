"""Exercise concurrent checkpoint/decision merges against a real PostgreSQL runtime."""

import os
from datetime import datetime
from uuid import uuid4

from sqlalchemy import create_engine, text
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant
from test_v3_cycle import NOW, world

from backend.simulation import save
from backend.social import ConversationOrchestrator, SocialIntent
from backend.worker import claim_reasoning, finish_reasoning, tick


def test_delayed_decision_preserves_newer_activity_and_cannot_replay(tenant):
    identity = tenant()
    path = (
        "/api/worlds/"
        + client.post(
            "/api/worlds", headers=identity, json={"name": "并发检查点"}
        ).json()["id"]
    )
    wid = path.rsplit("/", 1)[1]
    db = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    try:
        s = world()
        actor = ConversationOrchestrator.select(s, NOW + 20)
        conv = s["conversation"]
        lease = str(uuid4())
        s["reason_job"] = dict(
            actor=actor["id"], conversation=conv["id"], lease=lease, retry_at=9e9
        )
        # Reproduce the independently saved state that arrived during network I/O.
        s["tick"] = 123
        s["agents"][-1]["needs"]["comfort"] = 71
        with db.begin() as connection:
            connection.execute(
                text("UPDATE worlds SET status='RUNNING' WHERE id=:w"), {"w": wid}
            )
            connection.execute(
                text(
                    "UPDATE world_runtime SET due_at=now()+interval '1 hour' WHERE world_id=:w"
                ),
                {"w": wid},
            )
            save(connection, wid, s)
        peer = next(p for p in conv["participants"] if p != actor["id"])
        intent = SocialIntent(act="ask", target=peer, speech="你在看哪本书？")
        assert not finish_reasoning(db, wid, str(uuid4()), intent)
        assert finish_reasoning(db, wid, lease, intent)
        assert not finish_reasoning(db, wid, lease, intent)
        runtime = client.get(path + "/runtime", headers=identity).json()
        assert runtime["state"]["tick"] == 123
        assert runtime["state"]["agents"][-1]["needs"]["comfort"] == 71
        assert (
            len([e for e in runtime["events"] if e.get("speech") == intent.speech]) == 1
        )
        with db.begin() as connection:
            save(connection, wid, s)
        assert client.post(path + "/pause", headers=identity).status_code == 200
        assert not finish_reasoning(db, wid, lease, intent)
        with db.connect() as connection:
            state = connection.scalar(
                text("SELECT state FROM world_runtime WHERE world_id=:w"), {"w": wid}
            )
            assert "reason_job" not in state
    finally:
        db.dispose()


def test_prepared_reply_waits_for_the_current_line_at_one_x(tenant):
    identity = tenant()
    made = client.post("/api/worlds", headers=identity, json={"name": "对话时序", "start_running": True})
    assert made.status_code == 201
    wid = made.json()["id"]
    path = f"/api/worlds/{wid}/runtime"
    runtime = client.get(path, headers=identity).json()
    now = datetime.fromisoformat(runtime["clock"]["sim_time"]).timestamp()
    s = world()
    s["checkpoint_time"] = now
    a = ConversationOrchestrator.select(s, now)
    conversation = s["conversation"]
    peer = next(p for p in conversation["participants"] if p != a["id"])
    lease = str(uuid4())
    s["reason_job"] = dict(
        actor=a["id"], conversation=conversation["id"], lease=lease,
        publish_at=now + 20, retry_at=0,
    )
    intent = SocialIntent(act="reply", target=peer, speech="行，我拿给你。")
    db = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    try:
        with db.begin() as connection:
            save(connection, wid, s)
        assert finish_reasoning(db, wid, lease, intent, "本地测试")
        assert not finish_reasoning(db, wid, lease, intent, "本地测试")
        assert claim_reasoning(db) is None
        before = client.get(path, headers=identity).json()
        assert not before["waiting_for_model"]
        assert not any(event.get("speech") == intent.speech for event in before["events"])
        assert before["state"].get("active_dialogue") is None
        with db.begin() as connection:
            prepared = connection.scalar(text("SELECT state FROM world_runtime WHERE world_id=:w"), {"w": wid})
            prepared["reason_job"]["publish_at"] = now - 1
            save(connection, wid, prepared)
            connection.execute(text("UPDATE world_runtime SET due_at=now() WHERE world_id=:w"), {"w": wid})
        assert tick(db)
        after = client.get(path, headers=identity).json()
        lines = [event for event in after["events"] if event.get("speech") == intent.speech]
        assert len(lines) == 1 and lines[0]["source"] == "本地测试"
        assert lines[0]["speech_duration"] < 2
        assert after["state"]["active_dialogue"] == {"speaker": a["id"], "listener": peer}
    finally:
        db.dispose()
