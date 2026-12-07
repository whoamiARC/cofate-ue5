import json
from uuid import uuid4

from sqlalchemy import text

from .clock import advance as advance
from .clock import instant


def save(db, wid, state):
    db.execute(
        text("""UPDATE world_runtime SET state=CAST(:s AS jsonb),revision=revision+1,
        lease_id=NULL,lease_until=NULL WHERE world_id=:w"""),
        {"s": json.dumps(state), "w": wid},
    )


def log(db, wid, event):
    if not event.get("sim_time"):
        event["sim_time"] = instant(db, wid).timestamp()
    from .clock import stamp

    event["at"] = stamp(event["sim_time"]).isoformat()
    event["sim_timestamp"] = event["at"]
    event["simulation_id"] = str(wid)
    event["event_id"] = event["id"]
    event["agent_id"] = event.get("actor")
    event.setdefault(
        "event_type",
        "dialogue"
        if event.get("speech")
        else "agent_action"
        if event.get("actor")
        else "world_event",
    )
    db.execute(
        text(
            "INSERT INTO world_events(id,world_id,payload) VALUES(:id,:w,CAST(:p AS jsonb)) ON CONFLICT DO NOTHING"
        ),
        {"id": event["id"], "w": wid, "p": json.dumps(event)},
    )


def record(db, wid, message, source, now, **details):
    event = {
        "id": str(uuid4()),
        "source": source,
        "sim_time": now.timestamp(),
        **details,
        "text": message,
        "at": now.isoformat(),
        "speech": "",
    }
    log(db, wid, event)
    return event
