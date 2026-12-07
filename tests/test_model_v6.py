import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from sqlalchemy import text
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant

from backend.gateway import APIKeyVault, ModelGateway, service


def test_vault_assignment_rotation_usage(tenant):
    a, b = tenant(), tenant()
    data = {
        "provider": "测试",
        "base_url": "https://api.deepseek.com",
        "model": os.getenv("DEEPSEEK_MODEL", "deepseek-flash"),
        "api_key": "fixture-private-value",
    }
    resp = client.post("/api/models", headers=a, json=data)
    assert resp.status_code == 201, resp.text
    cid = resp.json()["id"]
    assert data["api_key"] not in client.get("/api/models", headers=a).text
    with service().connect() as db:
        sealed = db.scalar(
            text("select sealed from model_configs where id=:c"), {"c": cid}
        )
        assert sealed != data["api_key"] and APIKeyVault.open(sealed) == data["api_key"]
    assert not client.get("/api/models", headers=b).json()["configs"]
    assert (
        client.put(
            "/api/models/assignment",
            headers=b,
            json={"task": "scene", "config_id": cid},
        ).status_code
        == 404
    )
    assert (
        client.put(
            "/api/models/assignment",
            headers=a,
            json={"task": "scene", "config_id": cid},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            "/api/models/" + cid + "/key",
            headers=a,
            json={"api_key": "rotated-fixture"},
        ).status_code
        == 200
    )
    if os.getenv("COFATE_LIVE_AI_TEST") and os.getenv("DEEPSEEK_API_KEY"):
        assert (
            client.patch(
                "/api/models/" + cid + "/key",
                headers=a,
                json={"api_key": os.environ["DEEPSEEK_API_KEY"]},
            ).status_code
            == 200
        )
        result = client.post("/api/models/" + cid + "/test", headers=a)
        assert result.status_code == 200, result.text
        assert (
            client.get("/api/models/usage", headers=a).json()["summary"][0]["calls"]
            == 1
        )
    assert client.delete("/api/models/" + cid, headers=a).status_code == 200


def test_account_key_is_private_replaceable_and_never_falls_back(tenant, monkeypatch):
    owner, other = tenant(), tenant()
    monkeypatch.setenv("DEEPSEEK_API_KEY", "platform-fixture-not-for-accounts")
    settings = {"provider": "DeepSeek", "base_url": "https://api.deepseek.com", "model": "fixture"}
    result = client.put("/api/models/account", headers=owner, json={**settings, "api_key": "first-key"})
    assert result.status_code == 200, result.text
    config = result.json()["id"]
    listing = client.get("/api/models", headers=owner)
    assert listing.json()["account_config_id"] == config
    assert "first-key" not in listing.text
    secret = client.get("/api/models/account/key", headers=owner)
    assert secret.json() == {"api_key": "first-key"}
    assert secret.headers["Cache-Control"] == "no-store"
    assert client.get("/api/models/account/key", headers=other).status_code == 404

    updated = client.put("/api/models/account", headers=owner, json={**settings, "api_key": "second-key"})
    assert updated.json()["id"] == config
    assert client.put("/api/models/account", headers=owner, json=settings).status_code == 200
    assert client.get("/api/models/account/key", headers=owner).json()["api_key"] == "second-key"
    assert client.delete("/api/models/account", headers=owner).status_code == 200
    assert client.get("/api/models/account/key", headers=owner).status_code == 404
    assert client.get("/api/models", headers=owner).json()["account_config_id"] is None
    response = client.post("/api/projects", headers=owner, json={"description": "测试没有账号模型时的调用。"})
    assert response.status_code == 422
    assert "请先在账号设置中配置模型" in response.text


def test_pause_cancels_provider_stream_and_removes_jobs_across_worlds(tenant, monkeypatch):
    owner, other = tenant(), tenant()
    settings = {
        "provider": "DeepSeek", "base_url": "https://api.deepseek.com", "model": "fixture",
        "api_key": "only-a-test-credential",
    }
    config = client.put("/api/models/account", headers=owner, json=settings).json()["id"]
    worlds = [
        client.post("/api/worlds", headers=owner, json={"name": f"world {index}", "start_running": True}).json()["id"]
        for index in range(2)
    ]
    admin = client.get("/api/me", headers=owner).json()["id"]
    # These jobs already exist when the button is pressed.
    from sqlalchemy import create_engine
    engine = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    with engine.begin() as db:
        db.execute(text("""UPDATE world_runtime SET state=state || '{"reason_job":{},"memory_job":{}}'
            WHERE world_id IN (SELECT id FROM worlds WHERE owner_id=:u)"""), {"u": admin})

    started, cancelled = Event(), Event()

    async def slow_stream(cfg, body, check):
        assert cfg["key"] == "only-a-test-credential"
        started.set()
        try:
            await asyncio.sleep(15)
        finally:
            cancelled.set()

    monkeypatch.setattr(ModelGateway.adapter, "stream", slow_stream)
    with ThreadPoolExecutor(max_workers=1) as pool:
        request = pool.submit(client.post, f"/api/models/{config}/test", headers=owner)
        assert started.wait(4)
        assert client.put("/api/models/calls", headers=owner, json={"enabled": False}).status_code == 200
        assert request.result(timeout=5).status_code == 409
        assert cancelled.is_set()
    assert client.post(f"/api/models/{config}/test", headers=owner).status_code == 409
    assert client.get("/api/models", headers=other).json()["calls_enabled"]
    for world in worlds:
        runtime = client.get(f"/api/worlds/{world}/runtime", headers=owner).json()
        assert runtime["world"]["status"] == "RUNNING"
        assert not runtime["waiting_for_model"] and not runtime["ai_calls_enabled"]
    with engine.connect() as db:
        assert not db.scalar(text("""SELECT count(*) FROM world_runtime r JOIN worlds w ON w.id=r.world_id
            WHERE w.owner_id=:u AND (state ? 'reason_job' OR state ? 'memory_job')"""), {"u": admin})
    engine.dispose()
    assert client.put("/api/models/calls", headers=owner, json={"enabled": True}).status_code == 200
