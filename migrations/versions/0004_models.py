"""Owner-scoped credentials, routing and accounting."""

from alembic import op

revision = "0004_models"
down_revision = "0003_recording"


def upgrade():
    op.execute("""
    CREATE TABLE model_configs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    provider text NOT NULL,base_url text NOT NULL,model text NOT NULL,sealed text NOT NULL,options jsonb NOT NULL);
    CREATE TABLE model_routes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    world_id uuid REFERENCES worlds ON DELETE CASCADE,task text NOT NULL,config_id uuid REFERENCES model_configs ON DELETE CASCADE NOT NULL,
    UNIQUE NULLS NOT DISTINCT(owner_id,world_id,task));
    CREATE TABLE model_usage(request_id uuid PRIMARY KEY,owner_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
    world_id uuid REFERENCES worlds ON DELETE SET NULL,agent_id text,task text NOT NULL,provider text NOT NULL,model text NOT NULL,
    latency_ms int NOT NULL,status text NOT NULL,error text,token_usage jsonb,cost_usd numeric,created_at timestamptz DEFAULT now());
    CREATE INDEX usage_by_owner ON model_usage(owner_id,created_at DESC);
    """)
    for t in ("model_configs", "model_routes", "model_usage"):
        op.execute(f"""ALTER TABLE {t} ENABLE ROW LEVEL SECURITY;
        CREATE POLICY mine ON {t} TO cofate_api USING(owner_id=nullif(current_setting('cofate.uid',true),'')::uuid)
        WITH CHECK(owner_id=nullif(current_setting('cofate.uid',true),'')::uuid);
        CREATE POLICY service ON {t} TO cofate_worker USING(true) WITH CHECK(true);
        GRANT SELECT ON {t} TO cofate_api,cofate_worker;""")
    op.execute(
        "GRANT INSERT,UPDATE,DELETE ON model_configs,model_routes TO cofate_api; GRANT INSERT ON model_usage TO cofate_worker"
    )


def downgrade():
    op.execute("DROP TABLE model_routes,model_configs,model_usage")
