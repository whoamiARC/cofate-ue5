from alembic import op

revision = "0005_projects"
down_revision = "0004_models"


def upgrade():
    op.execute("""
    CREATE TABLE scenario_projects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    description text NOT NULL,spec jsonb NOT NULL,world_id uuid REFERENCES worlds ON DELETE SET NULL,created_at timestamptz DEFAULT now());
    CREATE TABLE forecast_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    project_id uuid REFERENCES scenario_projects ON DELETE CASCADE NOT NULL,result jsonb NOT NULL,created_at timestamptz DEFAULT now());
    CREATE TABLE library_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    kind text NOT NULL,asset_id text NOT NULL,name text NOT NULL,data jsonb NOT NULL,favorite boolean NOT NULL DEFAULT false);
    """)
    for t in ["scenario_projects", "forecast_runs", "library_items"]:
        op.execute(f"""ALTER TABLE {t} ENABLE ROW LEVEL SECURITY;
        CREATE POLICY mine ON {t} TO cofate_api USING(owner_id=nullif(current_setting('cofate.uid',true),'')::uuid)
        WITH CHECK(owner_id=nullif(current_setting('cofate.uid',true),'')::uuid);
        GRANT SELECT,INSERT,UPDATE,DELETE ON {t} TO cofate_api""")


def downgrade():
    op.execute("DROP TABLE library_items,forecast_runs,scenario_projects")
