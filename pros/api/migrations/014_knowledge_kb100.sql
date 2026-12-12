-- 014_knowledge_kb100.sql — 知识库 100 功能点落地增量（幂等）
-- 空间公开/回收站天数/封面主题、节点快捷方式、空间用户组。

ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS trash_retain_days integer NOT NULL DEFAULT 0;
ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS cover_url varchar(512) NOT NULL DEFAULT '';
ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS theme_color varchar(32) NOT NULL DEFAULT '';
ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS viewer_can_comment boolean NOT NULL DEFAULT false;

ALTER TABLE kb_nodes ADD COLUMN IF NOT EXISTS target_node_id uuid;
CREATE INDEX IF NOT EXISTS idx_kb_nodes_target ON kb_nodes (target_node_id);

CREATE TABLE IF NOT EXISTS kb_space_groups (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL,
  space_id uuid NOT NULL,
  name varchar(120) NOT NULL,
  role varchar(16) NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kb_space_group_project ON kb_space_groups (project_id);
CREATE INDEX IF NOT EXISTS idx_kb_space_group_space ON kb_space_groups (space_id);

CREATE TABLE IF NOT EXISTS kb_space_group_members (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_kb_space_group_member_user ON kb_space_group_members (user_id);

ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS version_retain_count integer NOT NULL DEFAULT 0;
ALTER TABLE kb_catalog_views ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
