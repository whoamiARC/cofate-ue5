from datetime import datetime
import time

from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant

from backend.scene_runtime import advance_variables


def test_speed_transitions_and_pause(tenant):
    h = tenant()
    w = client.post(
        "/api/worlds", headers=h, json={"name": "切换速率", "start_running": True}
    ).json()
    base = "/api/worlds/" + w["id"]

    def clock():
        return client.get(base + "/runtime", headers=h).json()["clock"]

    past = clock()["sim_time"]
    for k in (30, 60, 5, 1):
        r = client.patch(
            base + "/rules", headers=h, json={"time_scale": k, "rule": f"倍率 {k}"}
        )
        c = clock()
        assert r.status_code == 200 and c["time_scale"] == k
        assert r.json()["clock"]["time_scale"] == k
        assert (
            datetime.fromisoformat(past)
            <= datetime.fromisoformat(r.json()["at"])
            <= datetime.fromisoformat(c["sim_time"])
        )
        past = c["sim_time"]
    paused = client.post(base + "/pause", headers=h)
    assert paused.status_code == 200
    still = paused.json()["clock"]
    assert still["is_paused"] and still["sim_time"] == clock()["sim_time"]
    assert client.get(base + "/runtime", headers=h).headers["cache-control"] == "no-store"
    resumed = client.post(base + "/resume", headers=h)
    assert resumed.status_code == 200
    assert resumed.json()["revision"] > paused.json()["revision"]
    assert resumed.json()["clock"]["simulation_status"] == "RUNNING"
    assert clock()["sim_time"] >= still["sim_time"]
    log = client.get(base + "/recording", headers=h).json()["events"]
    assert len({e["id"] for e in log}) == len(log)
    assert [e["time_scale"] for e in log if "time_scale" in e] == [30, 60, 5, 1]


def test_real_clock_continues_and_active_time_is_independent_of_speed(tenant):
    h = tenant()
    w = client.post("/api/worlds", headers=h, json={"name": "现实运行时钟", "time_scale": 20}).json()
    base = "/api/worlds/" + w["id"]

    def clock():
        return client.get(base + "/runtime", headers=h).json()["clock"]

    assert clock()["active_wall_seconds"] == 0
    assert client.post(base + "/start", headers=h).status_code == 200
    first = clock()
    time.sleep(0.15)
    second = clock()
    real = second["active_wall_seconds"] - first["active_wall_seconds"]
    simulation = (datetime.fromisoformat(second["sim_time"]) - datetime.fromisoformat(first["sim_time"])).total_seconds()
    assert real >= 0.1 and abs(simulation - real * 20) < 0.001
    assert client.patch(base + "/rules", headers=h, json={"rule": "", "time_scale": 1}).status_code == 200
    assert clock()["active_wall_seconds"] >= second["active_wall_seconds"]
    assert client.post(base + "/pause", headers=h).status_code == 200
    paused = clock()
    time.sleep(0.15)
    later = clock()
    assert later["sim_time"] == paused["sim_time"]
    assert later["active_wall_seconds"] == paused["active_wall_seconds"]
    assert later["wall_time"] > paused["wall_time"]
    assert client.post(base + "/resume", headers=h).status_code == 200
    assert clock()["active_wall_seconds"] > paused["active_wall_seconds"]


def test_world_variables_obey_elapsed_periods_and_retries():
    spec = {
        "time_horizon": {"value": 3, "unit": "hour"},
        "variables": [
            {
                "id": "tasks",
                "label": "完成项目",
                "unit": "个",
                "initial": 0,
                "drift": 2,
                "source": "测试初值",
                "rate_source": "测试流量",
            }
        ],
    }
    state = {"scenario_spec": spec, "scenario_origin": 100}
    assert advance_variables(state, 3699) == []
    events = advance_variables(state, 7300)
    assert state["variables"] == {"tasks": 4} and [e["sim_time"] for e in events] == [
        3700,
        7300,
    ]
    assert not advance_variables(state, 7300)
