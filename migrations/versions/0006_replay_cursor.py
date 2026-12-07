"""Link event markers to committed frames and record substeps at simulation time."""

from alembic import op

revision = "0006_replay_cursor"
down_revision = "0005_projects"


def upgrade():
    op.execute("""
      GRANT DELETE ON model_usage TO cofate_api;
      ALTER TABLE world_events ADD COLUMN frame_seq bigint;
      CREATE FUNCTION cofate_redact(doc jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
        SELECT regexp_replace(regexp_replace(doc::text,'(sk-|Bearer )[A-Za-z0-9._-]{12,}', '[密钥已隐藏]', 'gi'),
                '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}', '[邮箱已隐藏]', 'g')::jsonb
      $$;
      CREATE FUNCTION cofate_record_cursor() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path=pg_catalog,public AS $$
      BEGIN
        UPDATE public.world_events e SET frame_seq=(
          SELECT f.seq FROM public.simulation_frames f WHERE f.world_id=NEW.world_id AND
          f.sim_at<=to_timestamp((NEW.payload->>'sim_time')::double precision)
          ORDER BY f.sim_at DESC,f.seq DESC LIMIT 1),payload=public.cofate_redact(e.payload)
        WHERE e.world_id=NEW.world_id AND e.id=NEW.id;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER record_cursor AFTER INSERT ON world_events DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION cofate_record_cursor();
      CREATE FUNCTION cofate_stamp_frame() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW.sim_at:=coalesce(nullif(current_setting('cofate.frame_time', true),'')::timestamptz, NEW.sim_at);
        NEW.delta:=cofate_redact(NEW.delta-'memory_job');
        RETURN NEW;
      END $$;
      CREATE TRIGGER stamp_frame BEFORE INSERT ON simulation_frames FOR EACH ROW EXECUTE FUNCTION cofate_stamp_frame();
    """)


def downgrade():
    op.execute("""DROP TRIGGER stamp_frame ON simulation_frames; DROP FUNCTION cofate_stamp_frame();
        DROP TRIGGER record_cursor ON world_events; DROP FUNCTION cofate_record_cursor();
        DROP FUNCTION cofate_redact(jsonb); ALTER TABLE world_events DROP COLUMN frame_seq;
        REVOKE DELETE ON model_usage FROM cofate_api""")
