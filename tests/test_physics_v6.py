import itertools
import math

import pytest

from backend.interactions import navigation
from backend.physics_v6 import STEP, NavigationMesh, advance_agents


def actor(i, p, q=None):
    a = {"id": i, "position": list(p)}
    if q is not None:
        a["travel"] = {"start": 0.0, "to": list(q)}
    return a


def test_motion_preview_matches_worker_without_committing():
    from copy import deepcopy

    from backend.scene_runtime import motion_preview

    agents = [actor("a", [-1, 0], [1, 0]), actor("b", [1, 0], [-1, 0])]
    state = {"agents": agents}
    before = deepcopy(state)
    preview = motion_preview(state, 30)
    assert state == before
    advance_agents(agents, 12)
    for a in agents:
        assert preview[a["id"]] == a["travel_trace"]


@pytest.fixture(scope="module")
def mesh():
    return NavigationMesh(navigation())


def test_floor_and_furniture_sweeps(mesh):
    assert not mesh.clear([0, 0], [0, 4.4])
    assert not mesh.clear([0, 0], [6, 0])
    assert not mesh.clear([-4, 2.52], [-2, 2.52])
    assert not mesh.clear([-4.0, -1.5], [-2, -1.5])
    assert not mesh.route([0, 0], [0, 5])
    assert not mesh.route([0, 0], [-4.0, -1.5])


def test_all_pairs_of_as_built_approaches_reachable(mesh):
    anchors = {tuple(v["approach"]) for v in navigation()["interactions"].values()}
    for a, b in itertools.product(anchors, repeat=2):
        path = mesh.route(a, b)
        assert path and path[0] == list(a) and path[-1] == list(b)
        assert all(mesh.clear(u, v) for u, v in zip(path, path[1:]))


def test_head_on_crossing(mesh):
    agents = [actor("a", [-1.6, 0], [1.6, 0]), actor("b", [1.6, 0], [-1.6, 0])]
    for i in range(300):
        advance_agents(agents, (i + 1) * STEP)
        assert math.dist(*(a["position"] for a in agents)) >= mesh.radius * 2
    assert all("travel" not in a for a in agents)
    assert agents[0]["position"] == [1.6, 0] and agents[1]["position"] == [-1.6, 0]


def test_crossing_a_long_frame_matches_sixty_hz_and_restored_snapshot():
    import json

    slow = [actor("a", [-2.7, 1.77], [2.7, -0.87])]
    fast = json.loads(json.dumps(slow))
    advance_agents(fast, 1.5)
    fast = json.loads(json.dumps(fast))
    advance_agents(fast, 60)
    for i in range(3600):
        advance_agents(slow, (i + 1) / 60)
    assert fast[0]["position"] == slow[0]["position"] == [2.7, -0.87]
    assert "travel" not in slow[0] and "travel" not in fast[0]


def test_exiting_seat_and_entering_assigned_bed(mesh):
    chair, bed = (navigation()["interactions"][k] for k in ("Chair_1", "Bed_4"))
    path = mesh.route(chair["dock"], bed["dock"])
    assert path[:2] == [chair["dock"], chair["approach"]]
    assert path[-2:] == [bed["approach"], bed["dock"]]
    assert all(mesh.clear(a, b) for a, b in zip(path[1:-1], path[2:-1]))
    a = actor("one", chair["dock"], bed["dock"])
    advance_agents([a], 60)
    assert "travel" not in a and a["position"] == bed["dock"]


def test_stationary_resident_blocks_same_seat_without_overlap(mesh):
    occupied = actor("one", [0, 0])
    walker = actor("two", [-1, 0], [0, 0])
    for i in range(90):
        advance_agents([occupied, walker], (i + 1) * STEP)
        assert math.dist(walker["position"], occupied["position"]) >= mesh.radius * 2
    assert "travel" in walker
    advance_agents([occupied, walker], 12)
    assert walker["travel"]["blocked"] == "no_route"
    assert math.dist(walker["position"], occupied["position"]) >= mesh.radius * 2
