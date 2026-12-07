"""Consolidation is queued in the same checkpoint as the observed event."""

from datetime import datetime

from .daily import ZONE, clamp
from .life import remember


class RelationshipEngine:
    @staticmethod
    def apply(a, other, event, received):
        rel = a["relations"].setdefault(other["id"], {})
        for k, v in {
            "affinity": 50,
            "trust": 45,
            "respect": 50,
            "familiarity": 0,
            "tension": 0,
            "closeness": 10,
        }.items():
            rel.setdefault(k, v)
        if rel.get("last_event") == event["id"]:
            return
        act = event.get("act", "reply")
        valence = {
            "help": 1.5,
            "tease": -1.2,
            "complain": -0.3,
            "decline": -0.5,
            "accept": 1.2,
            "disagree": -0.9 * (1.4 - a["traits"]["agreeableness"] * 0.008),
            "invite": 0.7,
            "joke": -0.7
            if a["mood"]["kind"] == "frustrated"
            else 0.3 + a["traits"]["humor"] * 0.008,
        }.get(act, 0.3)
        sensitivity = (
            (1.3 - a["traits"]["emotional_stability"] * 0.006) if received else 0.45
        )
        deltas = {
            "familiarity": 1.5 if received else 0.9,
            "affinity": valence * sensitivity,
            "trust": {"help": 1.25, "tease": -0.55, "accept": 0.65}.get(act, 0.1),
            "respect": 0.3 if act in ("decline", "accept", "share") else 0.08,
            "tension": -valence * sensitivity,
            "closeness": valence * (0.5 + a["traits"]["empathy"] * 0.006),
        }
        for k, v in deltas.items():
            rel[k] = clamp(rel[k] + v)
        rel["last_event"] = event["id"]


class MemoryEngine:
    @staticmethod
    def observe(a, event):
        if any(m["id"] == event["id"] for m in a["memory"]):
            return
        remember(a, event)

    @staticmethod
    def consolidate(a):
        pending = a.get("consolidate", [])
        if not pending:
            return
        episodes = a.setdefault("episodes", [])
        facts = a.setdefault("semantic", {})
        partners = a.setdefault("relationship_memory", {})
        journal = a.setdefault("daily_journal", {})
        statements = a.setdefault("observed_preferences", [])
        for event in pending[:8]:
            kind = event.get("act") or event.get("action", "message")
            importance = (
                3
                if kind in ("decline", "accept", "invite", "disagree", "help", "tease")
                else 2
                if event.get("speech")
                else 1
            )
            episodes.append(
                {
                    "id": event["id"],
                    "at": event["at"],
                    "text": event["text"],
                    "importance": importance,
                    "kind": kind,
                }
            )
            fact = facts.setdefault(kind, {"count": 0})
            fact.update(
                count=fact["count"] + 1,
                last=event["id"],
                last_at=event["at"],
                example=event["text"][:150],
            )
            partner = (
                event.get("target")
                if event.get("actor") == a["id"]
                else event.get("actor")
            )
            if partner:
                partners[partner] = (partners.get(partner, []) + [event["id"]])[-8:]
            when = (
                datetime.fromtimestamp(event["sim_time"], ZONE)
                if event.get("sim_time") is not None
                else datetime.fromisoformat(event["at"]).astimezone(ZONE)
            )
            day = journal.setdefault(
                when.date().isoformat(),
                {"activities": {}, "interactions": {}, "significant": []},
            )
            if event.get("speech") and partner:
                day["interactions"][partner] = day["interactions"].get(partner, 0) + 1
                if any(
                    w in event["speech"]
                    for w in ("喜欢", "更爱", "不想", "习惯", "感兴趣")
                ):
                    statements.append(
                        {
                            "id": event["id"],
                            "speaker": event.get("actor", "participant"),
                            "quote": event["speech"][:120],
                        }
                    )
            else:
                day["activities"][kind] = day["activities"].get(kind, 0) + 1
            if importance == 3:
                day["significant"] = (day["significant"] + [event["text"][:100]])[-3:]
        a["daily_journal"] = {d: journal[d] for d in sorted(journal)[-14:]}
        a["observed_preferences"] = statements[-16:]
        a["episodes"] = sorted(episodes, key=lambda e: (e["importance"], e["at"]))[-64:]
        a["consolidate"] = pending[8:]

    @staticmethod
    def recall(a, people):
        relevant = set(
            eid for p in people for eid in a.get("relationship_memory", {}).get(p, [])
        )
        ranked = sorted(
            a.get("episodes", []),
            key=lambda e: (e["id"] in relevant, e["importance"], e["at"]),
            reverse=True,
        )
        working = [
            {
                k: m[k]
                for k in ("id", "source", "actor", "target", "speech", "text", "at")
                if k in m
            }
            for m in a["memory"][-4:]
        ]
        return {
            "working": working,
            "episodes": ranked[:4],
            "previous_days": list(a.get("daily_journal", {}).items())[-2:],
            "observed_preferences": [
                p["quote"]
                for p in a.get("observed_preferences", [])
                if p["speaker"] in people
            ][-3:],
            "semantic": sorted(
                a.get("semantic", {}).values(), key=lambda e: e["last_at"], reverse=True
            )[:3],
        }
