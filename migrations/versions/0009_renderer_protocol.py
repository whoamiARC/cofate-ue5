"""Version the Unreal projection and expose the stable scene asset ID."""

from alembic import op

revision = "0009_renderer_protocol"
down_revision = "0008_unreal_bridge"


def upgrade():
    op.execute("""
    ALTER FUNCTION cofate_render_frame(uuid) RENAME TO cofate_render_frame_v0;
    REVOKE EXECUTE ON FUNCTION cofate_render_frame_v0(uuid) FROM cofate_api;

    CREATE FUNCTION cofate_render_frame(requested uuid) RETURNS TABLE(frame jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
        SELECT old.frame || jsonb_build_object(
            'protocol_version', 1,
            'coordinate_space', 'cofate-metres-xz',
            'asset_id', COALESCE(NULLIF(runtime.state->>'asset_id', ''), 'university-dormitory')
        )
        FROM public.cofate_render_frame_v0(requested) AS old
        JOIN public.world_runtime AS runtime ON runtime.world_id = requested
    $$;
    REVOKE ALL ON FUNCTION cofate_render_frame(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION cofate_render_frame(uuid) TO cofate_api;
    """)


def downgrade():
    op.execute("""
    DROP FUNCTION cofate_render_frame(uuid);
    ALTER FUNCTION cofate_render_frame_v0(uuid) RENAME TO cofate_render_frame;
    GRANT EXECUTE ON FUNCTION cofate_render_frame(uuid) TO cofate_api;
    """)
