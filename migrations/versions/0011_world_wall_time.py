"""Persist active wall time separately from the virtual clock."""

from alembic import op

revision = "0011_world_wall_time"
down_revision = "0010_account_models"


def upgrade():
    op.execute("""
    ALTER TABLE world_runtime ADD COLUMN active_wall_seconds double precision NOT NULL DEFAULT 0;

    WITH controls AS (
        SELECT world_id, occurred_at AS at, sequence_number AS ordering,
               payload->>'text' <> '世界已暂停' AS running
        FROM world_events
        WHERE payload->>'source' = '系统' AND payload->>'text' IN (
            '世界开始运行', '世界开始自主生活', '世界已暂停', '世界恢复运行'
        )
    ), first_frames AS (
        -- Some older launch paths started the clock without a control event.
        SELECT world_id, min(wall_at) AS at, 0::bigint AS ordering, true AS running
        FROM simulation_frames WHERE clock_status = 'RUNNING' GROUP BY world_id
    ), markers AS (
        SELECT * FROM controls UNION ALL SELECT * FROM first_frames
    ), intervals AS (
        SELECT world_id, at, running,
               lead(at) OVER (PARTITION BY world_id ORDER BY at, ordering) AS until
        FROM markers
    ), observed AS (
        SELECT i.world_id,
               sum(greatest(0, extract(epoch FROM (least(coalesce(i.until,r.clock_anchor),r.clock_anchor) - i.at)))) AS seconds
        FROM intervals i JOIN world_runtime r USING (world_id)
        WHERE i.running GROUP BY i.world_id
    )
    UPDATE world_runtime r SET active_wall_seconds = observed.seconds
    FROM observed WHERE r.world_id = observed.world_id;
    """)


def downgrade():
    op.drop_column("world_runtime", "active_wall_seconds")
