from itertools import permutations
from math import dist

from backend.catalog import asset, build_state, runtime_nav, scene_nav, scene_people
from backend.clock import stamp
from backend.daily import DailyLifeEngine
from backend.interactions import key_for, travel_to
from backend.living_world import checkpoint, prepare_furniture, social_actor
from backend.physics_v6 import advance_agents, navigation_mesh
from backend.social import EmotionEngine
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


def test_city_walkways_connect_all_named_districts_and_support_long_trips():
    nav = scene_nav("haicheng")
    mesh = navigation_mesh(nav)
    locations = [place["point"] for place in nav["locations"]]
    assert len(locations) == 6 and all(mesh.clear(p, p) for p in nav["spawns"])
    for origin, destination in permutations(locations, 2):
        route = mesh.route(origin, destination)
        assert route[0] == origin and route[-1] == destination
        assert all(mesh.clear(a, b) for a, b in zip(route, route[1:]))

    scene = asset("scene", "haicheng")
    state = build_state(scene, scene_people(scene)[:1], "")
    actor = state["agents"][0]
    destination = locations[-1]
    objects = prepare_furniture(state)
    assert key_for("survey", 0, objects, actor).startswith("district_")
    now = 1780801200
    travel_to(actor, destination, now, 1, nav=runtime_nav(state))
    actor.update(manual_goal="walk_to", manual_until=now + 750, posture="standing", action="walk_to")
    for offset in range(10, 180, 10):
        checkpoint(state, now + offset, 1, stamp(now + offset))
    assert actor["travel"]["duration"] > 180 and dist(actor["position"], actor["travel"]["to"]) > 10
    for offset in range(180, 580, 10):
        checkpoint(state, now + offset, 1, stamp(now + offset))
    assert "travel" not in actor and actor["position"] == destination


def test_city_creation_populates_twelve_and_accepts_named_creator_destination(tenant):
    owner = tenant()
    assert client.put("/api/models/calls", headers=owner, json={"enabled": False}).status_code == 200
    created = client.post("/api/worlds", headers=owner, json={"name": "海城测试", "asset_id": "haicheng"})
    assert created.status_code == 201
    base = "/api/worlds/" + created.json()["id"]
    assert client.get(base + "/renderer", headers=owner).json()["engine"] == "web"
    snapshot = client.get(base + "/runtime", headers=owner).json()["state"]
    assert snapshot["city"]["capacity"] == 16 and len(snapshot["agents"]) == 12
    assert len(client.get("/api/worlds/defaults/residents?asset_id=haicheng", headers=owner).json()) == 16
    extra = client.post(base + "/residents", headers=owner, json={
        "name": "新居民", "personality": "乐于探索", "goal": "看看滨河步道", "appearance": 4,
    })
    assert extra.status_code == 200
    actor = snapshot["agents"][0]
    payload = {"agent_id": actor["id"], "intent": {"action": "walk_to", "target": "river"}}
    assert client.post(base + "/actions", headers=owner, json=payload).status_code == 409
    assert client.post(base + "/start", headers=owner).status_code == 200
    assert client.post(base + "/actions", headers=owner, json=payload).status_code == 200
    state = client.get(base + "/runtime", headers=owner).json()["state"]
    walking = state["agents"][0]
    assert walking["travel"]["duration"] > 150 and len(walking["motion_preview"]) >= 2
    assert walking["travel"]["to"] == next(place["point"] for place in state["city"]["locations"] if place["id"] == "river")


def test_city_residents_walk_to_a_nearby_conversation_without_using_dorm_routes():
    scene = asset("scene", "haicheng")
    state = build_state(scene, scene_people(scene)[:2], "")
    first, second = state["agents"]
    first["position"], second["position"] = [-198.4, -146], [-193.6, -146]
    now = 1796529600
    prepare_furniture(state)
    for i, actor in enumerate(state["agents"]):
        DailyLifeEngine.hydrate(actor, i, now)
        actor["needs"]["social_need"] = 85
        EmotionEngine.update(actor, now)
    assert social_actor(state, now, 1) is None
    speaker = next(actor for actor in state["agents"] if actor.get("travel"))
    listener = second if speaker is first else first
    path = speaker["travel"]["points"]
    assert path[0] == speaker["position"] and len(path) > 1
    assert 0.65 < dist(path[-1], listener["position"]) < 2.5
    advance_agents(state["agents"], now + 5, runtime_nav(state))
    assert social_actor(state, now + 5, 1) is speaker


def test_create_city_with_the_explicit_wizard_roster_and_rule(tenant):
    owner = tenant()
    assert client.put("/api/models/calls", headers=owner, json={"enabled": False}).status_code == 200
    people = client.get("/api/worlds/defaults/residents?asset_id=haicheng", headers=owner).json()[:12]
    payload = {"name": "自由之城", "asset_id": "haicheng", "residents": people,
               "start_running": True, "time_scale": 1, "rule": "晚上十点必须回家睡觉"}
    made = client.post("/api/worlds", headers=owner, json=payload)
    assert made.status_code == 201
    runtime = client.get("/api/worlds/" + made.json()["id"] + "/runtime", headers=owner).json()
    assert runtime["world"]["status"] == "RUNNING"
    assert runtime["state"]["rule"] == payload["rule"]
    assert [person["name"] for person in runtime["state"]["agents"]] == [person["name"] for person in people]
