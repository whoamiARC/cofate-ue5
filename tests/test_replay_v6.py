from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant


def test_seek_determinism_branch_and_isolation(tenant):
    h = tenant()
    stranger = tenant()
    world = client.post("/api/worlds", headers=h, json={"name": "录像测试"}).json()
    p = "/api/worlds/" + world["id"]
    timeline = client.get(p + "/recording", headers=h).json()
    first = timeline["start"]
    start = client.get(p + "/recording/frame", headers=h, params={"at": first}).json()[
        "state"
    ]
    actor = start["agents"][0]
    assert (
        client.post(
            p + "/actions",
            headers=h,
            json={
                "agent_id": actor["id"],
                "intent": {"action": "walk_to", "target": "center"},
            },
        ).status_code
        == 200
    )
    assert client.post(p + "/recording/snapshot", headers=h).status_code == 200
    timeline = client.get(p + "/recording", headers=h).json()
    assert timeline["frames"] >= 3
    at = timeline["end"]
    get = lambda: client.get(
        p + "/recording/frame", headers=h, params={"at": at}
    ).json()
    assert get() == get() and get()["state"]["agents"][0]["position"] == [0, 0]
    assert client.get(p + "/recording", headers=stranger).status_code == 404
    markers = timeline["events"]
    created = next(e for e in markers if e["source"] == "系统")
    action = next(e for e in markers if e["source"] == "Creator")
    assert (
        created["sim_time"] == action["sim_time"]
        and created["frame_seq"] < action["frame_seq"]
    )
    seek = lambda e: client.get(
        p + "/recording/frame",
        headers=h,
        params={"at": e["at"], "frame_seq": e["frame_seq"]},
    ).json()["state"]["agents"][0]
    assert seek(created)["position"] != seek(action)["position"]
    fork = client.post(
        p + "/branches", headers=h, json={"at": at, "name": "分支", "rule": "改变条件"}
    )
    assert fork.status_code == 201, fork.text
    s = client.get("/api/worlds/" + fork.json()["id"] + "/runtime", headers=h).json()
    assert s["state"]["rule"] == "改变条件" and s["world"]["status"] == "PAUSED"
    assert get()["state"].get("rule") != "改变条件"
