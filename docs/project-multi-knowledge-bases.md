# 一个项目多个知识库

## 结论

以前「知识库」只是项目的别名：一个项目只有一棵目录树（`kb_nodes`），项目页只能列画布。
现在一个项目可以有多个知识库：

- **知识库 = 项目下的一个独立命名容器**（`kb_spaces`），有自己的图标、名称与目录树；
- **项目页**（`/projects/:projectId`）把「画布」与「知识库」并列为两个分区，卡片样式一致；
- **知识库页**顶部新增切换器，可聚焦某一个知识库（目录树随之过滤），也能切回「全部知识库」；
- 节点归属由 `kb_nodes.space_id` 决定，迁移时把存量节点回填到项目的「默认知识库」。

## 数据模型

### 新表 `kb_spaces`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | uuid | 主键 |
| `project_id` | uuid | 所属项目 |
| `name` | varchar(255) | 知识库名称 |
| `icon` | varchar(16) | 图标（emoji），默认 `📚` |
| `summary` | varchar(255) | 一句话简介 |
| `sort_order` | integer | 项目内手工顺序位 |
| `created_at` / `updated_at` | timestamptz | 时间戳 |
| `deleted_at` | timestamptz | 软删除 |

模型：`pros/api/internal/model/knowledge_space.go`；已按全局命名规则登记在
`pros/api/internal/model/table_registry.go`（域 `kb`，实体 `spaces`，复数）。

### `kb_nodes` 新增 `space_id`

- `space_id uuid`，可空，索引 `idx_kb_nodes_space (space_id, sort_order)`；
- 空 = 尚未归类；迁移会把存量节点回填到所属项目的首个知识库。

### 迁移 `ensureKnowledgeSpaceSchema`

`pros/api/internal/db/db.go`：

1. `ALTER TABLE kb_nodes ADD COLUMN IF NOT EXISTS space_id uuid` + 建索引；
2. 遍历 `core_projects`，给还没有知识库的项目建一条「默认知识库」（`📚`，`sort_order = 0`）；
3. 把该项目下 `space_id IS NULL` 的节点回填到它的首个知识库。

**幂等**：重复执行不会重复建库，也不会动已经归类好的节点。
手工执行版：`pros/api/migrations/013_knowledge_spaces.sql`。

## 业务规则

- **权限沿用项目级**：知识库是项目的子资源，仍走 `assertSpaceAccess`（查看 / 编辑 / 管理）。
- **一个项目至少保留一个知识库**：删最后一个会被拒绝（`ErrLastKnowledgeSpace` → HTTP 409）。
  历史上「知识库 = 项目」，全删会让项目页出现空洞态。
- **删库不删内容**：空间软删，库里的节点置 `trashed_at` 进回收站，可恢复。
- **新建节点必须落库**：不指定 `spaceId` 时落到项目的首个知识库，不会出现「无处可见」的节点。

## 接口

挂在 `/projects/:projectId/knowledge` 下：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/spaces` | 知识库列表（含节点数） |
| POST | `/spaces` | 新建知识库 `{ name, icon?, summary? }` |
| PATCH | `/spaces/:spaceId` | 改名称 / 图标 / 简介 |
| DELETE | `/spaces/:spaceId` | 删库（节点进回收站） |
| GET | `/tree?spaceId=` | 目录树，可按知识库过滤（不传 = 全量） |
| POST | `/nodes` | 新建节点，入参新增 `spaceId` |

服务层：`pros/api/internal/service/knowledge_space.go`。

## 前端

- `pros/web/src/api/knowledge.ts`：新增 `KnowledgeSpace` 类型与 4 个接口；
  `getKnowledgeTree(projectId, spaceId?)`、`createKnowledgeNode` 支持 `spaceId`。
- `pros/web/src/components/knowledge/KnowledgeTree.vue`：新增 `spaceId` prop，
  拉树时按知识库过滤，7 处建节点请求都带上归属。
- `pros/web/src/views/KnowledgeView.vue`：顶部「知识库」切换器（药丸 + 下拉），
  当前库写进路由 `?space=<id>`；不带参数 = 全部知识库（与历史行为一致）。
- `pros/web/src/views/ProjectDetailView.vue`：
  - 头部计数改为「N 张画布 · M 个知识库」；
  - 新增「新建知识库」按钮；
  - 页面拆成「画布」「知识库」两个分区，各带标题 / 计数 / 发丝线；
  - 知识库卡片支持换图标、重命名、删除。

### 顺带修掉的卡片布局 bug

项目页卡片原来是 `display:grid; grid-template-columns: auto 1fr`，
而图标选择器的触发器包裹层（`.icon-picker-pop`）作为 grid 子项被拉伸，
把标题列挤到只剩 41px——长标题（如「默认知识库」）会一个字一行竖排。
改成 flex 两栏（图标 + 文字块），并给包裹层 `flex: none`。

## 验证

### 门禁

```
cd pros/api && go build ./... && go test ./internal/...   # 全绿
cd pros/web && npx vitest run                             # 337 文件 / 2436 用例通过
cd pros/web && npx vue-tsc -b --pretty false              # 0 error
```

### 单测

- `pros/api/internal/service/knowledge_space_test.go`
  - `TestKnowledgeSpacesGroupNodesAndProtectLast`：建两个库 → 顺序位递增 →
    节点默认落到首个库 / 指定落到目标库 → 树按库过滤 → 改名改图标 →
    删库后节点进回收站 → 删最后一个被拒。
  - `TestCreateNodeRejectsForeignSpace`：不能把节点挂到别的项目的知识库下。
- 表命名守卫测试（`internal/model`、`internal/db`）覆盖新表，自动放行。

### 浏览器实测（本地 5173 + 3000）

| 操作 | 结果 |
| --- | --- |
| 项目页 | 分区「画布 1 / 知识库 3」，头部「1 张画布 · 3 个知识库」 |
| 新建知识库 | 卡片出现，默认图标 📚，节点数 0 |
| 进入默认知识库 | 切换器「默认知识库 54」，目录树 54 个节点 |
| 切到「产品手册」 | 切换器「产品手册」，目录树 0 个节点 |
| 重命名 | 「产品手册」→「产品手册 v2」 |
| 删除 | 卡片消失，头部回到「1 张画布 · 1 个知识库」 |

DOM 数值：卡片图标包裹层 `43px`、文字块 `176px`（修复前标题列只有 `41px`）；
切换器计数胶囊 `54`。

截图：`/tmp/kb/21-project-final.png`、`/tmp/kb/22-knowledge.png`、`/tmp/kb/23-switcher.png`。

## 遗留

- **检索 / 图谱 / 回收站 / 导出仍是项目级**：切到某个知识库时，这些入口仍然覆盖项目全量。
  知识库目前是「目录树分组」，不是完整的数据隔离边界。
- **节点移动不跨库**：把节点拖到另一个知识库的节点下面暂不支持，父节点必须在同一库内。
- **没有知识库排序交互**：`sort_order` 字段已就位（新建时递增），但项目页暂不能拖拽调整知识库顺序。
- 存量 16 个「项目已不存在」的孤儿节点没有回填空间（`project_id` 在 `core_projects` 里查无此人），
  它们本来也不可见，保持原样。
