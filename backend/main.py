import json
import os
from contextlib import asynccontextmanager
from typing import Literal
from uuid import UUID

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, HttpUrl
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from .auth import auth_endpoint, identity
from .catalog import asset, build_state, scene_people
from .life import Outfit, Resident, snapshot
from .local_unreal import local_unreal
from .world_api import routes

load_dotenv()
engine = create_engine(os.environ["DATABASE_URL"], pool_pre_ping=True)


@asynccontextmanager
async def lifespan(app):
    with engine.connect() as db:
        protected = db.scalar(
            text("""
            SELECT bool_and(row_security_active(oid)) AND count(*)=3
            FROM pg_class WHERE relnamespace='public'::regnamespace
            AND relname IN ('users','worlds','world_members')
        """)
        )
        if not protected:
            raise RuntimeError(
                "API connection requires migrations and active tenant RLS"
            )
    native_local = os.getenv("COFATE_UNREAL_LOCAL_PLAYER") == "1" and os.getenv("COFATE_UNREAL_LOCAL_CATALOG")
    if native_local:
        local_unreal.start()
    try:
        yield
    finally:
        if native_local:
            local_unreal.close()


app = FastAPI(title="COFATE", lifespan=lifespan)

from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


@app.exception_handler(RequestValidationError)
async def safe_validation(request, exc):
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {"loc": e["loc"], "type": e["type"], "msg": e["msg"]}
                for e in exc.errors()
            ]
        },
    )


Scene = Literal[
    "University Dormitory",
    "Corporate Office",
    "Coffee Shop",
    "Classroom",
    "Apartment",
    "City Street",
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Profile(Input):
    display_name: str = Field(min_length=1, max_length=80)
    avatar_url: HttpUrl | None = None


class TemplateEdits(BaseModel):
    outfit: Outfit | None = None
    name: str | None = Field(default=None, min_length=1, max_length=100)
    identity: str | None = Field(default=None, max_length=500)
    role: str | None = Field(default=None, max_length=250)
    personality: str | None = Field(default=None, max_length=1000)
    goal: str | None = Field(default=None, max_length=1000)
    background: str | None = Field(default=None, max_length=2000)
    initial_memory: list[str] | None = Field(default=None, max_length=16)
    relationships: list[str] | None = Field(default=None, max_length=40)
    voice: str | None = Field(default=None, max_length=400)


class NewWorld(Input):
    start_running: bool = False
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=2000)

    asset_id: str | None = None
    character_template: str | None = None
    template_edits: TemplateEdits = Field(default_factory=TemplateEdits)
    scene_id: Scene = "University Dormitory"
    residents: list[Resident] | None = Field(default=None, max_length=16)
    rule: str = Field(default="", max_length=400)
    time_scale: int = Field(default=1, ge=1, le=60)


class WorldEdit(Input):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)


def transaction(claims=Depends(identity)):
    subject, email = claims
    with Session(engine) as db, db.begin():
        db.execute(
            text("SELECT set_config('cofate.subject',:s,true)"), {"s": str(subject)}
        )
        db.execute(
            text("""
            INSERT INTO users(auth_subject,email,display_name) VALUES(:sub,:email,:name)
            ON CONFLICT(auth_subject) DO UPDATE SET email=excluded.email, updated_at=now()
              WHERE users.status='ACTIVE' AND users.email IS DISTINCT FROM excluded.email
        """),
            {"sub": subject, "email": email, "name": email.split("@")[0][:80]},
        )
        user = (
            db.execute(
                text("SELECT * FROM users WHERE auth_subject=:s AND status='ACTIVE'"),
                {"s": subject},
            )
            .mappings()
            .first()
        )
        if not user:
            raise HTTPException(401, "账号已注销")
    with Session(engine) as db, db.begin():
        db.execute(
            text("SELECT set_config('cofate.subject',:s,true)"), {"s": str(subject)}
        )
        db.execute(
            text("SELECT set_config('cofate.uid',:u,true)"), {"u": str(user["id"])}
        )
        yield db, user


@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1 FROM users LIMIT 0"))
    return {"status": "ok"}


@app.get("/api/me")
def me(ctx=Depends(transaction)):
    return dict(ctx[1])


@app.patch("/api/me")
def profile(data: Profile, ctx=Depends(transaction)):
    db, user = ctx
    return (
        db.execute(
            text(
                "UPDATE users SET display_name=:name,avatar_url=:url,updated_at=now() WHERE id=:u RETURNING *"
            ),
            {
                "name": data.display_name,
                "url": str(data.avatar_url) if data.avatar_url else None,
                "u": user["id"],
            },
        )
        .mappings()
        .one()
    )


@app.delete("/api/me", status_code=204)
def close_account(ctx=Depends(transaction)):
    db, user = ctx
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not key:
        raise HTTPException(503, "缺少认证管理配置")
    # Worker and world controls lock the runtime before touching its parent world.
    db.execute(
        text(
            "SELECT r.world_id FROM world_runtime r JOIN worlds w ON w.id=r.world_id WHERE w.owner_id=:u ORDER BY r.world_id FOR UPDATE OF r"
        ),
        {"u": user["id"]},
    ).all()
    db.execute(text("DELETE FROM worlds WHERE owner_id=:u"), {"u": user["id"]})
    for table in ("scenario_projects", "library_items", "model_configs", "model_usage"):
        db.execute(text(f"DELETE FROM {table} WHERE owner_id=:u"), {"u": user["id"]})
    try:
        result = httpx.delete(
            f"{auth_endpoint()}/admin/users/{user['auth_subject']}",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
            timeout=8,
        )
    except httpx.HTTPError:
        raise HTTPException(503, "认证服务暂时不可用")
    if result.status_code not in (200, 204, 404):
        raise HTTPException(502, "认证服务未确认账号注销")
    db.execute(text("DELETE FROM world_members WHERE user_id=:u"), {"u": user["id"]})
    db.execute(
        text(
            "UPDATE users SET email='',display_name='',avatar_url=NULL,status='DELETED',updated_at=now() WHERE id=:u"
        ),
        {"u": user["id"]},
    )
    return Response(status_code=204)


ACCESS = """SELECT w.*, CASE WHEN w.owner_id=:u THEN 'OWNER' ELSE m.role END AS role
 FROM worlds w LEFT JOIN world_members m ON m.world_id=w.id AND m.user_id=:u
 WHERE (w.owner_id=:u OR m.id IS NOT NULL)"""


def accessible(ctx, world_id):
    db, user = ctx
    row = (
        db.execute(text(ACCESS + " AND w.id=:id"), {"u": user["id"], "id": world_id})
        .mappings()
        .first()
    )
    if not row:
        raise HTTPException(404, "未找到世界")
    return row


@app.get("/api/worlds")
def worlds(ctx=Depends(transaction)):
    return (
        ctx[0]
        .execute(text(ACCESS + " ORDER BY w.created_at DESC"), {"u": ctx[1]["id"]})
        .mappings()
        .all()
    )


@app.post("/api/worlds", status_code=201)
def create(data: NewWorld, ctx=Depends(transaction)):
    db, user = ctx
    mapped = {
        "Corporate Office": "open-office",
        "Coffee Shop": "student-cafe",
        "Classroom": "lecture-room",
        "Apartment": "family-living-room",
        "City Street": "market-street",
    }
    asset_id = data.asset_id or mapped.get(data.scene_id)
    scene = asset("scene", asset_id or "university-dormitory")
    if not scene:
        raise HTTPException(422, "没有对应场景资产")
    capacity = scene["capacity"] if scene.get("defaultResidents") else min(4, scene["capacity"])
    if data.residents and len(data.residents) > capacity:
        raise HTTPException(422, "人物数超过该空间容量")
    world_id = db.scalar(
        text(
            "INSERT INTO worlds(owner_id,name,description,scene_id) VALUES(:u,:name,:description,:scene_id) RETURNING id"
        ),
        {"u": user["id"], **data.model_dump(), "scene_id": asset_id or data.scene_id},
    )
    if scene:
        profiles = (
            None if data.residents is None else [r.model_dump() for r in data.residents]
        )
        if asset_id or data.character_template:
            people = profiles if profiles is not None else scene_people(scene)
            if data.character_template:
                entry = asset("character", data.character_template)
                if not entry:
                    raise HTTPException(422, "没有对应人物资产")
                edits = data.template_edits.model_dump(exclude_none=True)
                people = [{**entry, **edits}]
            initial = build_state(scene, people, data.rule)
        else:
            initial = snapshot(profiles, data.rule)
        db.execute(
            text(
                "INSERT INTO world_runtime(world_id,state) VALUES(:w,CAST(:s AS jsonb))"
            ),
            {"w": world_id, "s": json.dumps(initial)},
        )
        from uuid import uuid4

        from .clock import instant
        from .life import remember
        from .simulation import record, save

        at = instant(db, world_id)
        if data.character_template:
            for a in initial["agents"]:
                for line in a.get("initial_memory", [])[:16]:
                    remember(
                        a,
                        {
                            "id": str(uuid4()),
                            "at": at.isoformat(),
                            "sim_time": at.timestamp(),
                            "actor": a["id"],
                            "source": "初始设定",
                            "text": str(line)[:500],
                            "speech": "",
                        },
                    )
            save(db, world_id, initial)
        record(
            db,
            world_id,
            "创建世界 · " + str(len(initial["agents"])) + " 位人物",
            "系统",
            at,
        )
        if data.start_running:
            db.execute(
                text("UPDATE worlds SET status='RUNNING' WHERE id=:w"), {"w": world_id}
            )
            record(db, world_id, "世界开始自主生活", "系统", instant(db, world_id))
    db.execute(
        text("UPDATE worlds SET time_scale=:scale WHERE id=:w"),
        {"w": world_id, "scale": data.time_scale},
    )
    db.execute(
        text(
            "UPDATE world_runtime SET state=state,revision=revision+1 WHERE world_id=:w"
        ),
        {"w": world_id},
    )
    return accessible(ctx, world_id)


@app.get("/api/worlds/{world_id}")
def get_world(world_id: UUID, ctx=Depends(transaction)):
    return accessible(ctx, world_id)


@app.patch("/api/worlds/{world_id}")
def edit_world(world_id: UUID, data: WorldEdit, ctx=Depends(transaction)):
    if accessible(ctx, world_id)["role"] not in ("OWNER", "EDITOR"):
        raise HTTPException(403, "需要编辑权限")
    ctx[0].execute(
        text(
            "UPDATE worlds SET name=coalesce(:name,name), description=coalesce(:description,description), updated_at=now() WHERE id=:id"
        ),
        {"id": world_id, **data.model_dump()},
    )
    return accessible(ctx, world_id)


@app.delete("/api/worlds/{world_id}", status_code=204)
def delete_world(world_id: UUID, ctx=Depends(transaction)):
    if accessible(ctx, world_id)["role"] != "OWNER":
        raise HTTPException(403, "需要所有者权限")
    ctx[0].execute(
        text("SELECT world_id FROM world_runtime WHERE world_id=:id FOR UPDATE"),
        {"id": world_id},
    ).all()
    ctx[0].execute(
        text("DELETE FROM worlds WHERE id=:id AND owner_id=:u"),
        {"id": world_id, "u": ctx[1]["id"]},
    )
    return Response(status_code=204)


app.include_router(routes(transaction, accessible))
from .replay import routes as replay_routes

app.include_router(replay_routes(transaction, accessible))
from .model_api import routes as model_routes

app.include_router(model_routes(transaction, accessible))
from .scenarios import routes as project_routes

app.include_router(project_routes(transaction, accessible))
from .library import routes as library_routes

app.include_router(library_routes(transaction))
from .unreal_bridge import routes as unreal_routes

app.include_router(unreal_routes(transaction, accessible, engine))
