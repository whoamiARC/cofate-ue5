"""Extra model tasks use their own assignment and the same usage and credential boundary."""

import json
from uuid import uuid4

from pydantic import Field
from sqlalchemy import text

from .gateway import ModelGateway, account_version, scope
from .life import Strict
from .simulation import save


def assigned(db, owner, world, task):
    if account_version(db, owner) is None:
        return None
    return db.scalar(
        text("""SELECT config_id FROM model_routes WHERE owner_id=:u AND task=:t
       AND (world_id=:w OR world_id IS NULL) ORDER BY world_id NULLS LAST LIMIT 1"""),
        {"u": owner, "w": world, "t": task},
    )


class Summary(Strict):
    summary: str = Field(min_length=1, max_length=460)


class Enrichment(Strict):
    id: str
    background: str = Field(min_length=1, max_length=400)
    personality: str = Field(min_length=1, max_length=300)
    goal: str = Field(min_length=1, max_length=300)


class People(Strict):
    actors: list[Enrichment] = Field(min_length=1, max_length=30)


def structured(schema, prompt, body):
    messages = [
        {
            "role": "system",
            "content": prompt
            + " 用中文返回符合此结构的 JSON。"
            + json.dumps(schema.model_json_schema(), ensure_ascii=False),
        },
        {"role": "user", "content": json.dumps(body, ensure_ascii=False)},
    ]
    return schema.model_validate_json(
        ModelGateway.complete(
            {"messages": messages, "response_format": {"type": "json_object"}}
        )
    )


def enrich(db, owner, spec):
    config = assigned(db, owner, None, "character")
    if not config:
        return
    with scope(owner, task="character", config=config):
        people = structured(
            People,
            "基于设定细化各角色的背景、人格、目标，保持全部角色 ID。",
            {
                "world": spec.description,
                "actors": [a.model_dump() for a in spec.actors],
            },
        )
    by_id = {r.id: r for r in people.actors}
    if set(by_id) != {a.id for a in spec.actors}:
        raise ValueError("生成人物和场景角色不一致")
    for actor in spec.actors:
        data = by_id[actor.id]
        actor.background = data.background
        actor.personality = data.personality
        actor.goal = data.goal


def summarize_pending(engine):
    with engine.begin() as db:
        row = (
            db.execute(
                text("""SELECT r.world_id,r.state,w.owner_id FROM world_runtime r JOIN worlds w ON w.id=r.world_id
            LEFT JOIN model_account_settings m ON m.owner_id=w.owner_id
            WHERE w.status='RUNNING' AND state ? 'memory_job' AND
            coalesce(m.enabled,true) AND
            coalesce((state->'memory_job'->>'due')::float,0)<extract(epoch FROM now())
            ORDER BY due_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED""")
            )
            .mappings()
            .first()
        )
        if not row:
            return False
        job = row["state"]["memory_job"]
        job["lease"] = str(uuid4())
        job["due"] = float(db.scalar(text("SELECT extract(epoch FROM now())"))) + 150
        wid = row["world_id"]
        save(db, wid, row["state"])
    summary = None
    try:
        with scope(row["owner_id"], wid, job["actor"], "memory", job["config"]):
            summary = structured(
                Summary,
                "仅根据本人亲历的这些事件归纳记忆，保留不确定性。",
                job["observed"],
            ).summary
    except ValueError:
        pass
    with engine.begin() as db:
        state = db.scalar(
            text("SELECT state FROM world_runtime WHERE world_id=:w FOR UPDATE"),
            {"w": wid},
        )
        if state and state.get("memory_job", {}).get("lease") == job["lease"]:
            state.pop("memory_job")
            a = next((a for a in state["agents"] if a["id"] == job["actor"]), None)
            if a and summary:
                a["memory_summary"] = summary
            save(db, wid, state)
    return True
