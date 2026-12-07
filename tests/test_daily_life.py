from datetime import datetime

from backend.daily import DailyLifeEngine, DailyScheduleEngine, ZONE
from backend.life import snapshot


def test_independent_choices_and_activity_effects():
    agents = snapshot()["agents"]
    now = 1780801200
    for i, a in enumerate(agents):
        DailyLifeEngine.hydrate(a, i, now)
        DailyLifeEngine.transition(a, now)
    assert len({a["activity"]["kind"] for a in agents}) >= 3
    for a in agents:
        a["activity"]["kind"] = "studying"
        DailyLifeEngine.integrate(a, now + 300)
    assert agents[0]["needs"]["energy"] < 80
    assert agents[0]["needs"]["social_need"] > agents[1]["needs"]["social_need"]
    agents[1]["needs"]["thirst"] = 92
    DailyLifeEngine.transition(agents[1], now + 301)
    assert agents[1]["activity"]["kind"] == "drinking"
    assert agents[1]["previous_activity"]["status"] == "interrupted"
    DailyLifeEngine.integrate(agents[1], now + 361)
    assert agents[1]["needs"]["thirst"] < 92


def test_bedtime_waits_for_morning_and_recovers_energy():
    resident = snapshot()["agents"][0]
    bedtime = datetime(2026, 12, 5, 23, 58, tzinfo=ZONE).timestamp()
    DailyLifeEngine.hydrate(resident, 0, bedtime)
    resident["needs"].update(energy=39, sleepiness=76)
    event = DailyLifeEngine.transition(resident, bedtime)
    wake = DailyScheduleEngine.wake_time(resident, bedtime)

    assert event["action"] == "sleeping"
    assert resident["activity"]["ends"] == wake
    assert wake - bedtime > 6 * 3600
    assert DailyLifeEngine.transition(resident, bedtime + 3600) is None
    DailyLifeEngine.integrate(resident, wake - 3600)
    assert resident["needs"]["energy"] > 91
    assert resident["needs"]["sleepiness"] < 20
    assert DailyLifeEngine.transition(resident, wake)["action"] == "washing"


def test_night_shift_without_bed_uses_available_activities():
    resident = snapshot()["agents"][0]
    midnight = datetime(2026, 12, 6, tzinfo=ZONE).timestamp()
    DailyLifeEngine.hydrate(resident, 0, midnight)
    event = DailyLifeEngine.transition(resident, midnight, lambda kind: kind != "sleeping")
    assert event["action"] != "sleeping"
