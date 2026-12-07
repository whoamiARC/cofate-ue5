import time

from test_tenancy import client
from test_tenancy import signing as signing
from test_tenancy import tenant as tenant

from backend.clock import stamp
from backend.life import snapshot
from backend.living_world import checkpoint


def test_four_clock_rates_over_ten_real_seconds(tenant):
    owner = tenant()
    worlds = []
    for scale in [1, 10, 30, 60]:
        w = client.post(
            "/api/worlds",
            headers=owner,
            json={"name": "时钟校验", "time_scale": scale, "start_running": True},
        ).json()
        worlds.append(("/api/worlds/" + w["id"], scale))

    def read(path):
        before = time.monotonic()
        s = client.get(path + "/runtime", headers=owner).json()
        return (
            (time.monotonic() + before) / 2,
            __import__("datetime")
            .datetime.fromisoformat(s["world"]["simulated_at"])
            .timestamp(),
            s,
        )

    starts = [read(p) for p, _ in worlds]
    time.sleep(10)
    for (path, k), (wall, sim, _old) in zip(worlds, starts):
        wall2, sim2, latest = read(path)
        print(f"{k}x wall={wall2 - wall:.3f}s simulation={sim2 - sim:.3f}s")
        assert abs(sim2 - sim - (wall2 - wall) * k) < max(0.2, k * 0.2)
        state = snapshot()
        checkpoint(state, sim, k, stamp(sim))
        events = checkpoint(state, sim2, k, stamp(sim2))
        assert all(a["life_at"] == sim2 for a in state["agents"])
        assert all(e["sim_time"] == sim2 for e in events)
        assert client.post(path + "/pause", headers=owner).status_code == 200
