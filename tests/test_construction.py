import json

from backend.catalog import asset, build_state, scene_people
from backend.clock import stamp
from backend.construction import VALLEY
from backend.living_world import apply_turn, checkpoint, prepare_furniture, social_actor
from backend.physics_v6 import navigation_mesh
from backend import reasoning
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


def test_empty_valley_can_start_without_residents_and_accept_new_settlers(tenant):
    owner = tenant()
    made = client.post("/api/worlds", headers=owner, json={
        "name": "空地测试", "asset_id": VALLEY, "residents": [],
    })
    assert made.status_code == 201
    path = "/api/worlds/" + made.json()["id"]
    state = client.get(path + "/runtime", headers=owner).json()["state"]
    assert state["generated_scene"]["width"] == 240
    assert state["generated_scene"]["fixtures"] == [] and state["agents"] == []
    assert len(state["construction"]["plots"]) == 25 and state["construction"]["buildings"] == {}
    assert client.get(path + "/renderer", headers=owner).json()["engine"] == "web"
    people = client.get("/api/worlds/defaults/residents", params={"asset_id": VALLEY}, headers=owner).json()
    assert len(people) == 8
    assert client.post(path + "/residents", headers=owner, json=people[0]).status_code == 200


def test_model_plan_requires_agreement_then_workers_build_and_complete(monkeypatch):
    scene = asset("scene", VALLEY)
    state = build_state(scene, scene_people(scene)[:2], "先建住处")
    prepare_furniture(state)
    now = 1796529600
    checkpoint(state, now, 1, stamp(now))
    for index, agent in enumerate(state["agents"]):
        agent.update(position=[index * 1.8, 0], action="idle")
        agent.pop("travel", None)
    first = social_actor(state, now, 1)
    assert first
    second = next(p for p in state["agents"] if p is not first)
    stock = dict(state["construction"]["materials"])

    replies = iter([
        {"act": "propose_build", "target": "p1", "plot": "Z9", "build_kind": "house", "speech": "来建个住处吧。"},
        {"act": "propose_build", "target": "p1", "plot": "C3", "build_kind": "house", "speech": "C3离营地近，咱们先盖住处。"},
        {"act": "accept_build", "target": "p1", "speech": "好，你先量地基，我一起搬石料。"},
        {"act": "ask", "target": "p1", "speech": "你帮我看看这边齐不齐？"},
        {"act": "reply", "target": "p1", "speech": "右边再往里挪一点。"},
    ])
    def fake_model(request):
        context = json.loads(request["messages"][1]["content"])
        if worksite := context.get("worksite"):
            assert worksite["plot"] == "C3" and worksite["progress_percent"] < 100
            assert "invite" not in context["allowed_acts"]
        else:
            assert context["construction"]["materials"] == stock
            assert "C3" in context["construction"]["vacant_plots"]
        return json.dumps(next(replies))

    monkeypatch.setattr(reasoning, "stream_json", fake_model)
    proposal = reasoning.reason(first, state)
    apply_turn(state, first, proposal, now, stamp(now), "测试模型")
    assert state["construction"]["materials"] == stock
    assert not state["construction"]["buildings"]
    assert social_actor(state, now + 8, 1) is second
    acceptance = reasoning.reason(second, state)
    apply_turn(state, second, acceptance, now + 8, stamp(now + 8), "测试模型")
    assert state["construction"]["materials"] == {"wood": stock["wood"] - 16, "stone": stock["stone"] - 10}
    assert state["construction"]["buildings"]["C3"]["status"] == "queued"

    # Rehydrate the same JSON format the worker loads on its next tick.
    state = json.loads(json.dumps(state))
    stages = set()
    work_turns = 0
    for offset in range(11, 130, 3):
        time = now + offset
        checkpoint(state, time, 1, stamp(time))
        stage = state["construction"]["buildings"]["C3"]["status"]
        stages.add(stage)
        if "completed" in stages:
            break
        if stage == "building" and work_turns < 2:
            worker = social_actor(state, time, 1)
            if worker:
                assert state["conversation"]["worksite"] == "C3"
                before = [(a["heading"], a["action_id"]) for a in state["agents"]]
                intent = reasoning.reason(worker, state)
                event = apply_turn(state, worker, intent, time, stamp(time), "测试模型")
                assert event["speech"] and event["actor"] != event["target"]
                assert all(a["action"] == "build" for a in state["agents"])
                assert [(a["heading"], a["action_id"]) for a in state["agents"]] == before
                work_turns += 1
    assert {"travelling", "building", "completed"} <= stages
    assert state["construction"]["buildings"]["C3"]["progress"] == 1
    assert work_turns == 2 and state["conversation"]["status"] == "ended"
    assert all("construction_site" not in actor for actor in state["agents"])
    assert not navigation_mesh(state["generated_navigation"]).clear([0, 15], [0, 15])
