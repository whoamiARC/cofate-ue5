"""Daily rhythms and utility selection in simulated time, independent of model calls."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

ZONE = timezone(timedelta(hours=8))
TRAITS = "openness sociability conscientiousness agreeableness assertiveness empathy patience humor impulsiveness risk_tolerance emotional_stability independence".split()
PROFILES = [
    (
        [72, 86, 48, 72, 83, 60, 52, 68, 65, 66, 75, 40],
        "gaming",
        "爽快，用短句提议一起行动",
        ["游戏", "运动"],
    ),
    (
        [56, 24, 91, 58, 35, 61, 84, 28, 22, 25, 72, 92],
        "studying",
        "简短具体，先观察，再问细节",
        ["阅读", "课程"],
    ),
    (
        [84, 81, 43, 76, 71, 62, 45, 94, 78, 72, 73, 49],
        "phone",
        "爱接梗，有时反问，避免连续讲段子",
        ["游戏", "音乐"],
    ),
    (
        [55, 46, 84, 59, 60, 83, 56, 35, 30, 36, 38, 79],
        "tidying",
        "细心直率，关注分工与他人感受",
        ["整理", "阅读"],
    ),
]
LABELS = {
    "working": "处理项目工作",
    "coordination": "沟通项目进展",
    "survey": "现场调研",
    "gaming": "玩电脑游戏",
    "studying": "学习",
    "phone": "看手机",
    "tidying": "整理物品",
    "sleeping": "睡觉",
    "resting": "休息",
    "reading": "读书",
    "drinking": "喝水",
    "eating": "吃饭",
    "washing": "洗漱",
    "window": "望向窗外",
    "door": "到门口活动",
    "social": "找室友交流",
}
NEEDS = dict(
    hunger=32,
    thirst=40,
    energy=80,
    sleepiness=18,
    social_need=50,
    stress=25,
    boredom=30,
    hygiene=26,
    focus=72,
    comfort=66,
)
RATES = dict(
    hunger=0.19,
    thirst=0.24,
    energy=-0.075,
    sleepiness=0.094,
    social_need=0.16,
    stress=0.065,
    boredom=0.19,
    hygiene=0.085,
    focus=0.035,
    comfort=-0.065,
)
EFFECTS = {
    "working": dict(energy=-0.7, focus=-0.8, stress=0.4),
    "coordination": dict(focus=-0.3),
    "survey": dict(energy=-0.6, boredom=-0.9),
    "sleeping": dict(hunger=-0.115, thirst=-0.16, energy=0.34, sleepiness=-0.38,
                     social_need=-0.12, stress=-0.20, boredom=-0.19,
                     hygiene=-0.054, focus=0.21, comfort=0.13),
    "resting": dict(energy=2.4, stress=-2, sleepiness=-0.9, comfort=0.9),
    "eating": dict(hunger=-5, energy=0.55, comfort=0.7),
    "drinking": dict(thirst=-15, comfort=1),
    "washing": dict(hygiene=-10, comfort=2),
    "studying": dict(energy=-0.7, focus=-0.9, stress=0.45, boredom=0.2),
    "reading": dict(focus=-0.3, stress=-0.6, boredom=-1.5),
    "gaming": dict(boredom=-3, energy=-0.3, stress=-0.5),
    "phone": dict(boredom=-2, focus=-0.5),
    "tidying": dict(hygiene=-0.5, energy=-0.6, comfort=1.2, stress=-0.7),
    "window": dict(stress=-2, comfort=1.5),
    "door": dict(boredom=-1.5, energy=-0.2),
    "social": dict(boredom=-0.8),
}
DURATION = {
    "working": 900,
    "coordination": 420,
    "survey": 500,
    "drinking": 100,
    "washing": 200,
    "eating": 560,
    "sleeping": 2400,
    "studying": 780,
    "gaming": 630,
    "reading": 610,
    "resting": 430,
    "tidying": 380,
    "phone": 330,
    "social": 120,
    "door": 150,
    "window": 185,
}


def clamp(v):
    return round(max(0, min(100, v)), 4)


class PersonalityEngine:
    @staticmethod
    def initialize(a, slot):
        signature = a["personality"]
        if a.get("personality_basis") == signature:
            return
        patterns = [
            ("游戏", "组织", "外向"),
            ("学习", "理性", "内向"),
            ("玩笑", "幽默", "活跃"),
            ("整理", "公平", "敏感"),
        ]
        scores = [
            sum(2 * (w in signature) + (w in a["goal"]) for w in words)
            for words in patterns
        ]
        seed = scores.index(max(scores)) if max(scores) > 0 else slot % 4
        base, habit, voice, interests = PROFILES[seed]
        traits = dict(zip(TRAITS, base))
        for word, key, value in [
            ("内向", "sociability", 20),
            ("外向", "sociability", 88),
            ("幽默", "humor", 92),
            ("认真", "conscientiousness", 90),
            ("敏感", "emotional_stability", 32),
            ("独立", "independence", 92),
        ]:
            if word in signature:
                traits[key] = value
        a.update(
            traits=traits,
            habit=(
                "working"
                if a.get("scene_category") == "office"
                else "survey"
                if a.get("scene_category") == "city"
                else habit
            ),
            interests=([a["interests_text"]] if a.get("interests_text") else interests),
            speech_style=voice,
            personality_basis=signature,
        )


class DailyScheduleEngine:
    @staticmethod
    def preferences(a):
        traits = a["traits"]
        early = traits["conscientiousness"] >= 75
        offset = (traits["independence"] + traits["patience"]) % 31 - 15
        wake = (415 if early else 465) + offset
        bed = (1350 if early else 1405) + offset
        return [
            [wake, "washing"],
            [wake + 35, "eating"],
            [wake + 80, "working" if a.get("scene_category") == "office" or a.get("city_citizen") else "studying"],
            [720 + offset, "eating"],
            [800 + offset, "reading" if early else "resting"],
            [900 + offset, a["habit"]],
            [1080 + offset, "eating"],
            [1150 + offset, a["habit"]],
            [bed - 60, "reading" if early else "phone"],
            [bed, "sleeping"],
        ]

    @staticmethod
    def current(a, now):
        local = datetime.fromtimestamp(now, ZONE)
        minute = local.hour * 60 + local.minute
        plan = a["schedule"]
        index = next(
            (i for i in range(len(plan) - 1, -1, -1) if plan[i][0] <= minute),
            len(plan) - 1,
        )
        return plan[index][1], plan[(index + 1) % len(plan)][1]

    @staticmethod
    def wake_time(a, now):
        local = datetime.fromtimestamp(now, ZONE)
        wake = local.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(
            minutes=a["schedule"][0][0]
        )
        return (wake if wake > local else wake + timedelta(days=1)).timestamp()


class BehaviorDecisionEngine:
    @staticmethod
    def choose(a, now, available=None):
        n, t = a["needs"], a["traits"]
        scheduled, following = DailyScheduleEngine.current(a, now)
        scores = {
            "eating": n["hunger"] - 12,
            "drinking": n["thirst"] - 15,
            "sleeping": max(n["sleepiness"] - 13, 80 - n["energy"]),
            "washing": n["hygiene"] - 12,
            "resting": max(85 - n["energy"], n["stress"] - 5),
            "reading": 25 + t["independence"] * 0.16,
            "studying": 19 + t["conscientiousness"] * 0.20 + n["focus"] * 0.12,
            "phone": 20 + n["boredom"] * 0.25,
            "gaming": 16 + n["boredom"] * 0.4,
            "tidying": 14 + t["conscientiousness"] * 0.15 + (100 - n["comfort"]) * 0.25,
            "window": 14 + n["stress"] * 0.5,
            "door": 12 + n["boredom"] * 0.6,
            "social": n["social_need"] * 0.60 + t["sociability"] * 0.15 - 13,
        }
        if a.get("scene_category") in ("office", "city"):
            scores.update(
                working=42 + t["conscientiousness"] * 0.15,
                coordination=35 + t["sociability"] * 0.13,
                survey=33 + n["boredom"] * 0.15,
            )
        scores[scheduled] += {"sleeping": 150, "eating": 41, "washing": 53}.get(scheduled, 14)
        scores[a["habit"]] += 32
        if a.get("mood", {}).get("kind") in ("angry", "frustrated", "anxious"):
            scores["resting"] += 20
            scores["social"] -= 20
        if "学" in a["goal"]:
            scores["studying"] += 7
        for rec in a.get("recent_activities", [])[-3:]:
            if rec in scores:
                scores[rec] -= 12
        recent = a.get("recent_activities", [])[-2:]
        if len(recent) == 2 and recent[0] == recent[1] and recent[0] in (
            "working", "studying", "gaming", "phone", "reading", "tidying",
        ):
            scores[recent[0]] -= 26
            scores["resting"] += 10
        for need in ("eating", "washing"):
            if now - a.get("last_daily_care", {}).get(need, float("-inf")) < 55 * 60:
                scores[need] -= 70
        for learned, entry in a.get("learning", {}).items():
            if learned in scores:
                scores[learned] += entry["utility"]
        if available is not None:
            scores = {k: v for k, v in scores.items() if available(k)}
        if not scores:
            return None, following, 0
        kind = max(scores, key=scores.get)
        return kind, following, scores[kind]

    @staticmethod
    def urgent(a):
        n = a["needs"]
        return next(
            (
                act
                for key, act, limit in [
                    ("thirst", "drinking", 82),
                    ("sleepiness", "sleeping", 91),
                    ("hunger", "eating", 85),
                    ("hygiene", "washing", 90),
                ]
                if n[key] >= limit
            ),
            None,
        )


class DailyLifeEngine:
    @staticmethod
    def hydrate(a, slot, now):
        PersonalityEngine.initialize(a, slot)
        a["schedule"] = DailyScheduleEngine.preferences(a)
        if "needs" not in a:
            a["needs"] = {
                **NEEDS,
                "social_need": round(25 + 0.55 * a["traits"]["sociability"]),
                "stress": 18 + slot * 4,
                "boredom": 30 + slot * 4,
            }
        a.setdefault("next_decision", now)
        a.setdefault("life_at", now)
        a.setdefault("recent_activities", [])

    @staticmethod
    def integrate(a, now, noise=0):
        minutes = max(0, min(now - a["life_at"], 6 * 3600)) / 60
        if minutes <= 0:
            return
        task = a.get("activity", {})
        activity = task.get("kind", "resting")
        active_minutes = min(minutes, max(0, task.get("ends", now) - a["life_at"]) / 60)
        if a.get("social_override"):
            activity = "social"
            active_minutes = minutes
        if task.get("status") == "approaching":
            active_minutes = 0
        effect = EFFECTS.get(activity, {})
        for key, rate in RATES.items():
            if key == "social_need":
                rate *= 0.4 + a["traits"]["sociability"] / 70
            if key == "stress":
                rate *= 1.5 - a["traits"]["emotional_stability"] / 100
            if activity in ("studying", "reading", "sleeping"):
                if key == "focus":
                    rate -= noise * 0.35
                if key == "stress":
                    rate += noise * (1.25 - a["traits"]["patience"] * 0.009)
            a["needs"][key] = clamp(
                a["needs"][key] + minutes * rate + active_minutes * effect.get(key, 0)
            )
        a["life_at"] = now

    @staticmethod
    def transition(a, now, available=None):
        old = a.get("activity")
        urgent = BehaviorDecisionEngine.urgent(a)
        scheduled, _ = DailyScheduleEngine.current(a, now)
        night = scheduled == "sleeping" and (available is None or available("sleeping"))
        sleeping = old and old["kind"] == "sleeping" and old.get("status") != "interrupted"
        if night and sleeping:
            old["ends"] = DailyScheduleEngine.wake_time(a, now)
            old["overnight"] = True
            return None
        if night:
            urgent = next((kind for need, kind in (("thirst", "drinking"), ("hunger", "eating"))
                           if a["needs"][need] >= 94), None)
        if old and now < old["ends"] and (not night or old["kind"] in ("eating", "drinking")) and (
            not urgent or urgent == old["kind"]
        ):
            return None
        if old and old["kind"] in ("eating", "washing") and old.get("status") == "active" and now - old["started"] >= 120:
            a.setdefault("last_daily_care", {})[old["kind"]] = now
        kind, following, score = BehaviorDecisionEngine.choose(a, now, available)
        if urgent and (available is None or available(urgent)):
            kind = urgent
        if kind is None:
            return None
        status = "interrupted" if old and now < old["ends"] else "completed"
        if old:
            a["previous_activity"] = {**old, "status": status}
        a["recent_activities"] = (a["recent_activities"] + [kind])[-4:]
        duration = DURATION[kind] * (0.85 + a["traits"]["patience"] * 0.003)
        overnight = night and kind == "sleeping"
        if overnight:
            duration = DailyScheduleEngine.wake_time(a, now) - now
        a["activity"] = {
            "kind": kind,
            "started": now,
            "ends": now + duration,
            "goal": a["goal"],
            "priority": round(score, 1),
            "status": "active",
            "interruptions": ["urgent_need", "invitation", "creator"],
            "next": following,
        }
        if overnight:
            a["activity"]["overnight"] = True
        a["next_decision"] = now + min(duration, 45 + a["traits"]["patience"] * 0.25)
        a["plan"] = LABELS[kind]
        return {
            "id": str(uuid4()),
            "actor": a["id"],
            "source": "生活引擎",
            "action": kind,
            "speech": "",
            "text": a["name"] + " · " + LABELS[kind],
            "sim_time": now,
        }
