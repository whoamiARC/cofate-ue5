"""Per-world simulation state, durable scheduling and event history."""

import json

from alembic import op
from sqlalchemy import text

from backend.life import snapshot

revision = "0002_runtime"
down_revision = "0001_accounts"


def upgrade():
    op.execute("""
    DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='cofate_worker') THEN CREATE ROLE cofate_worker NOLOGIN; END IF; END $$;
    CREATE TABLE world_runtime (
       world_id uuid PRIMARY KEY REFERENCES worlds ON DELETE CASCADE, state jsonb NOT NULL,
       revision bigint NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
       lease_id uuid, lease_until timestamptz, clock_anchor timestamptz NOT NULL DEFAULT now(),
       last_tick timestamptz, ai_due timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX runtime_due ON world_runtime(due_at);
    CREATE TABLE world_events (
       id uuid PRIMARY KEY, world_id uuid NOT NULL REFERENCES worlds ON DELETE CASCADE,
       occurred_at timestamptz NOT NULL DEFAULT now(), payload jsonb NOT NULL
    );
    CREATE INDEX events_world ON world_events(world_id,occurred_at DESC);
    ALTER TABLE world_runtime ENABLE ROW LEVEL SECURITY;
    ALTER TABLE world_events ENABLE ROW LEVEL SECURITY;
    CREATE POLICY runtime_read ON world_runtime FOR SELECT TO cofate_api USING (world_id IN (SELECT id FROM worlds));
    CREATE POLICY event_read ON world_events FOR SELECT TO cofate_api USING (world_id IN (SELECT id FROM worlds));
    CREATE POLICY runtime_create ON world_runtime FOR INSERT TO cofate_api WITH CHECK (world_id IN (SELECT id FROM worlds WHERE owner_id=nullif(current_setting('cofate.uid',true),'')::uuid));
    CREATE POLICY runtime_modify ON world_runtime FOR UPDATE TO cofate_api USING (world_id IN (SELECT id FROM worlds WHERE owner_id=nullif(current_setting('cofate.uid',true),'')::uuid) OR world_id IN (SELECT world_id FROM world_members WHERE role IN ('EDITOR','PARTICIPANT')));
    CREATE POLICY event_create ON world_events FOR INSERT TO cofate_api WITH CHECK (world_id IN (SELECT id FROM worlds WHERE owner_id=nullif(current_setting('cofate.uid',true),'')::uuid) OR world_id IN (SELECT world_id FROM world_members WHERE role IN ('EDITOR','PARTICIPANT')));
    GRANT SELECT,INSERT,UPDATE ON world_runtime TO cofate_api;
    GRANT SELECT,INSERT ON world_events TO cofate_api;
    GRANT UPDATE(status,simulated_at,time_scale) ON worlds TO cofate_api;
    GRANT USAGE ON SCHEMA public TO cofate_worker;
    GRANT SELECT,UPDATE(simulated_at) ON worlds TO cofate_worker;
    GRANT SELECT,UPDATE ON world_runtime TO cofate_worker;
    GRANT INSERT ON world_events TO cofate_worker;
    CREATE POLICY worker_world_read ON worlds FOR SELECT TO cofate_worker USING(true);
    CREATE POLICY worker_clock ON worlds FOR UPDATE TO cofate_worker USING(true);
    CREATE POLICY worker_runtime ON world_runtime TO cofate_worker USING(true);
    CREATE POLICY worker_events ON world_events FOR INSERT TO cofate_worker WITH CHECK(true);
    """)
    conn = op.get_bind()
    for wid in conn.scalars(
        text("SELECT id FROM worlds WHERE scene_id='University Dormitory'")
    ).all():
        conn.execute(
            text(
                "INSERT INTO world_runtime(world_id,state) VALUES(:id,CAST(:s AS jsonb))"
            ),
            {"id": wid, "s": json.dumps(snapshot())},
        )


def downgrade():
    op.execute("""DROP POLICY worker_clock ON worlds; DROP POLICY worker_world_read ON worlds;
        REVOKE SELECT,UPDATE(simulated_at) ON worlds FROM cofate_worker;
        REVOKE UPDATE(status,simulated_at,time_scale) ON worlds FROM cofate_api;
        DROP TABLE world_events,world_runtime;""")
