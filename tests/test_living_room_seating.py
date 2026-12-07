import math

from backend.catalog import asset, build_state, scene_nav
from backend.interactions import arrive, occupy, reserve_seat
from backend.living_world import prepare_furniture
from backend.physics_v6 import NavigationMesh, advance_agents
from backend.unreal_bridge import add_furniture_contacts


def family():
    profiles = [
        dict(name=str(i), personality="耐心", goal="一起生活", appearance=i)
        for i in range(4)
    ]
    return build_state(asset("scene", "family-living-room"), profiles, "")


def test_lounge_rest_and_phone_use_distinct_seats_and_clear_transfer_points():
    state = family()
    objects = prepare_furniture(state)
    nav = scene_nav(state["asset_id"])
    mesh = NavigationMesh(nav)
    actors = state["agents"]
    for i, a in enumerate(actors[:2]):
        a.update(position=[-2.95 + i, 2.64], activity={"kind": ["resting", "phone"][i]})
        assert occupy(a, objects, i, 0, 1)
        points = mesh.route(a["position"], a["travel"]["to"])
        assert points and all(mesh.clear(p, q) for p, q in zip(points, points[1:]))
    advance_agents(actors, 8, nav)
    for a in actors[:2]:
        assert "travel" not in a
        arrive(a, objects)
        assert a["posture"] == "seated" and a["heading"] == 0
        assert a["position"][1] > a["seat"][2]
    first, second = actors[:2]
    assert first["action"] == "sit" and second["action"] == "using_phone"
    assert math.dist(first["seat"], second["seat"]) > 0.75
    assert reserve_seat(objects, actors[2], actors)["resource"].startswith("lounge_6")
    # All shelf approaches, including shelves against the back wall, are outside the solid.
    shelf = nav["interactions"]["bookshelf_1"]
    assert shelf["dock"][1] - shelf["collision_shape"]["max"][2] >= 0.54
    path = mesh.route(first["position"], shelf["dock"])
    assert path and all(mesh.clear(p, q) for p, q in zip(path, path[1:]))


def test_legacy_resting_and_manual_sitting_are_rebound_on_load():
    state = family()
    state["scene_model"] = "/assets/v6/family-living-room.glb"
    a, b = state["agents"][:2]
    a.update(
        position=[-3, 1.68],
        action="lying",
        posture="seated",
        activity={"location": "lounge_4", "kind": "resting"},
    )
    b.update(position=[3.65, -0.87], action="sit_down")
    state.update(
        furniture_version=2,
        objects={
            "lounge_4": {
                "interaction_anchor": [-3, 1.68],
                "approach": [-3, 2.5],
                "occupancy": a["id"],
                "interaction_state": "in_use",
            }
        },
    )
    prepare_furniture(state)
    for actor in (a, b):
        assert actor["action"] == "sit" and actor["posture"] == "seated"
        assert actor["heading"] == 0
        assert actor["seat"][1] == 0.4
    assert a["seat"] != b["seat"]


def test_older_compact_dorm_snapshot_gains_four_bed_reservations():
    state = build_state(asset("scene", "compact-loft-dorm"), [
        dict(name="学生", personality="耐心", goal="住好宿舍", appearance=0),
    ], "")
    objects = prepare_furniture(state)
    state.update(furniture_version=3, objects={
        key: obj for key, obj in objects.items() if obj.get("posture") != "reclined"
    })
    upgraded = prepare_furniture(state)
    beds = [obj for obj in upgraded.values() if obj.get("posture") == "reclined"]
    assert len(beds) == 4
    assert all(obj["bed"][1] == 1.892 and obj["occupancy"] is None for obj in beds)


def test_compact_dorm_projects_keyboard_and_book_from_the_assigned_furniture():
    nav = scene_nav("compact-loft-dorm")
    actors = []
    for name, action in (("loft_1", "typing"), ("loft_2", "reading")):
        contact = nav["interactions"][name]
        actors.append({"position": contact["dock"], "seat": contact["seat"],
                       "posture": "seated", "action": action})
    frame = add_furniture_contacts({"asset_id": "compact-loft-dorm", "agents": actors})
    assert frame["agents"][0]["hand_contact"] == nav["interactions"]["loft_1"]["keyboard"]
    assert frame["agents"][1]["hand_contact"] == nav["interactions"]["loft_2"]["book"]


def test_compact_dorm_meals_use_real_desk_seats():
    profiles = [dict(name="学生", personality="耐心", goal="住好宿舍", appearance=0)]
    state = build_state(asset("scene", "compact-loft-dorm"), profiles, "")
    objects = prepare_furniture(state)
    actor = state["agents"][0]
    for activity in ("eating", "drinking"):
        actor["activity"] = {"kind": activity}
        assert occupy(actor, objects, 0, 0, 1)
        desk = objects[actor["activity"]["location"]]
        assert desk["keyboard"] and desk["seat"]
        arrive(actor, objects)
        assert actor["action"] == activity and actor["posture"] == "seated"
