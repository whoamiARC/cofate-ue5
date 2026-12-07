"""Opt-in 30 wall-minute acceptance run using the real background worker and provider."""

import json
import os
import time
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


@pytest.mark.skipif(
    os.getenv("COFATE_V3_SOAK") != "1", reason="显式启用 30 分钟 DeepSeek 实测"
)
def test_thirty_minutes_unattended(tenant):
    who = tenant(exp=int(time.time()) + 3600)
    base = (
        "/api/worlds/"
        + client.post(
            "/api/worlds",
            headers=who,
            json={"name": "V3 四人宿舍验收", "time_scale": 12},
        ).json()["id"]
    )
    wid = base.split("/")[-1]
    db = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    # Set only this disposable world's initial afternoon clock. No writes during observation.
    with db.begin() as con:
        con.execute(
            text(
                "UPDATE worlds SET simulated_at=date_trunc('day',now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai'+interval '15 hours' WHERE id=:w"
            ),
            {"w": wid},
        )
    assert client.post(base + "/start", headers=who).status_code == 200
    start = time.monotonic()
    datafile = Path(".local/v3-observation.json")
    datafile.parent.mkdir(exist_ok=True)
    try:
        while True:
            elapsed = time.monotonic() - start
            with db.connect() as con:
                row = (
                    con.execute(
                        text(
                            "SELECT state,revision,last_tick FROM world_runtime WHERE world_id=:w"
                        ),
                        {"w": wid},
                    )
                    .mappings()
                    .one()
                )
                events = con.scalars(
                    text(
                        "SELECT payload FROM world_events WHERE world_id=:w ORDER BY occurred_at,id"
                    ),
                    {"w": wid},
                ).all()
            agents = row["state"]["agents"]
            lines = [
                e for e in events if e.get("source") == "DeepSeek" and e.get("speech")
            ]
            report = {
                "elapsed": round(elapsed, 2),
                "world": wid,
                "tick": row["state"]["tick"],
                "last_tick": str(row["last_tick"]),
                "actions": sorted(
                    {e["action"] for e in events if e.get("source") == "生活引擎"}
                ),
                "objects": sorted({e["object"] for e in events if e.get("object")}),
                "total_events": len(events),
                "agents": {
                    a["name"]: {
                        "activities": sorted(
                            {
                                e["action"]
                                for e in events
                                if e.get("source") == "生活引擎"
                                and e["actor"] == a["id"]
                            }
                        ),
                        "episodes": len(a.get("episodes", [])),
                        "relationships": len(a["relations"]),
                        "position": a["position"],
                        "mood": a["emotion"],
                    }
                    for a in agents
                },
                "dialogue": lines,
                "errors": [e["text"] for e in events if "模型请求失败" in e["text"]],
                "sessions": row["state"].get("past_conversations", []),
            }
            datafile.write_text(json.dumps(report, ensure_ascii=False), encoding="utf8")
            if elapsed >= 1800:
                break
            time.sleep(min(10, 1800 - elapsed))
        reopened = client.get(base + "/runtime", headers=who).json()
        assert reopened["state"]["tick"] >= report["tick"] and report["tick"] > 100
        assert all(len(a["activities"]) >= 2 for a in report["agents"].values())
        assert len(lines) >= 30 and len({e["speech"] for e in lines[:30]}) == 30
        assert len({e["actor"] for e in lines}) >= 2
    finally:
        client.post(base + "/pause", headers=who)
        db.dispose()
