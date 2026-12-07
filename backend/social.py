"""Private appraisal, invitations and bounded, interruptible conversations."""

import math
from typing import Literal
from uuid import uuid4

from pydantic import Field, model_validator

from .daily import clamp
from .life import Strict
from .speech import dialogue_phrase, speech_duration
from .construction import BuildKind, start_project, validate_turn

EMOTIONS = {
    "happy": "开心",
    "sad": "难过",
    "angry": "生气",
    "anxious": "焦虑",
    "relaxed": "放松",
    "bored": "无聊",
    "curious": "好奇",
    "embarrassed": "尴尬",
    "surprised": "惊讶",
    "frustrated": "烦躁",
    "excited": "兴奋",
    "lonely": "孤独",
    "neutral": "平静",
}
ACTS = Literal[
    "reply",
    "ask",
    "joke",
    "share",
    "invite",
    "accept",
    "decline",
    "disagree",
    "help",
    "complain",
    "tease",
    "shift",
    "end",
    "silent",
    "propose_build",
    "accept_build",
    "decline_build",
]


class SocialIntent(Strict):
    act: ACTS
    speech: str = Field(default="", max_length=180)
    target: str = Field(max_length=40)
    topic: str = Field(default="", max_length=60)
    invitation: Literal["gaming", "studying", "eating"] | None = None
    new_goal: str = Field(default="", max_length=120)
    return_to_activity: bool = False
    build_kind: BuildKind | None = None
    plot: str | None = Field(default=None, min_length=2, max_length=4)

    @model_validator(mode="after")
    def valid(self):
        if self.act != "silent" and self.act != "end" and not self.speech:
            raise ValueError("该交流需要台词")
        if self.act == "silent" and self.speech:
            raise ValueError("沉默不带台词")
        if self.act == "invite" and self.invitation is None:
            raise ValueError("邀请必须指定活动")
        if self.act == "propose_build" and (not self.build_kind or not self.plot):
            raise ValueError("建设提议必须指定建筑和地块")
        if self.act == "propose_build" and self.return_to_activity:
            raise ValueError("提出建设提议后需要等待同伴答复")
        if self.act != "propose_build" and (self.build_kind is not None or self.plot is not None):
            raise ValueError("仅在提议建设时指定地块和建筑")
        return self


class EmotionEngine:
    @staticmethod
    def feel(a, kind, intensity, now, cause):
        a["mood"] = {
            "kind": kind,
            "intensity": clamp(intensity),
            "at": now,
            "cause": cause,
        }
        a["emotion"] = EMOTIONS[kind]

    @staticmethod
    def update(a, now):
        m = a.get("mood")
        if m:
            elapsed = max(0, now - m["at"])
            m["intensity"] = clamp(
                m["intensity"]
                - elapsed * (0.016 + a["traits"]["emotional_stability"] * 0.0003)
            )
            m["at"] = now
            if m["intensity"] > 8:
                return
        n = a["needs"]
        kind = (
            "anxious"
            if n["stress"] > 70
            else "lonely"
            if n["social_need"] > 84
            else "bored"
            if n["boredom"] > 72
            else "relaxed"
            if a.get("activity", {}).get("kind") in ("resting", "reading", "sleeping")
            else "neutral"
        )
        EmotionEngine.feel(a, kind, 16, now, "需求与当前活动")

    @staticmethod
    def appraise(a, act, now, eid, source=None):
        t = a["traits"]
        busy = a.get("activity", {}).get("kind") == "studying"
        kind = {
            "help": "happy",
            "complain": "anxious" if t["empathy"] > 70 else "curious",
            "tease": "angry" if t["emotional_stability"] < 40 else "embarrassed",
            "joke": "frustrated" if busy and t["independence"] > 70 else "happy",
            "decline": "sad" if t["emotional_stability"] < 65 else "embarrassed",
            "invite": "curious",
            "accept": "excited",
            "disagree": "angry" if t["patience"] < 50 else "frustrated",
            "ask": "curious",
            "shift": "surprised",
            "share": "relaxed",
        }.get(act, "happy")
        relation = a.get("relations", {}).get(source, {})
        if act in ("joke", "tease") and relation.get("tension", 0) > 45:
            kind = "frustrated" if busy else "anxious"
        if act == "invite" and relation.get("trust", 45) > 65:
            kind = "excited"
        if kind in ("frustrated", "angry", "sad"):
            a["needs"]["stress"] = clamp(a["needs"]["stress"] + 3)
        EmotionEngine.feel(
            a, kind, 22 + (100 - t["emotional_stability"]) * 0.38, now, eid
        )
        a["emotional_memory"] = (
            a.get("emotional_memory", [])
            + [
                {
                    "event": eid,
                    "who": source,
                    "feeling": a["emotion"],
                    "at": now,
                    "act": act,
                }
            ]
        )[-24:]


class SocialInteractionEngine:
    @staticmethod
    def available_invitations(a, target, now):
        history = a.get("invitation_after", {}).get(target, {})
        return [
            kind
            for kind in ("gaming", "studying", "eating")
            if history.get(kind, 0) <= now
        ]

    @staticmethod
    def partner(a, agents, now):
        candidates = []
        for b in agents:
            if (
                a is b
                or b.get("manual_until", 0) > now
                or a.get("cooldowns", {}).get(b["id"], 0) > now
            ):
                continue
            working = a.get("construction_site") or b.get("construction_site")
            if working and not coworkers(a, b):
                continue
            task = b.get("activity", {}).get("kind", "")
            if task == "sleeping" or b.get("travel") or max(b["needs"]["thirst"], b["needs"]["sleepiness"]) > 92:
                continue
            relation = a["relations"].get(b["id"], {})
            distance = math.dist(a["position"], b["position"])
            if distance > 18:
                continue
            score = (
                a["needs"]["social_need"] * 0.64
                + a["traits"]["sociability"] * 0.25
                + a["traits"]["assertiveness"] * 0.12
            )
            score += 4 * len(set(a["interests"]) & set(b["interests"])) - distance * 1.3
            if distance <= 4.5:
                score += 12
            if working:
                score += 14
            if a.get("activity", {}).get("kind") in ("social", "coordination"):
                score += 7
            score += (relation.get("affinity", 50) - 50) * 0.20 - relation.get(
                "tension", 0
            ) * 0.25
            if relation.get("familiarity", 0) < 10:
                score += (a["traits"]["risk_tolerance"] - 50) * 0.07
            score -= 12 if task == "studying" else 0
            score += 4 if a["mood"]["kind"] in ("excited", "curious", "lonely") else 0
            score -= 7 if a["mood"]["kind"] in ("angry", "frustrated") else 0
            if a["needs"]["stress"] > 72:
                score -= 12
            if a.get("last_partner") == b["id"]:
                score -= 9
            score += min(8, max(0, now - b.get("last_social_at", now - 80)) * .1)
            for memory in a["memory"][-4:]:
                if memory.get("actor") == b["id"] and memory.get("target") == a["id"]:
                    score += {
                        "decline": -6,
                        "disagree": -4,
                        "accept": 3,
                        "joke": 2,
                    }.get(memory.get("act"), 0)
            candidates.append((score, b["id"]))
        return max(candidates, default=(-999, None))


def coworkers(a, b):
    site = a.get("construction_site")
    return bool(
        site and site == b.get("construction_site")
        and a["action"] == b["action"] == "build"
        and math.dist(a["position"], b["position"]) <= 4.5
    )


class ConversationOrchestrator:
    @staticmethod
    def close(state, now, why):
        c = state.get("conversation")
        if not c or c["status"] != "active":
            return
        c.update(status="ended", ended=now, end_reason=why)
        state.setdefault("lifecycle_events", []).append(
            {
                "id": c["id"],
                "action": "end",
                "source": "社交系统",
                "speech": "",
                "conversation_id": c["id"],
                "sim_time": now,
                "text": "交谈结束 · " + why,
            }
        )
        wants_space = why in (
            "decline", "夜深了，回去睡觉", "紧急生活需求", "想独处，回到自己的安排", "选择沉默或结束",
        )
        for a in state["agents"]:
            if a["id"] not in c["participants"]:
                continue
            independence = a["traits"]["independence"]
            pair_wait = 26 + independence * .44 if wants_space else 12 + independence * .20
            a.setdefault("cooldowns", {}).update(
                {
                    p: now + pair_wait
                    for p in c["participants"]
                    if p != a["id"]
                }
            )
            a["social_after"] = now + (13 + independence * .31 if wants_space else 7 + independence * .12)
            a["gaze_target"] = None
            a["speech"] = ""
            if a["action"] in ("talk", "listen"):
                a["action"] = "sit" if a.get("posture") == "seated" else "idle"
            a.pop("social_override", None)
            if not a.get("construction_site"):
                a["restore_activity"] = True
        state["past_conversations"] = (
            state.get("past_conversations", [])
            + [
                {
                    "id": c["id"],
                    "topic": c["topic"],
                    "participants": c["participants"],
                    "turns": len(c["turn_history"]),
                    "reason": why,
                }
            ]
        )[-8:]

    @staticmethod
    def select(state, now, *, anticipate=False):
        agents = state["agents"]
        byid = {a["id"]: a for a in agents}
        c = state.get("conversation")
        requested = byid.get(state.get("priority")) or next(
            (a for a in agents if a.get("inbox") and not a.get("construction_site")), None
        )
        if requested and requested.get("construction_site"):
            requested = None
        if c and c["status"] == "active":
            if c.get("worksite"):
                crew = [byid.get(pid) for pid in c["participants"]]
                if len(crew) != 2 or not all(crew) or not coworkers(*crew):
                    ConversationOrchestrator.close(state, now, "工地上的交流结束")
                    return None
            interrupt = requested and (
                not c.get("inbox_id") or c["initiator"] != requested["id"]
            )
            if (
                (len(c["turn_history"]) >= 12 and now >= c["next_at"])
                or now - c["last_activity"] > 1800
                or interrupt
            ):
                ConversationOrchestrator.close(state, now, "交流结束或注意力转移")
            elif len(c["turn_history"]) < 12 and now >= (
                c.get("prefetch_at", c["next_at"]) if anticipate else c["next_at"]
            ):
                # Choose addressed listener, or an interested nearby observer with actual observation.
                hist = c["turn_history"]
                if not hist:
                    return byid[c["initiator"]]
                last = hist[-1]
                listener = byid.get(last["target"])
                if (
                    listener
                    and not c.get("worksite")
                    and len(hist) >= 3
                    and not c.get("offer")
                    and listener["needs"]["social_need"] < 35
                    and listener["traits"]["independence"] > 70
                ):
                    if now >= c["next_at"]:
                        ConversationOrchestrator.close(state, now, "想独处，回到自己的安排")
                    return None
                if (
                    len(hist) >= 2
                    and len(hist) % 3 == 2
                    and not c.get("worksite")
                    and len(c["participants"]) < len(agents)
                ):
                    possible = [
                        a
                        for a in agents
                        if a["id"] not in c["participants"]
                        and not a.get("construction_site")
                        and a["id"] in last.get("audience", [])
                        and a.get("social_after", 0) <= now
                        and a.get("manual_until", 0) <= now
                        and a["traits"]["openness"] > 55
                        and a.get("activity", {}).get("kind") != "sleeping"
                        and math.dist(a["position"], byid[last["actor"]]["position"])
                        < 4.5
                    ]
                    if possible:
                        join = max(
                            possible,
                            key=lambda a: (
                                a["needs"]["social_need"] + a["traits"]["impulsiveness"]
                            ),
                        )
                        c["participants"].append(join["id"])
                        c["joined_turn"][join["id"]] = len(hist) - 1
                        return join
                return byid.get(last["target"]) or byid.get(c["initiator"])
            else:
                return None
        pairs = []
        for a in agents:
            if a.get("travel") or max(a["needs"]["thirst"], a["needs"]["sleepiness"]) > 92:
                continue
            if a.get("activity", {}).get("kind") == "sleeping" or now < max(
                a.get("social_after", 0), a.get("manual_until", 0)
            ):
                continue
            score, b = SocialInteractionEngine.partner(a, agents, now)
            if b and score >= 41:
                idle_bonus = min(8, max(0, now - a.get("last_social_at", now - 80)) * .1)
                pairs.append((score + idle_bonus, a["id"], b))
        if requested:
            aid = requested["id"]
            bid = "participant"
        elif pairs:
            _, aid, bid = max(pairs)
        else:
            return None
        a = byid[aid]
        ids = [aid, bid]
        state["conversation"] = {
            "id": str(uuid4()),
            "participants": ids,
            "initiator": aid,
            "current_speaker": None,
            "topic": "",
            "context": state.get("rule", ""),
            "turn_history": [],
            "emotional_context": {aid: a["emotion"]},
            "start_time": now,
            "last_activity": now,
            "next_at": now,
            "status": "active",
            "joined_turn": {p: 0 for p in ids},
        }
        if requested:
            state["priority"] = None
            state["conversation"]["inbox_id"] = next(
                iter(requested.get("inbox", [])), None
            )
        elif a.get("construction_site"):
            state["conversation"]["worksite"] = a["construction_site"]
        return a

    @staticmethod
    def commit(state, a, intent, now, stamp, provider="模型"):
        c = state["conversation"]
        if intent.target not in c["participants"] or intent.target == a["id"]:
            raise ValueError("invalid conversation target")
        worksite = c.get("worksite")
        if worksite and intent.act in ("invite", "accept", "decline"):
            raise ValueError("施工中的交谈不能改约其他活动")
        offer = validate_turn(state, a, intent)
        if (
            intent.act == "invite"
            and intent.invitation
            not in SocialInteractionEngine.available_invitations(a, intent.target, now)
        ):
            raise ValueError("这项共同活动近期已经提过")
        if intent.act in ("accept", "decline") and (
            c.get("offer", {}).get("to") != a["id"]
            or c["offer"]["from"] != intent.target
        ):
            raise ValueError("no recent invitation")
        phrase = dialogue_phrase(intent.speech)
        if phrase and any(
            t["actor"] == a["id"] and dialogue_phrase(t["speech"]) == phrase
            for t in c["turn_history"][-6:]
        ):
            raise ValueError("repeated utterance")
        if c.get("inbox_id") in a.get("inbox", []):
            a["inbox"].remove(c["inbox_id"])
        if intent.act == "silent" or intent.act == "end" and not intent.speech:
            ConversationOrchestrator.close(state, now, "选择沉默或结束")
            return None
        b = next((x for x in state["agents"] if x["id"] == intent.target), None)
        for p in [a, b]:
            if (
                worksite or not p
                or not p.get("activity")
                or p["activity"]["status"] == "interrupted"
            ):
                continue
            task = p["activity"]
            task.update(
                status="interrupted",
                remaining=max(0, task["ends"] - now),
                interrupted_at=now,
            )
        event = {
            "id": str(uuid4()),
            "actor": a["id"],
            "target": intent.target,
            "act": intent.act,
            "action": "talk",
            "at": stamp.isoformat(),
            "sim_time": now,
            "source": provider,
            "conversation_id": c["id"],
            "speech": intent.speech,
            "speech_duration": speech_duration(intent.speech),
            "text": a["name"] + "：" + intent.speech,
        }
        if offer:
            event.update(build_kind=offer["kind"], plot=offer["plot"])
            if intent.act == "propose_build":
                c["building_offer"] = offer
            else:
                c.pop("building_offer", None)
        previous_turn = c["turn_history"][-1] if c["turn_history"] else None
        if (
            previous_turn
            and previous_turn["target"] != a["id"]
            and a["id"] in previous_turn.get("audience", [])
        ):
            event["interjects_after"] = previous_turn["id"]
        # In a group the previous speaker may not be the addressee of this turn.
        # Only people already in the conversation and within hearing distance orient to it.
        for listener in state["agents"]:
            if (
                listener is a
                or listener is b
                or listener["id"] not in c["participants"]
                or not listener.get("social_override")
                or math.dist(listener["position"], a["position"]) > 4.5
            ):
                continue
            listener.update(
                action="listen",
                action_id=str(uuid4()),
                speech="",
                gaze_target=a["id"],
                gesture="nodding",
            )
        c["turn_history"].append(event)
        c.update(
            current_speaker=a["id"],
            last_activity=now,
            next_at=now + event["speech_duration"] + 0.55,
            prefetch_at=now + min(0.75, event["speech_duration"] * 0.45),
            topic=intent.topic or c["topic"] or intent.speech[:32],
        )
        c["emotional_context"][a["id"]] = a["emotion"]
        a.update(
            action="build" if worksite else "talk",
            action_id=a["action_id"] if worksite else event["id"],
            speech=intent.speech,
            speaker_time=stamp.isoformat(),
            speech_duration=event["speech_duration"],
            gaze_target=intent.target,
            last_partner=intent.target,
            last_social_at=now,
            social_override=True,
            gesture={
                "joke": "laughing",
                "disagree": "shrugging",
                "ask": "gesturing",
            }.get(intent.act, "talk"),
        )
        a["needs"]["social_need"] = clamp(a["needs"]["social_need"] - 1.2)
        if b:
            b.update(
                action="build" if worksite else "listen",
                action_id=b["action_id"] if worksite else str(uuid4()),
                speech="",
                gaze_target=a["id"],
                gesture="nodding",
                social_override=True,
                last_social_at=now,
            )
            b["needs"]["social_need"] = clamp(b["needs"]["social_need"] - 0.7)
            EmotionEngine.appraise(b, intent.act, now, event["id"], a["id"])
            if (
                b.get("activity", {}).get("kind") == "studying"
                and b["traits"]["independence"] > 70
                and len(c["turn_history"]) >= 3
            ):
                c["next_at"] += 1.5
        if intent.new_goal and intent.act in ("accept", "share"):
            event["goal_change"] = {"from": a["goal"], "to": intent.new_goal}
            a["goal"] = intent.new_goal
        if intent.act == "invite":
            c["offer"] = {
                "kind": intent.invitation,
                "from": a["id"],
                "to": intent.target,
            }
        if intent.act in ("invite", "accept", "decline"):
            kind = c["offer"]["kind"]
            quiet = {"invite": 1800, "accept": 7200, "decline": 10800}[intent.act]
            for person, partner in ((a, intent.target), (b, a["id"])):
                if person:
                    person.setdefault("invitation_after", {}).setdefault(partner, {})[
                        kind
                    ] = now + quiet
        if intent.act == "accept" and c.get("offer", {}).get("to") == a["id"]:
            for p in [a, b]:
                if p:
                    p["accepted_activity"] = c["offer"]["kind"]
        if (
            intent.act in ("end", "decline", "accept", "accept_build")
            or not b
            or intent.return_to_activity
        ):
            reason = (
                "各自回到日常安排"
                if intent.return_to_activity
                else "已商定施工分工" if intent.act == "accept_build" else intent.act
            )
            ConversationOrchestrator.close(state, now, reason)
            # The last line remains readable until the next activity transition.
            a.update(speech=intent.speech, speaker_time=stamp.isoformat())
        if intent.act == "accept_build":
            start_project(state, offer, c["next_at"])
        return event
