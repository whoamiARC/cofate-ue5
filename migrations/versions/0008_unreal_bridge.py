"""Expose a world-scoped, render-only projection to the local Unreal bridge."""

from alembic import op

revision = "0008_unreal_bridge"
down_revision = "0007_scenario_revisions"


def upgrade():
    op.execute("""
    CREATE FUNCTION cofate_render_frame(requested uuid) RETURNS TABLE(frame jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
        SELECT jsonb_build_object(
            'world_id', w.id, 'revision', r.revision, 'running', w.status='RUNNING',
            'sim_time', extract(epoch FROM w.simulated_at) + CASE WHEN w.status='RUNNING'
                THEN greatest(0, extract(epoch FROM now() - r.clock_anchor)) * w.time_scale ELSE 0 END,
            'scale', w.time_scale, 'scene_id', w.scene_id,
            'agents', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'id', actor->'id', 'name', actor->'name', 'position', actor->'position',
                'heading', actor->'heading', 'action', actor->'action', 'posture', actor->'posture',
                'emotion', actor->'emotion', 'seat', actor->'seat', 'appearance', actor->'appearance',
                'gaze_target', actor->'gaze_target', 'outfit', actor->'outfit',
                'motion_history', actor->'motion_history'))
                FROM jsonb_array_elements(r.state->'agents') AS actor), '[]'::jsonb)
        )
        FROM public.worlds w JOIN public.world_runtime r ON r.world_id=w.id
        WHERE w.id=requested AND requested::text=current_setting('cofate.renderer_world', true)
    $$;
    REVOKE ALL ON FUNCTION cofate_render_frame(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION cofate_render_frame(uuid) TO cofate_api;
    """)


def downgrade():
    op.execute("DROP FUNCTION cofate_render_frame(uuid)")
