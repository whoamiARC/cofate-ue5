from datetime import datetime, timezone

from backend import reasoning
from backend.daily import BehaviorDecisionEngine, DailyLifeEngine
from backend.experience import MemoryEngine
from backend.life import snapshot
from backend.living_world import apply_turn, checkpoint
from backend.social import ConversationOrchestrator as Conversations
from backend.social import EmotionEngine, SocialIntent, SocialInteractionEngine

NOW = 1780801200
STAMP = datetime.fromtimestamp(NOW, timezone.utc)


def world():
    s = snapshot()
    checkpoint(s, NOW, 1, STAMP)
    checkpoint(s, NOW + 15, 1, STAMP)
    return s


def test_idle_worker_drives_different_occupied_furniture_and_life():
    s = world()
    for time in range(30, 3630, 10):
        events = checkpoint(s, NOW + time, 1, STAMP)
        assert all(e["source"] == "生活引擎" for e in events)
    assert all(len(set(a["recent_activities"])) > 1 for a in s["agents"])
    for a in s["agents"]:
        assert all(0 <= v <= 100 for v in a["needs"].values())
        assert a["next_decision"] >= a["life_at"] or a.get("travel")
        assert any(o["occupancy"] == a["id"] for o in s["objects"].values())


def test_an_invitation_can_replace_both_independent_plans():
    s = world()
    a = Conversations.select(s, NOW + 20)
    c = s["conversation"]
    b = next(x for x in s["agents"] if x["id"] == c["participants"][1])
    e = apply_turn(
        s,
        a,
        SocialIntent(
            act="invite", invitation="eating", target=b["id"], speech="一起吃饭？"
        ),
        NOW + 20,
        STAMP,
    )
    assert a["activity"]["status"] == "interrupted"
    apply_turn(
        s, b, SocialIntent(act="accept", target=a["id"], speech="好。"), NOW + 30, STAMP
    )
    checkpoint(s, NOW + 45, 1, STAMP)
    assert a["activity"]["kind"] == b["activity"]["kind"] == "eating"
    assert a["activity"]["location"] != b["activity"]["location"]
    assert c["status"] == "ended"
    assert "eating" not in SocialInteractionEngine.available_invitations(
        a, b["id"], NOW + 100
    )
    assert "eating" not in SocialInteractionEngine.available_invitations(
        b, a["id"], NOW + 100
    )
    assert "studying" in SocialInteractionEngine.available_invitations(
        b, a["id"], NOW + 100
    )
    assert "eating" in SocialInteractionEngine.available_invitations(
        b, a["id"], NOW + 7300
    )
    for p in (a, b):
        MemoryEngine.consolidate(p)
        assert e["id"] in [m["id"] for m in p["episodes"]]


def test_silent_end_and_resume_preempted_activity():
    s = world()
    a = Conversations.select(s, NOW + 20)
    c = s["conversation"]
    b = next(x for x in s["agents"] if x["id"] == c["participants"][1])
    old = b["activity"]["kind"]
    apply_turn(
        s,
        a,
        SocialIntent(act="ask", target=b["id"], speech="有空吗？"),
        NOW + 20,
        STAMP,
    )
    apply_turn(s, b, SocialIntent(act="silent", target=a["id"]), NOW + 27, STAMP)
    assert c["status"] == "ended"
    checkpoint(s, NOW + 28, 1, STAMP)
    checkpoint(s, NOW + 45, 1, STAMP)
    assert b["activity"]["kind"] == old and b["activity"]["status"] == "active"


def test_affect_and_environment_change_real_utility():
    s = world()
    a = s["agents"][1]
    a["needs"].update(energy=55, stress=70)
    neutral = BehaviorDecisionEngine.choose(a, NOW)[0]
    EmotionEngine.appraise(a, "disagree", NOW, "observed")
    assert (
        a["mood"]["cause"] == "observed"
        and BehaviorDecisionEngine.choose(a, NOW)[0] == "resting"
    )
    assert neutral != "resting"
    import copy

    a["activity"].update(kind="studying", status="active", ends=NOW + 500)
    quiet = copy.deepcopy(a)
    DailyLifeEngine.integrate(a, NOW + 90, noise=2)
    DailyLifeEngine.integrate(quiet, NOW + 90, noise=0)
    assert (
        a["needs"]["focus"] < quiet["needs"]["focus"]
        and a["needs"]["stress"] > quiet["needs"]["stress"]
    )


def test_only_witnesses_can_interrupt_or_recall():
    s = world()
    a, b, near, away = s["agents"]
    s["priority"] = None
    for p in s["agents"]:
        p["activity"]["kind"] = "reading"
    a["position"] = [0, 0]
    b["position"] = [1, 0]
    near["position"] = [0, 1]
    away["position"] = [-4, 3]
    a["needs"]["social_need"] = 100
    selected = Conversations.select(s, NOW + 30)
    assert selected is a
    c = s["conversation"]
    c["participants"] = [a["id"], b["id"]]
    first = apply_turn(
        s,
        a,
        SocialIntent(act="joke", target=b["id"], speech="开个玩笑"),
        NOW + 31,
        STAMP,
    )
    second = apply_turn(
        s, b, SocialIntent(act="reply", target=a["id"], speech="嗯？"), NOW + 38, STAMP
    )
    assert near["id"] in second["audience"] and away["id"] not in second["audience"]
    assert not any(m["id"] == first["id"] for m in away["memory"])
    assert Conversations.select(s, NOW + 46) is near
    interjection = apply_turn(
        s,
        near,
        SocialIntent(act="ask", target=a["id"], speech="你们刚说的是哪件事？"),
        NOW + 46,
        STAMP,
    )
    assert interjection["interjects_after"] == second["id"]
    assert b["action"] == "listen" and b["gaze_target"] == near["id"]


def test_provider_uses_bounded_private_point_of_view(monkeypatch):
    s = world()
    a = Conversations.select(s, NOW + 20)
    c = s["conversation"]
    hidden = next(p for p in s["agents"] if p is not a)
    hidden["memory"].append({"id": "x", "text": "hidden-private-phrase"})
    c["turn_history"].append(
        {
            "actor": "other",
            "target": "other",
            "act": "reply",
            "speech": "unheard-line",
            "audience": [],
        }
    )
    calls = []

    def stream(request):
        import json

        ctx = json.loads(request["messages"][1]["content"])
        assert "hidden-private-phrase" not in str(ctx) and "unheard-line" not in str(
            ctx
        )
        calls.append(request["stream"])
        return (
            "{}"
            if len(calls) == 1
            else json.dumps(
                {"act": "silent", "target": ctx["allowed_targets"][0], "speech": ""}
            )
        )

    monkeypatch.setattr(reasoning, "stream_json", stream)
    assert reasoning.reason(a, s).act == "silent" and calls == [True, True]
