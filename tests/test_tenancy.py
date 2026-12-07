"""Run against a dedicated migrated PostgreSQL database with the cofate_api role."""

import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from backend import auth
from backend.main import app, engine


@pytest.fixture(scope="module")
def signing():
    key = ec.generate_private_key(ec.SECP256R1())
    jwk = jwt.algorithms.ECAlgorithm.to_jwk(key.public_key(), as_dict=True)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(
                200 if self.path == "/auth/v1/.well-known/jwks.json" else 404
            )
            self.end_headers()
            self.wfile.write(
                json.dumps(
                    {"keys": [dict(jwk, kid="test", alg="ES256", use="sig")]}
                ).encode()
            )

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("SUPABASE_URL", f"http://127.0.0.1:{server.server_port}")
        auth.keys.cache_clear()
        yield key
        auth.keys.cache_clear()
    server.shutdown()
    thread.join()
    server.server_close()


@pytest.fixture
def tenant(signing):
    subjects = []

    def issue(**changes):
        subject = str(uuid4())
        subjects.append(subject)
        claims = dict(
            sub=subject,
            email=subject + "@example.test",
            iss=auth.issuer(),
            aud="authenticated",
            exp=int(time.time()) + 600,
        )
        token = jwt.encode(
            dict(claims, **changes), signing, algorithm="ES256", headers={"kid": "test"}
        )
        return {"Authorization": "Bearer " + token}

    yield issue
    admin = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    with admin.begin() as db:
        for s in subjects:
            # Follow the runtime-first lock order used by the live Worker and account closure.
            db.execute(
                text(
                    "SELECT r.world_id FROM world_runtime r JOIN worlds w ON w.id=r.world_id "
                    "JOIN users u ON u.id=w.owner_id WHERE u.auth_subject=:s "
                    "ORDER BY r.world_id FOR UPDATE OF r"
                ),
                {"s": s},
            ).all()
            db.execute(
                text(
                    "DELETE FROM worlds WHERE owner_id IN (SELECT id FROM users WHERE auth_subject=:s)"
                ),
                {"s": s},
            )
            db.execute(text("DELETE FROM users WHERE auth_subject=:s"), {"s": s})
    admin.dispose()


client = TestClient(app)


@pytest.mark.parametrize(
    "change", [{"exp": 1}, {"iss": "urn:other"}, {"aud": "other"}, {"sub": "bad-id"}]
)
def test_invalid_claims(tenant, change):
    assert client.get("/api/me", headers=tenant(**change)).status_code == 401


def test_signature_and_anonymous(tenant):
    assert client.get("/api/worlds/" + str(uuid4())).status_code == 401
    header = tenant()
    head, body, sig = header["Authorization"].split(".")
    header["Authorization"] = ".".join(
        [head, body, ("A" if sig[0] != "A" else "B") + sig[1:]]
    )
    assert client.get("/api/me", headers=header).status_code == 401


def test_accounts_and_private_worlds(tenant):
    a, b = tenant(), tenant()
    user = client.get("/api/me", headers=a).json()
    assert (
        client.patch("/api/me", headers=a, json={"display_name": "测试用户"}).json()[
            "id"
        ]
        == user["id"]
    )
    assert client.get("/api/me", headers=a).json()["display_name"] == "测试用户"
    created = []
    for headers in [a, b, a]:
        response = client.post(
            "/api/worlds", headers=headers, json={"name": "大学宿舍"}
        )
        assert response.status_code == 201, response.text
        world = response.json()
        assert world["visibility"] == "PRIVATE" and world["status"] == "CREATED"
        created.append(world["id"])
    path = "/api/worlds/" + created[1]
    assert {w["id"] for w in client.get("/api/worlds", headers=a).json()} == {
        created[0],
        created[2],
    }
    assert client.get(path, headers=a).status_code == 404
    assert client.patch(path, headers=a, json={"name": "越权"}).status_code == 404
    assert client.delete(path, headers=a).status_code == 404
    assert (
        client.post(
            "/api/worlds", headers=b, json={"owner_id": user["id"], "name": "x"}
        ).status_code
        == 422
    )
    assert (
        client.patch(path, headers=b, json={"name": "新世界"}).json()["name"]
        == "新世界"
    )
    with engine.begin() as db:
        role = db.execute(
            text(
                "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user"
            )
        ).one()
        assert role == (False, False)
        db.execute(text("SELECT set_config('cofate.uid',:u,true)"), {"u": user["id"]})
        assert (
            db.scalar(
                text("SELECT count(*) FROM worlds WHERE id=:w"), {"w": created[1]}
            )
            == 0
        )
    assert client.delete(path, headers=b).status_code == 204
    assert client.get(path, headers=b).status_code == 404


@pytest.mark.parametrize("role", ["OBSERVER", "PARTICIPANT", "EDITOR"])
def test_member_permissions(tenant, role):
    a, b = tenant(), tenant()
    w = client.post("/api/worlds", headers=a, json={"name": "权限测试"}).json()["id"]
    uid = client.get("/api/me", headers=b).json()["id"]
    admin = create_engine(os.environ["MIGRATION_DATABASE_URL"])
    with admin.begin() as db:
        db.execute(
            text("INSERT INTO world_members(world_id,user_id,role) VALUES(:w,:u,:r)"),
            {"w": w, "u": uid, "r": role},
        )
    path = "/api/worlds/" + w
    assert client.get(path, headers=b).json()["role"] == role
    assert client.get(path + "/runtime", headers=b).status_code == 200
    assert client.post(path + "/start", headers=b).status_code == (
        200 if role == "EDITOR" else 403
    )
    assert client.patch(path, headers=b, json={"name": "修改"}).status_code == (
        200 if role == "EDITOR" else 403
    )
    assert client.delete(path, headers=b).status_code == 403
    with admin.begin() as db:
        db.execute(
            text("DELETE FROM world_members WHERE world_id=:w AND user_id=:u"),
            {"w": w, "u": uid},
        )
    admin.dispose()
    assert client.get(path, headers=b).status_code == 404
    assert client.get(path + "/runtime", headers=b).status_code == 404
    assert client.get(path + "/runtime/stream", headers=b).status_code == 404


def test_runtime_isolation_and_validated_actions(tenant):
    a, b = tenant(), tenant()
    w = client.post("/api/worlds", headers=a, json={"name": "runtime"}).json()["id"]
    path = "/api/worlds/" + w
    view = lambda: client.get(path + "/runtime", headers=a).json()
    agents = view()["state"]["agents"]
    assert len(agents) == 4
    assert client.get(path + "/runtime", headers=b).status_code == 404

    def command(actor, **intent):
        return client.post(
            path + "/actions",
            headers=a,
            json={"agent_id": actor["id"], "intent": intent},
        )

    assert command(agents[0], action="walk_to", target="outside").status_code == 422
    assert command(agents[0], action="walk_to", target="center").status_code == 200
    assert (
        command(
            agents[0], action="talk", target=agents[1]["id"], speech="今晚一起读书吗？"
        ).status_code
        == 200
    )
    result = view()
    first, second, third, _ = result["state"]["agents"]
    assert first["position"] == [0, 0] and second["action"] == "listen"
    assert (
        second["memory"][-1]["speech"] == "今晚一起读书吗？" and third["memory"] == []
    )
    assert first["relations"][second["id"]]["last_event"] == second["memory"][-1]["id"]
    assert client.post(path + "/pause", headers=a).status_code == 409
    assert client.post(path + "/start", headers=a).status_code == 200
    assert client.post(path + "/pause", headers=a).status_code == 200
    assert client.post(path + "/resume", headers=a).status_code == 200
    assert view()["world"]["status"] == "RUNNING"


def test_empty_dorm_can_add_resident(tenant):
    a = tenant()
    wid = client.post(
        "/api/worlds", headers=a, json={"name": "空宿舍", "residents": []}
    ).json()["id"]
    path = "/api/worlds/" + wid
    assert client.get(path + "/runtime", headers=a).json()["state"]["agents"] == []
    profile = {"name": "同学", "goal": "读书", "personality": "好奇", "appearance": 2}
    assert client.post(path + "/residents", headers=a, json=profile).status_code == 200
    assert (
        client.get(path + "/runtime", headers=a).json()["state"]["agents"][0]["name"]
        == "同学"
    )
