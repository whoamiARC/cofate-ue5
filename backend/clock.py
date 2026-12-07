"""World time is projected from a PostgreSQL anchor inside each transaction."""

from datetime import datetime, timezone

from sqlalchemy import text

ACTIVE_INTERVAL = """(CASE WHEN w.status='RUNNING' THEN
    greatest(now()-r.clock_anchor,interval '0 seconds') ELSE interval '0 seconds' END)"""
SIM_INSTANT = f"w.simulated_at + {ACTIVE_INTERVAL} * w.time_scale"
SIM_TIME = f"extract(epoch FROM ({SIM_INSTANT}))"


def instant(db, wid):
    return db.scalar(
        text(
            f"SELECT {SIM_INSTANT} FROM worlds w JOIN world_runtime r ON r.world_id=w.id WHERE w.id=:w"
        ),
        {"w": wid},
    )


def stamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc)


def timings(db, wid):
    return db.execute(
        text(f"""SELECT w.id AS world_id, {SIM_INSTANT} AS sim_time,
                 w.simulated_at AS sim_clock_anchor, r.clock_anchor AS wall_clock_anchor,
                 now() AS wall_time, r.active_wall_seconds + extract(epoch FROM {ACTIVE_INTERVAL}) AS active_wall_seconds,
                 w.time_scale, w.status AS simulation_status, w.status <> 'RUNNING' AS is_paused
          FROM worlds w JOIN world_runtime r ON r.world_id=w.id WHERE w.id=:w"""),
        {"w": wid},
    ).mappings().one()


def advance(db, wid):
    db.execute(
        text(f"""UPDATE worlds w SET simulated_at={SIM_INSTANT} FROM world_runtime r
        WHERE r.world_id=w.id AND w.id=:w"""),
        {"w": wid},
    )
    db.execute(
        text(f"""UPDATE world_runtime r SET
            active_wall_seconds=r.active_wall_seconds + extract(epoch FROM {ACTIVE_INTERVAL}),
            clock_anchor=greatest(now(),r.clock_anchor)
            FROM worlds w WHERE r.world_id=w.id AND r.world_id=:w"""),
        {"w": wid},
    )
