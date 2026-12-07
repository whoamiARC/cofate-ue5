import secrets
from types import SimpleNamespace
from uuid import uuid4

from backend.unreal_bridge import local_unreal
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


def test_renderer_grant_and_snapshot_are_scoped_to_the_configured_world(
    tenant, monkeypatch, tmp_path
):
    monkeypatch.setenv("COFATE_RENDER_MODE", "preview")
    monkeypatch.delenv("COFATE_UNREAL_WORLD_ID", raising=False)
    monkeypatch.delenv("COFATE_UNREAL_LOCAL_CATALOG", raising=False)
    owner, peer = tenant(), tenant()
    made = client.post(
        "/api/worlds", headers=owner, json={"name": "Unreal bridge verification"}
    )
    assert made.status_code == 201
    wid = made.json()["id"]
    base = f"/api/worlds/{wid}"
    endpoint = f"/internal/unreal/{wid}/frame"
    assert client.get(base + "/renderer", headers=owner).json() == {"engine": "web"}
    monkeypatch.setenv("COFATE_RENDER_MODE", "unreal")
    unavailable = client.get(base + "/renderer", headers=owner)
    assert unavailable.json()["engine"] == "unavailable"
    assert "set-cookie" not in unavailable.headers
    token = secrets.token_hex(32)
    monkeypatch.setenv("COFATE_UNREAL_WORLD_ID", wid)
    monkeypatch.setenv("COFATE_UNREAL_BRIDGE_TOKEN", token)
    lease = tmp_path / "preview.lease"
    monkeypatch.setenv("COFATE_UNREAL_LEASE_FILE", str(lease))
    assert client.get(base + "/renderer", headers=peer).status_code == 404
    grant = client.get(base + "/renderer", headers=owner)
    assert grant.json() == {"engine": "unreal", "player": "/unreal-player/"}
    cookie = grant.cookies.get("cofate_unreal")
    assert (
        "HttpOnly" in grant.headers["set-cookie"]
        and "Secure" in grant.headers["set-cookie"]
    )
    assert client.get("/internal/unreal/player-auth").status_code == 401
    assert (
        client.get(
            "/internal/unreal/player-auth", headers={"X-Player-Cookie": cookie}
        ).status_code
        == 204
    )
    assert (
        client.get(
            "/internal/unreal/player-auth", headers={"X-Player-Cookie": cookie[:-1]}
        ).status_code
        == 401
    )
    assert client.post(base + "/renderer/heartbeat", headers=peer).status_code == 404
    assert not lease.exists()
    assert client.post(base + "/renderer/heartbeat", headers=owner).status_code == 204
    assert lease.exists()
    assert client.get(endpoint, headers=owner).status_code == 401
    render_key = {"Authorization": "Bearer " + token}
    assert (
        client.get(f"/internal/unreal/{uuid4()}/frame", headers=render_key).status_code
        == 401
    )
    frame = client.get(endpoint, headers=render_key)
    assert frame.status_code == 200
    payload = frame.json()
    assert payload["world_id"] == wid and len(payload["agents"]) == 4
    assert payload["protocol_version"] == 1
    assert payload["coordinate_space"] == "cofate-metres-xz"
    assert payload["asset_id"] == "university-dormitory"
    assert "memory" not in payload["agents"][0]

    modern = client.post(
        "/api/worlds", headers=owner,
        json={"name": "Versioned renderer asset", "asset_id": "compact-loft-dorm"},
    )
    assert modern.status_code == 201
    modern_id = modern.json()["id"]
    monkeypatch.setenv("COFATE_UNREAL_WORLD_ID", modern_id)
    modern_frame = client.get(f"/internal/unreal/{modern_id}/frame", headers=render_key)
    assert modern_frame.status_code == 200
    assert modern_frame.json()["asset_id"] == "compact-loft-dorm"


def test_local_catalogue_uses_saved_scene_and_grants_only_the_allocated_world(tenant, monkeypatch):
    owner, peer = tenant(), tenant()
    worlds = []
    for scene in ("family-living-room", "civic-square"):
        made = client.post("/api/worlds", headers=owner, json={"name": scene, "asset_id": scene})
        assert made.status_code == 201
        worlds.append(made.json()["id"])
    monkeypatch.setenv("COFATE_UNREAL_LOCAL_PLAYER", "1")
    monkeypatch.setenv("COFATE_UNREAL_LOCAL_CATALOG", "local-packaged-catalogue.json")
    requested = []

    def acquire(wid, scene):
        requested.append((str(wid), scene))
        return SimpleNamespace(world=wid, secret=secrets.token_bytes(32), client_path=uuid4()), ""

    monkeypatch.setattr(local_unreal, "acquire", acquire)
    for wid in worlds:
        base = f"/api/worlds/{wid}/renderer"
        assert client.get(base, headers=peer).status_code == 404
        grant = client.get(base, headers=owner)
        path = grant.json()["player"]
        assert path.startswith("/unreal-player/") and len(path) > len("/unreal-player/")
        assert "cofate_unreal_slot" in grant.cookies
        assert f"Path={path}" in grant.headers["set-cookie"]
    assert requested == list(zip(worlds, ("family-living-room", "civic-square")))


def test_manual_loft_sleep_reserves_bed_and_projects_mattress_and_ladder(tenant, monkeypatch):
    owner = tenant()
    made = client.post("/api/worlds", headers=owner,
                       json={"name": "Loft furniture", "asset_id": "compact-loft-dorm"})
    assert made.status_code == 201
    wid = made.json()["id"]
    base = f"/api/worlds/{wid}"
    people = client.get(base + "/runtime", headers=owner).json()["state"]["agents"]
    actor, housemate = [person["id"] for person in people[:2]]

    def command(person, action, target=""):
        return client.post(base + "/actions", headers=owner, json={
            "agent_id": person, "intent": {"action": action, "target": target},
        })

    assert command(actor, "lie_down", "loft_4_bed").status_code == 200
    assert command(housemate, "lie_down", "loft_4_bed").status_code == 409
    monkeypatch.delenv("COFATE_UNREAL_LOCAL_CATALOG", raising=False)
    monkeypatch.setenv("COFATE_UNREAL_WORLD_ID", wid)
    token = secrets.token_hex(32)
    monkeypatch.setenv("COFATE_UNREAL_BRIDGE_TOKEN", token)
    frame = client.get(f"/internal/unreal/{wid}/frame", headers={"Authorization": "Bearer " + token})
    assert frame.status_code == 200
    sleeping = next(a for a in frame.json()["agents"] if a["id"] == actor)
    assert sleeping["posture"] == "reclined" and sleeping["action"] == "lying"
    assert sleeping["bed"][1] == 1.892 and sleeping["ladder"][1] == 0.01
    assert sleeping["transfer"] == sleeping["position"]
    assert command(actor, "stand_up").status_code == 200
    assert command(actor, "walk_to", "center").status_code == 200
    assert command(housemate, "lie_down", "loft_4_bed").status_code == 200


def test_creator_tasks_use_loft_furniture(tenant):
    import os
    import time

    from sqlalchemy import create_engine

    from backend.worker import tick

    owner = tenant()
    assert client.put("/api/models/calls", headers=owner, json={"enabled": False}).status_code == 200
    made = client.post("/api/worlds", headers=owner, json={
        "name": "Loft desk activities", "asset_id": "compact-loft-dorm",
        "start_running": True, "time_scale": 20,
    })
    assert made.status_code == 201
    base = f"/api/worlds/{made.json()['id']}"

    def runtime():
        return client.get(base + "/runtime", headers=owner).json()["state"]

    actor = runtime()["agents"][0]["id"]
    engine = create_engine(os.environ["WORKER_DATABASE_URL"])
    for verb in ("typing", "drinking", "eating"):
        response = client.post(base + "/actions", headers=owner, json={
            "agent_id": actor, "intent": {"action": verb},
        })
        assert response.status_code == 200, response.json()
        end = time.monotonic() + 3
        while time.monotonic() < end:
            tick(engine)
            state = runtime()
            person = next(a for a in state["agents"] if a["id"] == actor)
            if person["action"] == verb:
                break
            time.sleep(0.12)
        fixture = state["objects"][person["activity"]["location"]]
        assert person["action"] == verb and person["posture"] == "seated"
        assert fixture["occupancy"] == actor and fixture.get("keyboard")
        assert person["seat"] == fixture["seat"]
    engine.dispose()
