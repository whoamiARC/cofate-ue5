"""Independent Worker, real provider, and replay of the actual returned utterance."""

import os
import time

import pytest
from sqlalchemy import create_engine, text
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


@pytest.mark.skipif(
    os.getenv("COFATE_LIVE_AI_TEST") != "1", reason="需要后台 Worker 和真实模型"
)
def test_provider_dialogue_is_recorded_and_seek_does_not_call_model(tenant):
    h = tenant()
    world = client.post(
        "/api/worlds",
        headers=h,
        json={"name": "模型对话录像验收", "time_scale": 5, "start_running": True},
    ).json()
    wid = world["id"]
    base = "/api/worlds/" + wid
    get = lambda: client.get(base + "/runtime", headers=h).json()
    first = get()["state"]["agents"][0]
    ask = client.post(
        base + "/messages",
        headers=h,
        json={
            "agent_id": first["id"],
            "text": "今天我想听听大家对宿舍读书活动的看法。请和室友聊一聊。",
        },
    )
    assert ask.status_code == 200
    admin = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    try:
        start = time.monotonic()
        utterances = []
        while time.monotonic() - start < 120:
            with admin.connect() as db:
                utterances = db.scalars(
                    text(
                        "SELECT payload FROM world_events WHERE world_id=:w AND payload->>'source'='DeepSeek' AND length(payload->>'speech')>0 ORDER BY sequence_number"
                    ),
                    {"w": wid},
                ).all()
            if len({e["actor"] for e in utterances}) >= 2:
                break
            time.sleep(1)
        assert len({e["actor"] for e in utterances}) >= 2, (
            "没有观察到两名不同人物真实发言"
        )
        assert client.post(base + "/pause", headers=h).status_code == 200
        usage = lambda: len(
            [
                u
                for u in client.get("/api/models/usage", headers=h).json()["recent"]
                if u["world_id"] == wid
            ]
        )
        turns = client.get(base + "/recording", headers=h).json()["events"]
        e = next(x for x in turns if x["id"] == utterances[0]["id"])
        before = usage()
        for _ in range(2):
            frame = client.get(
                base + "/recording/frame",
                headers=h,
                params={"at": e["at"], "frame_seq": e["frame_seq"]},
            )
            assert frame.status_code == 200 and any(
                a["speech"] == e["speech"] for a in frame.json()["state"]["agents"]
            )
        assert before >= 2 and usage() == before
        print(
            "live_dialogue actors="
            + str(len({e["actor"] for e in utterances}))
            + " utterances="
            + str(len(utterances))
            + " provider_calls="
            + str(before)
        )
    finally:
        admin.dispose()
