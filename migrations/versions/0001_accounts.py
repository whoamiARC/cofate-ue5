"""First-stage accounts and private worlds."""

from alembic import op

revision = "0001_accounts"
down_revision = None


def upgrade():
    op.execute("""
    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      auth_subject uuid UNIQUE NOT NULL, email text NOT NULL,
      display_name text NOT NULL, avatar_url text,
      plan_key text NOT NULL DEFAULT 'free',
      status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','DELETED')),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE worlds (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id),
      name text NOT NULL, description text NOT NULL DEFAULT '', scene_id text NOT NULL,
      status text NOT NULL DEFAULT 'CREATED' CHECK(status IN ('CREATED','RUNNING','PAUSED','ARCHIVED','ERROR')),
      visibility text NOT NULL DEFAULT 'PRIVATE' CHECK(visibility='PRIVATE'),
      simulated_at timestamptz NOT NULL DEFAULT now(), time_scale real NOT NULL DEFAULT 1 CHECK(time_scale>0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX worlds_owner ON worlds(owner_id);
    CREATE TABLE world_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), world_id uuid REFERENCES worlds(id) ON DELETE CASCADE NOT NULL,
      user_id uuid REFERENCES users(id) NOT NULL, role text NOT NULL CHECK(role IN ('OWNER','EDITOR','OBSERVER','PARTICIPANT')),
      joined_at timestamptz NOT NULL DEFAULT now(), UNIQUE(world_id,user_id)
    );
    CREATE INDEX members_user ON world_members(user_id);
    ALTER TABLE users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE worlds ENABLE ROW LEVEL SECURITY;
    ALTER TABLE world_members ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_identity ON users USING (auth_subject=nullif(current_setting('cofate.subject',true),'')::uuid);
    CREATE POLICY own_membership ON world_members FOR SELECT USING (user_id=nullif(current_setting('cofate.uid',true),'')::uuid);
    CREATE POLICY remove_membership ON world_members FOR DELETE USING (user_id=nullif(current_setting('cofate.uid',true),'')::uuid);
    CREATE POLICY own_world ON worlds USING (owner_id=nullif(current_setting('cofate.uid',true),'')::uuid);
    CREATE POLICY shared_world ON worlds FOR SELECT USING (id IN (SELECT world_id FROM world_members));
    CREATE POLICY edit_world ON worlds FOR UPDATE USING (id IN (SELECT world_id FROM world_members WHERE role='EDITOR'));
    GRANT USAGE ON SCHEMA public TO cofate_api;
    GRANT SELECT, INSERT(auth_subject,email,display_name), UPDATE(email,display_name,avatar_url,status,updated_at) ON users TO cofate_api;
    GRANT SELECT, INSERT(owner_id,name,description,scene_id), UPDATE(name,description,updated_at), DELETE ON worlds TO cofate_api;
    GRANT SELECT,DELETE ON world_members TO cofate_api;
    """)


def downgrade():
    op.execute("DROP TABLE world_members, worlds, users")
