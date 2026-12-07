"""Retain the original compiled proposal and each validated revision before launch."""

from alembic import op

revision = "0007_scenario_revisions"
down_revision = "0006_replay_cursor"


def upgrade():
    op.execute("""
        CREATE TABLE scenario_revisions (
            seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            project_id uuid REFERENCES scenario_projects ON DELETE CASCADE NOT NULL,
            spec jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            kind text NOT NULL
        );
        CREATE INDEX scenario_revision_history ON scenario_revisions(project_id,seq);
        INSERT INTO scenario_revisions(project_id,spec,kind) SELECT id,cofate_redact(spec),'existing_baseline' FROM scenario_projects;
        ALTER TABLE scenario_revisions ENABLE ROW LEVEL SECURITY;
        CREATE POLICY revision_read ON scenario_revisions FOR SELECT TO cofate_api
          USING(EXISTS(SELECT 1 FROM scenario_projects p WHERE p.id=project_id));
        GRANT SELECT ON scenario_revisions TO cofate_api;
        CREATE FUNCTION record_scenario_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
        BEGIN
            IF TG_OP='INSERT' OR NEW.spec IS DISTINCT FROM OLD.spec THEN
                INSERT INTO public.scenario_revisions(project_id,spec,kind) VALUES(NEW.id,public.cofate_redact(NEW.spec),
                CASE WHEN TG_OP='UPDATE' THEN 'edited' WHEN NEW.world_id IS NOT NULL THEN 'forked' ELSE 'compiled' END);
            END IF;
            RETURN NULL;
        END $$;
        CREATE TRIGGER scenario_revision AFTER INSERT OR UPDATE OF spec ON scenario_projects
            FOR EACH ROW EXECUTE FUNCTION record_scenario_revision();
    """)


def downgrade():
    op.execute(
        "DROP TRIGGER scenario_revision ON scenario_projects; DROP FUNCTION record_scenario_revision(); DROP TABLE scenario_revisions"
    )
