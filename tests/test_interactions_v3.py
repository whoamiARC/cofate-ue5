from backend.interactions import arrive, free, inventory, occupy, progress
from backend.life import snapshot


def test_shared_seat_reservation_path_and_arrival():
    a, b = snapshot()["agents"][:2]
    objects = inventory()
    a["activity"] = {"kind": "drinking"}
    assert occupy(a, objects, 0, 0, 1)
    assert not free(objects, "Computer0", b["id"])
    assert not progress(a, 0.1)
    assert progress(a, 50)
    arrive(a, objects)
    assert (
        a["action"] == "drinking"
        and objects["WaterBottle0"]["interaction_state"] == "in_use"
    )
    assert objects["Computer1"]["occupancy"] is None
    assert objects["Chair0"]["interaction_state"] == "in_use"
    assert objects["Computer0"]["interaction_state"] == "reserved"


def test_all_approaches_are_collision_free():
    import math

    from backend.interactions import navigation, route

    nav = navigation()
    positions = [v["approach"] for v in nav["interactions"].values()]
    for a in positions:
        for b in positions:
            path = route(a, b)
            for u, v in zip(path, path[1:]):
                for i in range(31):
                    x, z = [u[j] + (v[j] - u[j]) * i / 30 for j in range(2)]
                    for left, back, right, front in nav["obstacles"].values():
                        dx = max(left - x, 0, x - right)
                        dz = max(back - z, 0, z - front)
                        assert math.hypot(dx, dz) >= nav["actorRadius"] - 0.001, (x, z)
