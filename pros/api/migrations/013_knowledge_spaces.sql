-- 013_knowledge_spaces.sql — 一个项目多个知识库
--
-- 背景：以前一个项目只有一棵目录树（kb_nodes），「知识库」是项目的别名，
-- 项目页因此只能列画布。现在项目下可以有多个知识库（kb_spaces），
-- 目录树节点用 kb_nodes.space_id 归属。
--
-- 幂等：可重复执行。API 启动时的 ensureKnowledgeSpaceSchema
-- （internal/db/db.go）会做同一套动作，本文件用于「不想重启服务、手工执行」的场景。

-- 1) 知识库表
CREATE TABLE IF NOT EXISTS kb_spaces (
  id          uuid PRIMARY KEY,
  project_id  uuid NOT NULL,
  name        varchar(255) NOT NULL,
  icon        varchar(16) NOT NULL DEFAULT '📚',
  summary     varchar(255) NOT NULL DEFAULT '',
  sort_order  integer NOT NULL DEFAULT 0,
  pinned      boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  deleted_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_kb_spaces_project_sort ON kb_spaces (project_id, sort_order);

-- 2) 节点归属知识库
ALTER TABLE kb_nodes ADD COLUMN IF NOT EXISTS space_id uuid;
CREATE INDEX IF NOT EXISTS idx_kb_nodes_space ON kb_nodes (space_id, sort_order);

-- 3) 每个项目补一个「默认知识库」，并把存量节点回填进去。
--    只处理还没有知识库的项目，因此重复执行不会重复建库、不会打乱已归类的节点。
INSERT INTO kb_spaces (id, project_id, name, icon, summary, sort_order, created_at, updated_at)
SELECT gen_random_uuid(),
       p.id,
       '默认知识库',
       '📚',
       '',
       0,
       now(),
       now()
  FROM core_projects p
 WHERE NOT EXISTS (
   SELECT 1 FROM kb_spaces s WHERE s.project_id = p.id AND s.deleted_at IS NULL
 );

UPDATE kb_nodes n
   SET space_id = sp.id
  FROM (
    SELECT DISTINCT ON (project_id) id, project_id
      FROM kb_spaces
     WHERE deleted_at IS NULL
     ORDER BY project_id, sort_order ASC, created_at ASC
  ) sp
 WHERE n.project_id = sp.project_id
   AND n.space_id IS NULL;
