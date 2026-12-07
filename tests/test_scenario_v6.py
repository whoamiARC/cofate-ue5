import os

import pytest
from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant

from backend.catalog import runtime_nav
from backend.gateway import ModelGateway
from backend.generated_scene import GENERATED_SCENE, Layout, compile_layout
from backend.living_world import prepare_furniture
from backend.physics_v6 import NavigationMesh
from backend.scenarios import ScenarioSpec, scenario_state


def custom_spec():
    actor = {
        "role": "观测站职员",
        "background": "曾参加冬季巡测",
        "personality": "沉着",
        "goal": "暴雪前完成检修",
        "interests": "天文",
        "resources": "电池",
    }
    return ScenarioSpec(
        title="冰川观测站",
        description="暴雪前修好发电机",
        scenario_type="环境与协作",
        simulation_scale="micro",
        time_horizon={"value": 2, "unit": "hour"},
        environment={
            "scene_type": "ice-observatory",
            "location": "冰川观测站",
            "layout": {
                "name": "冰川观测站",
                "setting": "indoor",
                "palette": "snow",
                "fixtures": [
                    {"kind": "machine", "label": "备用发电机"},
                    {"kind": "bench", "label": "巡测休息区"},
                    {"kind": "bed", "label": "值班床"},
                ],
            },
        },
        actors=[
            {
                **actor,
                "id": "lin",
                "name": "林舟",
                "look": {
                    "presentation": "masculine",
                    "outfit": "field",
                    "color": "#324d69",
                },
            },
            {
                **actor,
                "id": "su",
                "name": "苏禾",
                "template": "missing-mechanic",
                "look": {"presentation": "feminine", "outfit": "apron"},
            },
        ],
        variables=[
            {
                "id": "charge",
                "label": "蓄电量",
                "unit": "kWh",
                "initial": 8,
                "drift": -1,
                "source": "情景假设",
                "rate_source": "每小时消耗假设",
            }
        ],
        assumptions=[],
        known_facts=[],
        uncertainties=[],
        rules=[],
    )


def test_custom_layout_has_reachable_contacts():
    spec = custom_spec()
    state = scenario_state(spec)
    assert state["asset_id"] == GENERATED_SCENE
    assert [r["name"] for r in state["agents"]] == ["林舟", "苏禾"]
    assert all(r["model"] is None for r in state["agents"])
    assert state["agents"][0]["outfit_color"] == "#324d69"
    assert state["agents"][0]["appearance"] < 4 <= state["agents"][1]["appearance"]
    objects = prepare_furniture(state)
    nav = NavigationMesh(runtime_nav(state))
    for r in state["agents"]:
        for f in state["generated_scene"]["fixtures"]:
            assert nav.route(r["position"], objects[f["id"]]["approach"])
    bed = next(f for f in objects.values() if f.get("posture") == "reclined")
    assert bed["label"] == "值班床"
    assert bed["bed"][1] == 0.58


def test_capacity_overflow_builds_a_larger_space():
    spec = custom_spec()
    spec.environment.scene_type = "twin-dorm"
    spec.environment.layout = None
    assert scenario_state(spec)["asset_id"] == "twin-dorm"
    spec.actors[0].count = 29
    state = scenario_state(spec)
    assert len(state["agents"]) == 30
    assert len({tuple(r["position"]) for r in state["agents"]}) == 30
    assert state["generated_scene"]["name"] == "冰川观测站"


def test_crowded_single_edge_leaves_all_approaches_open():
    layout = Layout(
        name="车辆工场",
        setting="outdoor",
        fixtures=[
            {"kind": "building", "label": f"车间 {i}", "side": "north"}
            for i in range(20)
        ],
    )
    scene, data = compile_layout(layout, 30)
    nav = NavigationMesh(data)
    assert len(scene["fixtures"]) == 20
    assert all(nav.route([0, 0], i["dock"]) for i in data["interactions"].values())


def test_one_click_persists_custom_scene_and_uses_web_renderer(tenant, monkeypatch):
    h = tenant()
    spec = custom_spec()
    monkeypatch.setattr(
        ModelGateway, "complete", lambda request: spec.model_dump_json()
    )
    response = client.post(
        "/api/projects/instant",
        headers=h,
        json={"description": "创建冰川观测站，林舟和苏禾在暴雪前修好发电机。"},
    )
    assert response.status_code == 201, response.text
    world = "/api/worlds/" + response.json()["id"]
    snapshot = client.get(world + "/runtime", headers=h)
    assert snapshot.status_code == 200, snapshot.text
    state = snapshot.json()["state"]
    assert state["generated_scene"]["fixtures"][0]["label"] == "备用发电机"
    assert len(state["agents"]) == 2
    assert "generated_navigation" not in state
    assert client.get(world + "/renderer", headers=h).json() == {"engine": "web"}
    assert client.get(world + "/runtime", headers=tenant()).status_code == 404
    assert client.post(world + "/pause", headers=h).status_code == 200
    for actor, action, fixture, contact, height in (
        (state["agents"][0], "sit_down", "bench_2", "seat", 0.46),
        (state["agents"][1], "lie_down", "bed_3", "bed", 0.58),
    ):
        reply = client.post(
            world + "/actions",
            headers=h,
            json={
                "agent_id": actor["id"],
                "intent": {"action": action, "target": fixture},
            },
        )
        assert reply.status_code == 200, reply.text
        current = client.get(world + "/runtime", headers=h).json()["state"]
        resident = next(r for r in current["agents"] if r["id"] == actor["id"])
        assert resident[contact][1] == height


@pytest.mark.skipif(not os.getenv("COFATE_LIVE_AI_TEST"), reason="真实供应商验收")
def test_compile_company_then_fork_forecast(tenant):
    h = tenant()
    other = tenant()
    assert client.put("/api/models/account", headers=h, json={
        "provider": "DeepSeek",
        "base_url": "https://api.deepseek.com",
        "model": os.getenv("DEEPSEEK_MODEL", "deepseek-flash"),
        "api_key": os.environ["DEEPSEEK_API_KEY"],
        "max_tokens": 8192,
    }).status_code == 200
    text = "我经营一家有20名员工的小型软件公司。未来三年部分重复工作将被AI辅助。我想比较培训员工和不培训对企业员工数量与项目交付的影响。"
    response = client.post(
        "/api/projects", headers=h, json={"description": text, "count": 20}
    )
    assert response.status_code == 201, response.text
    project = response.json()
    p = "/api/projects/" + project["id"]
    spec = ScenarioSpec.model_validate(project["spec"])
    assert sum(a.count for a in spec.actors) == 20
    assert client.get(p, headers=other).status_code == 404
    original = client.get(p + "/revisions", headers=h).json()
    assert len(original) == 1 and original[0]["kind"] == "compiled"
    assert client.get(p + "/revisions", headers=other).status_code == 404
    edited = spec.model_dump()
    edited["assumptions"].append("对照验收：提供员工自愿培训")
    assert client.put(p, headers=h, json=edited).status_code == 200
    versions = client.get(p + "/revisions", headers=h).json()
    assert [v["kind"] for v in versions] == ["compiled", "edited"] and versions[0][
        "spec"
    ] == original[0]["spec"]
    response = client.post(p + "/start", headers=h, json={"time_scale": 30})
    assert response.status_code == 201, response.text
    w = "/api/worlds/" + response.json()["id"]
    s = client.get(w + "/runtime", headers=h).json()
    assert len(s["state"]["agents"]) == 20 and s["state"]["scene_model"].endswith(
        ".glb"
    )
    assert (
        s["state"]["original_description"] == text
        and s["state"]["scenario_spec"]["variables"]
    )
    assert client.post(w + "/pause", headers=h).status_code == 200
    result = client.post(p + "/forecast", headers=h)
    assert result.status_code == 200, result.text
    cursor = client.get(w + "/recording", headers=h).json()
    v = spec.variables[0]
    fork = client.post(
        w + "/branches",
        headers=h,
        json={
            "at": cursor["end"],
            "name": "培训条件分支",
            "rule": "调整培训预算",
            "variables": {v.id: v.initial},
        },
    )
    assert fork.status_code == 201, fork.text
    child = client.get(
        "/api/worlds/" + fork.json()["id"] + "/runtime", headers=h
    ).json()["state"]
    assert (
        child["project_id"] != project["id"] and child["variables"][v.id] == v.initial
    )
    changed = client.post(
        "/api/projects/" + child["project_id"] + "/forecast", headers=h
    )
    assert (
        changed.status_code == 200
        and changed.json()["result"]["inputs"]["variables"][0]["provenance"]
        == "ASSUMPTION"
    )
    cases = result.json()["result"]["scenarios"]
    assert len(cases) >= 3
    print(
        "actors=20 scene="
        + spec.environment.scene_type
        + " scenarios="
        + str(len(cases))
        + " variables="
        + str(len(spec.variables))
    )
