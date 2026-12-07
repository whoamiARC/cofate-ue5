from test_social_v3 import prepared

from backend.experience import MemoryEngine, RelationshipEngine


def test_observation_and_direction():
    s = prepared()
    a, b, c = s["agents"][:3]
    event = {
        "id": "unique",
        "actor": a["id"],
        "target": b["id"],
        "act": "invite",
        "action": "talk",
        "speech": "hey",
        "text": "a invited b",
        "at": "2026-12-04",
    }
    for p, q in [(a, b), (b, a)]:
        MemoryEngine.observe(p, event)
        MemoryEngine.observe(p, event)
        RelationshipEngine.apply(p, q, event, p is b)
        MemoryEngine.consolidate(p)
        assert len(MemoryEngine.recall(p, [q["id"]])["episodes"]) == 1
    assert a["relations"][b["id"]]["affinity"] != b["relations"][a["id"]]["affinity"]
    assert c["memory"] == [] and not c.get("semantic")
