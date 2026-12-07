"""Account-wide model controls and the account's primary credential."""

from alembic import op

revision = "0010_account_models"
down_revision = "0009_renderer_protocol"


def upgrade():
    op.execute("""
    CREATE TABLE model_account_settings (
        owner_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT true,
        config_id uuid REFERENCES model_configs ON DELETE SET NULL,
        version bigint NOT NULL DEFAULT 0
    );
    ALTER TABLE model_account_settings ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_settings ON model_account_settings TO cofate_api
        USING (owner_id=nullif(current_setting('cofate.uid',true),'')::uuid)
        WITH CHECK (owner_id=nullif(current_setting('cofate.uid',true),'')::uuid);
    CREATE POLICY worker_settings ON model_account_settings FOR SELECT TO cofate_worker USING (true);
    GRANT SELECT, INSERT, UPDATE ON model_account_settings TO cofate_api;
    GRANT SELECT ON model_account_settings TO cofate_worker;
    """)


def downgrade():
    op.execute("DROP TABLE model_account_settings")
