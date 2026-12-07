"""Provider-neutral chat transport, task routing, encrypted credentials and metering."""

import asyncio
import ipaddress
import json
import os
import socket
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from cryptography.fernet import Fernet
from sqlalchemy import create_engine, text

last_provider = ContextVar("last_provider", default="模型")
TASKS = (
    "scene",
    "character",
    "dialogue",
    "decision",
    "memory",
    "forecast",
    "reasoning",
)
_scope = ContextVar("model_scope", default=(None, None, None, "dialogue", None))
_limits = threading.BoundedSemaphore(6)


class ModelCallsPaused(ValueError):
    pass


@lru_cache
def service():
    return create_engine(os.environ["WORKER_DATABASE_URL"], pool_pre_ping=True)


class APIKeyVault:
    @staticmethod
    def cipher():
        key = os.getenv("COFATE_VAULT_KEY")
        if not key:
            raise ValueError("服务端需配置 COFATE_VAULT_KEY")
        return Fernet(key.encode())

    @classmethod
    def seal(cls, key):
        return cls.cipher().encrypt(key.encode()).decode()

    @classmethod
    def open(cls, sealed):
        return cls.cipher().decrypt(sealed.encode()).decode()


def endpoint(base):
    url = urlsplit(base)
    if not url.hostname or url.username or url.password or url.fragment or url.query:
        raise ValueError("无法使用此 API Base URL")
    local = base.rstrip("/") in os.getenv("COFATE_LOCAL_MODEL_ORIGINS", "").split(",")
    if url.scheme != "https" and not (local and url.scheme == "http"):
        raise ValueError("自定义服务需要 HTTPS，本机模型由部署者登记")
    port = url.port or (443 if url.scheme == "https" else 80)
    addresses = [
        str(r[4][0])
        for r in socket.getaddrinfo(url.hostname, port, type=socket.SOCK_STREAM)
    ]
    if not addresses or (
        not local and any(not ipaddress.ip_address(ip).is_global for ip in addresses)
    ):
        raise ValueError("模型服务地址不可用")
    # Pin the checked address for this connection; TLS SNI still verifies the provider hostname.
    host = addresses[0]
    host = f"[{host}]" if ":" in host else host
    return f"{url.scheme}://{host}:{port}{url.path.rstrip('/')}/chat/completions", url


@contextmanager
def scope(owner=None, world=None, actor=None, task="dialogue", config=None):
    token = _scope.set((owner, world, actor, task, config))
    try:
        yield
    finally:
        _scope.reset(token)


def account_version(db, owner):
    row = db.execute(
        text("SELECT enabled,version FROM model_account_settings WHERE owner_id=:u"),
        {"u": owner},
    ).first()
    return 0 if row is None else row.version if row.enabled else None


def ensure_current(owner, version):
    if owner:
        with service().connect() as db:
            if account_version(db, owner) != version:
                raise ModelCallsPaused("AI 调用已暂停，或账号模型设置已更改")


def resolve(owner, world, task, explicit=None):
    if owner or world or explicit:
        with service().connect() as db:
            return resolve_account(db, owner, world, task, explicit)
    key = os.getenv("DEEPSEEK_API_KEY")
    if not key:
        raise ValueError("请先在账号设置中配置模型")
    return None, dict(
        provider="DeepSeek",
        base_url="https://api.deepseek.com",
        model=os.getenv("DEEPSEEK_MODEL", "deepseek-flash"),
        key=key,
        timeout=50,
        max_tokens=8192,
        temperature=0.7,
    ), 0


def resolve_account(db, owner, world, task, explicit):
    if world:
        real = db.scalar(
            text("SELECT owner_id FROM worlds WHERE id=:w"), {"w": world}
        )
        if real is None or owner and str(real) != str(owner):
            raise ValueError("模型所属账号不匹配")
        owner = real
    version = account_version(db, owner)
    if version is None:
        raise ModelCallsPaused("所有 AI 调用已暂停，可在账号设置中恢复")
    if explicit:
        cfg = db.execute(
            text("SELECT * FROM model_configs WHERE owner_id=:u AND id=:c"),
            {"c": explicit, "u": owner},
        ).mappings().first()
        if not cfg:
            raise ValueError("找不到模型配置")
    else:
        cfg = db.execute(
            text("""SELECT * FROM model_configs WHERE owner_id=:u AND id=coalesce(
                (SELECT config_id FROM model_routes
                 WHERE owner_id=:u AND task=:t AND (world_id=:w OR world_id IS NULL)
                 ORDER BY world_id NULLS LAST LIMIT 1),
                (SELECT config_id FROM model_account_settings WHERE owner_id=:u))"""),
            {"u": owner, "t": task, "w": world},
        ).mappings().first()
    if not cfg:
        raise ValueError("请先在账号设置中配置模型")
    return owner, {**cfg, **cfg["options"], "key": APIKeyVault.open(cfg["sealed"])}, version


def configured(db, owner, world, task):
    return account_version(db, owner) is not None and bool(
        db.scalar(
            text("""SELECT EXISTS (SELECT 1 FROM model_routes WHERE owner_id=:u AND task=:t
                AND (world_id=:w OR world_id IS NULL)) OR EXISTS (
                SELECT 1 FROM model_account_settings WHERE owner_id=:u AND config_id IS NOT NULL)"""),
            {"u": owner, "w": world, "t": task},
        )
    )


class ProviderAdapter:
    def call(self, cfg, body, check=None):
        return asyncio.run(self.run(cfg, body, check))

    async def run(self, cfg, body, check):
        if check is None:
            return await self.stream(cfg, body)

        async def watch_account():
            while True:
                await asyncio.sleep(0.75)
                await asyncio.to_thread(check)

        request = asyncio.create_task(self.stream(cfg, body, check))
        watcher = asyncio.create_task(watch_account())
        try:
            done, _ = await asyncio.wait((request, watcher), return_when=asyncio.FIRST_COMPLETED)
            if watcher in done:
                watcher.result()
            return request.result()
        finally:
            for task in (request, watcher):
                task.cancel()
            await asyncio.gather(request, watcher, return_exceptions=True)

    async def stream(self, cfg, body, check=None):
        address, url = await asyncio.to_thread(endpoint, cfg["base_url"])
        if check:
            await asyncio.to_thread(check)
        body = {
            **body,
            "model": cfg["model"],
            "stream": True,
            "stream_options": {"include_usage": True},
            "temperature": cfg["temperature"],
            "max_tokens": min(
                body.get("max_tokens", cfg["max_tokens"]), cfg["max_tokens"]
            ),
        }
        if url.hostname == "api.deepseek.com":
            body["thinking"] = {"type": "disabled"}
        else:
            body.pop("thinking", None)
        chunks = []
        usage = None
        async with httpx.AsyncClient(
            trust_env=False, timeout=cfg["timeout"], follow_redirects=False
        ) as client:
            async with client.stream(
                "POST",
                address,
                extensions={"sni_hostname": url.hostname},
                headers={"Host": url.netloc, "Authorization": "Bearer " + cfg["key"]},
                json=body,
            ) as reply:
                reply.raise_for_status()
                if "application/json" in reply.headers.get("content-type", ""):
                    result = json.loads(await reply.aread())
                    return result["choices"][0]["message"]["content"], result.get(
                        "usage"
                    )
                async for line in reply.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    entry = json.loads(raw)
                    if entry.get("usage"):
                        usage = entry["usage"]
                    if entry.get("choices"):
                        chunks.append(
                            entry["choices"][0].get("delta", {}).get("content") or ""
                        )
        result = "".join(chunks)
        if not result:
            raise ValueError("模型未返回有效内容")
        return result, usage


class ModelGateway:
    adapter = ProviderAdapter()

    @classmethod
    def complete(cls, body):
        owner, world, actor, task, explicit = _scope.get()
        owner, cfg, version = resolve(owner, world, task, explicit)

        def check():
            ensure_current(owner, version)

        for attempt in range(2):
            began = time.monotonic()
            error = None
            usage = None
            retry = False
            dispatched = False
            try:
                if not _limits.acquire(timeout=cfg["timeout"]):
                    raise TimeoutError()
                try:
                    check()
                    dispatched = True
                    result, usage = cls.adapter.call(cfg, body, check if owner else None)
                    check()
                finally:
                    _limits.release()
                last_provider.set(cfg["provider"])
                return result
            except ModelCallsPaused:
                error = "ModelCallsPaused"
                raise
            except (httpx.HTTPError, ValueError, KeyError, TimeoutError) as exc:
                code = (
                    exc.response.status_code
                    if isinstance(exc, httpx.HTTPStatusError)
                    else None
                )
                error = f"HTTP {code}" if code else type(exc).__name__
                retry = not attempt and (
                    isinstance(exc, httpx.TransportError)
                    or code in (429, 502, 503, 504)
                )
                if not retry:
                    raise ValueError("模型调用失败 · " + error) from None
            finally:
                if owner and dispatched:
                    price = None
                    if (
                        usage
                        and cfg.get("input_price") is not None
                        and cfg.get("output_price") is not None
                    ):
                        price = (
                            usage.get("prompt_tokens", 0) * cfg["input_price"]
                            + usage.get("completion_tokens", 0) * cfg["output_price"]
                        ) / 1e6
                    with service().begin() as db:
                        db.execute(
                            text("""INSERT INTO model_usage(request_id,owner_id,world_id,agent_id,task,provider,model,latency_ms,status,error,token_usage,cost_usd)
                            SELECT :id,:u,CAST(:w AS uuid),:a,:t,:p,:m,:ms,:s,:e,CAST(:tokens AS jsonb),:cost
                            WHERE CAST(:w AS uuid) IS NULL OR EXISTS(SELECT 1 FROM worlds WHERE id=CAST(:w AS uuid) FOR KEY SHARE)"""),
                            {
                                "id": uuid4(),
                                "u": owner,
                                "w": world,
                                "a": actor,
                                "t": task,
                                "p": cfg["provider"],
                                "m": cfg["model"],
                                "ms": int((time.monotonic() - began) * 1000),
                                "s": "error" if error else "ok",
                                "e": error,
                                "tokens": json.dumps(usage),
                                "cost": price,
                            },
                        )
            if retry:
                time.sleep(0.3)
