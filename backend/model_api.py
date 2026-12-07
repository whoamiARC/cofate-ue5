import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import Field, SecretStr
from sqlalchemy import text

from .gateway import TASKS, APIKeyVault, ModelCallsPaused, ModelGateway, endpoint, scope
from .life import Strict


class ModelSettings(Strict):
    provider: str = Field(min_length=1, max_length=80)
    base_url: str = Field(min_length=8, max_length=400)
    model: str = Field(min_length=1, max_length=100)
    api_key: SecretStr = Field(min_length=1, max_length=2048)
    temperature: float = Field(default=0.7, ge=0, le=2)
    max_tokens: int = Field(default=4096, ge=16, le=64000)
    timeout: int = Field(default=45, ge=2, le=120)
    input_price: float | None = Field(default=None, ge=0)
    output_price: float | None = Field(default=None, ge=0)


class Rotation(Strict):
    api_key: SecretStr = Field(min_length=1, max_length=2048)


class AccountModelSettings(ModelSettings):
    api_key: SecretStr | None = Field(default=None, min_length=1, max_length=2048)


class Calls(Strict):
    enabled: bool


class Assignment(Strict):
    task: str
    world_id: UUID | None = None
    config_id: UUID | None = None


def lock_account(db, owner):
    db.execute(
        text("INSERT INTO model_account_settings(owner_id) VALUES(:u) ON CONFLICT DO NOTHING"),
        {"u": owner},
    )
    return db.execute(
        text("SELECT enabled,config_id FROM model_account_settings WHERE owner_id=:u FOR UPDATE"),
        {"u": owner},
    ).one()


def save_config(db, owner, data, cid=None):
    try:
        key = data.api_key.get_secret_value().strip() if data.api_key else None
        if not key and not cid:
            raise ValueError()
        endpoint(data.base_url)
        sealed = APIKeyVault.seal(key) if key else None
    except (OSError, ValueError) as exc:
        raise HTTPException(422, "请检查模型地址和 API Key") from exc
    if cid and key is None:
        saved_url = db.scalar(
            text("SELECT base_url FROM model_configs WHERE id=:c AND owner_id=:u"),
            {"c": cid, "u": owner},
        )
        if not saved_url or saved_url.rstrip("/") != data.base_url.rstrip("/"):
            raise HTTPException(422, "更改 API Base URL 时请重新填写该服务的 API Key")
    fields = {
        "u": owner,
        "id": cid,
        "provider": data.provider,
        "model": data.model,
        "base_url": data.base_url,
        "sealed": sealed,
        "options": json.dumps(data.model_dump(exclude={"api_key", "provider", "model", "base_url"})),
    }
    query = (
        """UPDATE model_configs SET provider=:provider,base_url=:base_url,model=:model,
        sealed=coalesce(:sealed,sealed),options=CAST(:options AS jsonb) WHERE id=:id AND owner_id=:u RETURNING id"""
        if cid else
        """INSERT INTO model_configs(owner_id,provider,base_url,model,sealed,options)
        VALUES(:u,:provider,:base_url,:model,:sealed,CAST(:options AS jsonb)) RETURNING id"""
    )
    return db.scalar(text(query), fields)


def routes(transaction, accessible):
    router = APIRouter(prefix="/api/models")

    @router.get("")
    def listing(ctx=Depends(transaction)):
        db, u = ctx
        settings = db.execute(
            text("SELECT enabled,config_id FROM model_account_settings WHERE owner_id=:u"), {"u": u["id"]}
        ).first()
        return {
            "calls_enabled": settings.enabled if settings else True,
            "account_config_id": settings.config_id if settings else None,
            "configs": db.execute(
                text(
                    "SELECT id,provider,base_url,model,options FROM model_configs ORDER BY provider,model"
                )
            )
            .mappings()
            .all(),
            "routes": db.execute(
                text("SELECT task,world_id,config_id FROM model_routes")
            )
            .mappings()
            .all(),
            "tasks": TASKS,
        }

    @router.post("", status_code=201)
    def add(data: ModelSettings, ctx=Depends(transaction)):
        return {"id": save_config(ctx[0], ctx[1]["id"], data)}

    @router.put("/calls")
    def set_calls(data: Calls, ctx=Depends(transaction)):
        db, user = ctx
        owner = user["id"]
        if lock_account(db, owner).enabled != data.enabled:
            db.execute(text("""UPDATE model_account_settings SET enabled=:on,version=version+1 WHERE owner_id=:u"""),
                       {"on": data.enabled, "u": owner})
            db.execute(
                text("""UPDATE world_runtime SET state=state-'reason_job'-'memory_job',revision=revision+1
                WHERE world_id IN (SELECT id FROM worlds WHERE owner_id=:u)"""),
                {"u": owner},
            )
        return {"calls_enabled": data.enabled}

    @router.put("/account")
    def save_account(data: AccountModelSettings, ctx=Depends(transaction)):
        db, user = ctx
        owner = user["id"]
        cid = save_config(db, owner, data, lock_account(db, owner).config_id)
        db.execute(text("""UPDATE model_account_settings SET config_id=:c,version=version+1 WHERE owner_id=:u"""),
                   {"c": cid, "u": owner})
        return {"id": cid}

    @router.get("/account/key")
    def reveal_account_key(ctx=Depends(transaction)):
        db, user = ctx
        sealed = db.scalar(text("""SELECT c.sealed FROM model_account_settings s
            JOIN model_configs c ON c.id=s.config_id AND c.owner_id=s.owner_id WHERE s.owner_id=:u"""),
            {"u": user["id"]})
        if not sealed:
            raise HTTPException(404, "未保存账号密钥")
        return JSONResponse({"api_key": APIKeyVault.open(sealed)}, headers={"Cache-Control": "no-store"})

    @router.delete("/account")
    def remove_account(ctx=Depends(transaction)):
        db, user = ctx
        owner = user["id"]
        cid = lock_account(db, owner).config_id
        if cid:
            db.execute(text("UPDATE model_account_settings SET config_id=NULL,version=version+1 WHERE owner_id=:u"), {"u": owner})
            db.execute(text("DELETE FROM model_configs WHERE id=:c AND owner_id=:u"), {"c": cid, "u": owner})
        return {"deleted": True}

    @router.put("/assignment")
    def assign(data: Assignment, ctx=Depends(transaction)):
        db, u = ctx
        if data.task not in TASKS:
            raise HTTPException(422, "任务类型无效")
        if data.world_id and accessible(ctx, data.world_id)["role"] != "OWNER":
            raise HTTPException(403, "仅世界所有者可设置模型")
        if data.config_id and not db.scalar(
            text("SELECT id FROM model_configs WHERE id=:c"), {"c": data.config_id}
        ):
            raise HTTPException(404, "找不到模型配置")
        params = {"u": u["id"], "w": data.world_id, "c": data.config_id, "t": data.task}
        db.execute(
            text(
                "DELETE FROM model_routes WHERE owner_id=:u AND world_id IS NOT DISTINCT FROM :w AND task=:t"
            ),
            params,
        )
        if data.config_id:
            db.execute(
                text("""INSERT INTO model_routes(owner_id,world_id,task,config_id) VALUES(:u,:w,:t,:c)
           ON CONFLICT(owner_id,world_id,task) DO UPDATE SET config_id=EXCLUDED.config_id"""),
                params,
            )
        return {"saved": True}

    @router.get("/usage")
    def usage(ctx=Depends(transaction)):
        db, _ = ctx
        return {
            "summary": db.execute(
                text("""SELECT provider,model,task,count(*) AS calls,sum(latency_ms) AS total_ms,
          sum((token_usage->>'total_tokens')::bigint) AS tokens,sum(cost_usd) AS cost_usd FROM model_usage GROUP BY 1,2,3 ORDER BY 4 DESC""")
            )
            .mappings()
            .all(),
            "recent": db.execute(
                text("SELECT * FROM model_usage ORDER BY created_at DESC LIMIT 80")
            )
            .mappings()
            .all(),
        }

    @router.post("/{cid}/test")
    def connect(cid: UUID, ctx=Depends(transaction)):
        if not ctx[0].scalar(
            text("SELECT id FROM model_configs WHERE id=:c"), {"c": cid}
        ):
            raise HTTPException(404, "找不到模型配置")
        try:
            with scope(ctx[1]["id"], task="reasoning", config=cid):
                ModelGateway.complete(
                    {
                        "messages": [{"role": "user", "content": "Reply OK."}],
                        "max_tokens": 32,
                    }
                )
        except ModelCallsPaused as e:
            raise HTTPException(409, str(e)) from None
        except ValueError as e:
            raise HTTPException(502, str(e))
        return {"connected": True}

    @router.patch("/{cid}/key")
    def rotate(cid: UUID, data: Rotation, ctx=Depends(transaction)):
        db, user = ctx
        owner = user["id"]
        account = lock_account(db, owner)
        if (
            not db
            .execute(
                text("UPDATE model_configs SET sealed=:k WHERE id=:c"),
                {"c": cid, "k": APIKeyVault.seal(data.api_key.get_secret_value())},
            )
            .rowcount
        ):
            raise HTTPException(404, "找不到模型配置")
        if account.config_id == cid:
            db.execute(text("UPDATE model_account_settings SET version=version+1 WHERE owner_id=:u"), {"u": owner})
        return {"saved": True}

    @router.delete("/{cid}")
    def remove(cid: UUID, ctx=Depends(transaction)):
        db, user = ctx
        owner = user["id"]
        if lock_account(db, owner).config_id == cid:
            db.execute(text("UPDATE model_account_settings SET config_id=NULL,version=version+1 WHERE owner_id=:u"), {"u": owner})
        if (
            not db
            .execute(text("DELETE FROM model_configs WHERE id=:c"), {"c": cid})
            .rowcount
        ):
            raise HTTPException(404, "找不到模型配置")
        return {"deleted": True}

    return router
