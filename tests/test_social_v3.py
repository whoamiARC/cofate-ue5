from datetime import datetime, timezone

from backend.daily import DailyLifeEngine
from backend.life import snapshot
from backend.social import ConversationOrchestrator as C
from backend.social import EmotionEngine, SocialIntent
from backend.social import SocialInteractionEngine


def prepared():
    s = snapshot()
    for i, a in enumerate(s["agents"]):
        DailyLifeEngine.hydrate(a, i, 10)
        EmotionEngine.update(a, 10)
    return s


def test_optional_turn_and_cooldown():
    s = prepared()
    a = C.select(s, 10)
    c = s["conversation"]
    b = next(p for p in s["agents"] if p["id"] == c["participants"][1])
    C.commit(
        s,
        a,
        SocialIntent(
            act="invite", invitation="gaming", target=b["id"], speech="一起玩？"
        ),
        10,
        datetime.now(timezone.utc),
    )
    assert C.select(s, 10.3) is None
    assert C.select(s, 10.6, anticipate=True) == b
    assert C.select(s, 20) == b
    C.commit(
        s,
        b,
        SocialIntent(act="decline", target=a["id"], speech="今天想休息。"),
        20,
        datetime.now(timezone.utc),
    )
    assert c["status"] == "ended" and a["cooldowns"][b["id"]] > 20
    assert a["mood"]["kind"] in ("sad", "embarrassed")
    assert len(c["participants"]) == 2 and a["restore_activity"]


def test_same_remark_depends_on_shared_history():
    s = prepared()
    a, b, c, _ = s["agents"]
    a["relations"][b["id"]] = {"tension": 60}
    EmotionEngine.appraise(a, "joke", 12, "observed", b["id"])
    EmotionEngine.appraise(c, "joke", 12, "observed", b["id"])
    assert a["mood"]["kind"] == "anxious" and c["mood"]["kind"] == "happy"
    assert a["emotional_memory"][-1]["event"] == "observed"
    assert c["emotional_memory"][-1]["feeling"] != a["emotional_memory"][-1]["feeling"]


def test_moderate_social_interest_can_start_conversation(monkeypatch):
    state = prepared()
    actor, listener = state["agents"][:2]
    def partner(person, agents, now):
        return (50, listener["id"]) if person is actor else (0, None)

    monkeypatch.setattr(SocialInteractionEngine, "partner", partner)
    assert C.select(state, 20) is actor
    C.close(state, 25, "回到自己的安排")
    assert C.select(state, 26) is None


def test_waiting_near_someone_is_an_opportunity_not_a_conversation():
    state = prepared()
    actor, listener, *others = state["agents"]
    actor.update(position=[0, 0], activity={"kind": "coordination", "status": "active", "ends": 900})
    listener.update(position=[1.4, 0], activity={"kind": "resting"})
    actor["needs"]["social_need"] = 32
    actor["traits"].update(sociability=55, assertiveness=45)
    listener["needs"]["social_need"] = 12
    for other in others:
        other["manual_until"] = 120
    DailyLifeEngine.integrate(actor, 70)
    assert actor["needs"]["social_need"] >= 32
    assert C.select(state, 70) is actor
    assert state["conversation"]["participants"] == [actor["id"], listener["id"]]


def test_a_finished_chat_frees_people_to_talk_to_others_before_repeating():
    state = prepared()
    for i, resident in enumerate(state["agents"]):
        resident.update(position=[i * 1.1, 0], activity={"kind": "resting"})
        resident["needs"]["social_need"] = 80
    speaker = C.select(state, 20)
    old_pair = set(state["conversation"]["participants"])
    assert speaker and len(old_pair) == 2
    C.close(state, 25, "各自回到日常安排")
    assert C.select(state, 26)["id"] not in old_pair
    C.close(state, 26, "各自回到日常安排")
    assert C.select(state, 44)
    assert set(state["conversation"]["participants"]) != old_pair
