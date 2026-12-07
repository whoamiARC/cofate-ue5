"""Server-authoritative dormitory snapshot and validated actions."""

from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


Outfit = Literal[
    "auto", "blazer", "hoodie", "field", "cardigan", "apron", "scholar", "rider"
]


class Resident(Strict):
    outfit: Outfit = "auto"
    name: str = Field(min_length=1, max_length=30)
    personality: str = Field(min_length=1, max_length=300)
    goal: str = Field(min_length=1, max_length=300)
    appearance: int = Field(ge=0, le=7)


DEFAULTS = [
    dict(
        name="张明", personality="外向，喜欢社交", goal="了解新室友的兴趣", appearance=0
    ),
    dict(
        name="李阳",
        personality="内向、理性，喜欢学习",
        goal="安排一段专注的学习时间",
        appearance=4,
    ),
    dict(
        name="王浩", personality="幽默、活跃", goal="找到大家都喜欢的活动", appearance=2
    ),
    dict(
        name="陈宇",
        personality="敏感，注重公平",
        goal="和室友商量公共空间的使用",
        appearance=5,
    ),
]
# Each position is inside the clear central aisle. Navigation is server validated.
SPOTS = {
    "northwest": [-1.3, -1.15],
    "northeast": [1.3, -1.15],
    "southwest": [-1.3, 1.15],
    "southeast": [1.3, 1.15],
    "center": [0, 0],
}
SEATS = [[-3.65, -0.87], [3.65, -0.87], [-3.65, 1.83], [3.65, 1.83]]
ACTIONS = Literal[
    "idle", "walk_to", "sit_down", "lie_down", "stand_up", "turn_to", "talk", "listen", "smile"
]


class Intent(Strict):
    action: ACTIONS
    target: str = Field(default="", max_length=40)
    speech: str = Field(default="", max_length=360)
    emotion: str = Field(default="平静", min_length=1, max_length=24)
    plan: str = Field(default="观察宿舍", min_length=1, max_length=180)

    @model_validator(mode="after")
    def coherent(self):
        if bool(self.speech) != (self.action == "talk"):
            raise ValueError("只有说话动作可包含非空台词")
        return self


def new_agent(profile, index):
    return {
        **profile,
        "id": str(uuid4()),
        "identity": "大学宿舍学生",
        "emotion": "平静",
        "plan": profile["goal"],
        "action": "idle",
        "position": list(SPOTS.values())[index],
        "heading": 0,
        "memory": [],
        "relations": {},
        "speech": "",
        "speaker_time": None,
        "action_id": str(uuid4()),
        "next_turn": 0,
    }


def snapshot(profiles=None, rule=""):
    return {
        "agents": [
            new_agent(p, i)
            for i, p in enumerate(DEFAULTS if profiles is None else profiles)
        ],
        "rule": rule,
        "cursor": 0,
        "ai_error": "",
        "tick": 0,
        "priority": None,
    }


def remember(agent, item):
    if any(m["id"] == item["id"] for m in agent["memory"]):
        return
    agent["memory"] = (agent["memory"] + [item])[-32:]
    agent.setdefault("consolidate", []).append(item)


def execute(state, actor_id, intent, source, now, *, destinations=None):
    import math

    from .speech import speech_duration

    agents = {a["id"]: a for a in state["agents"]}
    a = agents[actor_id]
    other = agents.get(intent.target)
    if intent.action in ("talk", "listen", "turn_to") and (not other or other is a):
        raise ValueError("请选择另一位在场人物")
    destinations = SPOTS if destinations is None else destinations
    if intent.action == "walk_to" and intent.target not in destinations:
        raise ValueError("目的地不在可行走区域")
    point = (
        destinations.get(intent.target)
        if intent.action == "walk_to"
        else (other["position"] if other else None)
    )
    if point is not None:
        a["heading"] = math.atan2(
            point[0] - a["position"][0], point[1] - a["position"][1]
        )
    if intent.action == "walk_to":
        a["position"] = point.copy()
    slot = list(agents).index(actor_id)
    if intent.action == "sit_down":
        a["position"] = SEATS[slot % len(SEATS)].copy()
        a["heading"] = math.pi
    elif a["position"] in SEATS:
        a["position"] = list(SPOTS.values())[slot % 4].copy()
    a.update(
        action=intent.action,
        action_id=str(uuid4()),
        emotion=intent.emotion,
        plan=intent.plan,
        speech=intent.speech,
        speaker_time=now.isoformat() if intent.speech else None,
        speech_duration=speech_duration(intent.speech) if intent.speech else None,
    )
    verbs = {
        "idle": "站立",
        "walk_to": "移动",
        "sit_down": "坐下",
        "lie_down": "躺下",
        "stand_up": "起身",
        "turn_to": "转身",
        "talk": "说话",
        "listen": "倾听",
        "smile": "微笑",
    }
    content = (
        a["name"]
        + " · "
        + verbs[intent.action]
        + (" · " + other["name"] if other else "")
        + ("：" + intent.speech if intent.speech else "")
    )
    event = {
        "id": a["action_id"],
        "source": source,
        "actor": actor_id,
        "target": intent.target,
        "action": intent.action,
        "text": content,
        "speech": intent.speech,
        "speech_duration": a["speech_duration"],
        "sim_time": now.timestamp(),
        "at": now.isoformat(),
    }
    remember(a, event)
    if other and intent.action == "talk":
        remember(other, event)
        other["action"] = "listen"
        other["action_id"] = str(uuid4())
        rel = a["relations"].setdefault(
            other["id"], {"familiarity": 0, "last_event": ""}
        )
        rel.update(familiarity=min(100, rel["familiarity"] + 2), last_event=event["id"])
        reverse = other["relations"].setdefault(
            actor_id, {"familiarity": 0, "last_event": ""}
        )
        reverse.update(
            familiarity=min(100, reverse["familiarity"] + 1), last_event=event["id"]
        )
        state["priority"] = other["id"]
    return event


def timestamp():
    return datetime.now(timezone.utc)
