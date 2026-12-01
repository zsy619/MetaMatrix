# 知识库概览 / 图谱按当前知识库统计

## 结论

一个项目下有多个知识库后，「概览」看板与「知识图谱」改为**只统计当前选中的知识库**：

- 概览 KPI（目录节点 / 内容文档 / 文件夹 / 标签 / 评论 / 未解决评论）、
  健康度检查、质量体检、疑似重复文档、属性看板、最近更新、最近活动、
  导出目录树、打包导出空间 —— 全部跟随当前知识库；
- 知识图谱只画当前知识库的节点与连线；
- 目录树、空间检索、作者列表本来就是按知识库过滤的，本次保持不变，
  顺带把「目录树按库过滤、检索却跨库」的不一致补齐。

「全部知识库」（不选具体库）仍可用，口径 = 项目级，与改造前完全一致。

## 问题

改造前 `kb_spaces` 还不存在，「知识库」= 项目，概览按 `project_id` 统计是对的。
引入多知识库后，如果概览继续按项目统计，就会出现两个问题：

1. **答不出「这个库有多少内容」**：选「研发笔记」，概览仍显示整个项目的 55 个节点。
2. **图谱失去意义**：图谱要回答「这个知识库的结构长什么样」，
   混进其它库的节点后，节点之间那些看似有关系、实则分属不同库的连线会误导人。

## 口径定义

| 统计项 | 口径 |
| --- | --- |
| 目录节点 / 文件夹 | `kb_nodes.project_id = 当前项目 AND kb_nodes.space_id = 当前知识库 AND trashed_at IS NULL` |
| 内容文档 | 当前知识库节点引用到的文档（`kb_nodes.document_id`） |
| 标签 | 当前知识库文档的 `kb_doc_properties.tags` 去重计数 |
| 评论 / 未解决评论 | 当前知识库文档下的 `kb_comments` |
| 最近更新 | 当前知识库的节点，按 `updated_at` 倒序取 8 条 |
| 最近活动 | 事件落在当前知识库的节点或文档上（`kb_events.node_id / document_id`） |
| 健康度 / 质量体检 / 疑似重复 / 属性看板 | 先按当前知识库取节点，再逐篇体检 |
| 图谱节点 | 当前知识库的节点；连线 = 树父子关系 + 当前知识库文档之间的引用关系 |

### 文档为什么没有 space_id

`kb_documents` 表**没有** `space_id` 列：文档的归属体现在目录树上——
某个知识库的节点引用了它，它就属于这个知识库。
因此「当前知识库的文档集合」= 该库节点引用的文档 id 集合。

`spaceID == nil`（全部知识库）时退回项目级口径（按 `kb_documents.project_id`），
保证老客户端不传 `spaceId` 时看到的东西一字不变。

## 实现

### 后端

- 新增 `pros/api/internal/service/knowledge_scope.go`：
  - `scopeNodes(projectID, spaceID)`：按库过滤的节点查询；
  - `scopeNodeIDs(projectID, spaceID)` / `scopeDocIDs(projectID, spaceID)`：作用域内的 id 集合；
  - `scopeDocs(projectID, spaceID)`：作用域内的文档查询；
  - `ResolveScopeSpace(ownerID, projectID, spaceID)`：校验知识库属于本项目，否则 404。
- 服务层加 `spaceID *uuid.UUID` 参数（nil = 全部知识库）：
  - `knowledge_v2.go`：`SpaceSummary`、`ListEvents`；
  - `knowledge_v3.go`：`BuildGraph`、`KnowledgeSearchFilter.SpaceID`；
  - `knowledge_v4.go`：`SimilarDocs`、`QualityAudit`、`ExportSpaceZip`；
  - `knowledge_v5.go`：`DocPropsBoard`；
  - `knowledge_v2.go`：`ExportTreeMarkdown`。
- Handler 层 `scopeSpace(c, uid, projectID)` 统一解析查询参数 `spaceId`：
  - 空串 / 缺省 = 全部知识库；
  - 非法 uuid = 400；
  - 不属于本项目 = 404（不能拿别的项目的知识库 id 探查数据）。

### 前端

- `src/api/knowledge.ts`：`getKnowledgeSummary` / `listKnowledgeEvents` / `getKnowledgeGraph` /
  `listSimilarDocs` / `listQualityIssues` / `searchKnowledgeSpace` / `exportKnowledgeTree` /
  `exportKnowledgeSpaceZip` 增加可选 `spaceId`；
- `src/api/knowledge_v5.ts`：`getDocPropsBoard` 增加可选 `spaceId`；
- `SpaceHome.vue` / `KnowledgeGraph.vue`：新增 `spaceId` prop，`watch` 切换后重算；
- `KnowledgeTree.vue`：空间检索、作者列表带上 `spaceId`；
- `KnowledgeView.vue`：把当前知识库 id（路由 `?space=`）传给上面三个组件。

### 保持项目级的一项

**「业务标签词库」（`listTagDict`）仍是项目级**：它是全项目的标签命名约定配置，
不是统计值——切到某个知识库时它依然显示项目的统一词库，
否则同一个标签在不同库里会有两套命名，正是词库要消除的问题。

## 验证

### 单元测试

新增 `pros/api/internal/service/knowledge_scope_test.go`（4 条，全绿）：

- `TestSpaceSummaryScopedToCurrentSpace`：两个库各建文档 → 全部知识库 3 节点 / 2 文档，
  单库 2 节点 / 1 文档 / 2 评论，最近更新不混库；
- `TestBuildGraphScopedToCurrentSpace`：单库图谱只含本库节点；
- `TestListEventsScopedToCurrentSpace`：事件按库过滤；
- `TestResolveScopeSpaceRejectsForeignSpace`：跨项目知识库 id 被拒。

### 活体（本地，Playwright + Chrome，2026-12-01）

项目「微信表情包」，三个知识库：默认知识库（54 节点）、产品手册（0）、研发笔记（1）。

概览 KPI（DOM 实测，`.kn-home__cards .ent-stat`）：

- 全部知识库：目录节点 55 / 内容文档 48 / 文件夹 1 / 标签 8 / 评论 4 / 未解决评论 4
- 默认知识库：目录节点 54 / 内容文档 31 / 文件夹 1 / 标签 8 / 评论 4 / 未解决评论 4
- 研发笔记：目录节点 1 / 内容文档 1 / 文件夹 0 / 标签 0 / 评论 0 / 未解决评论 0

知识图谱（`.kg__hint`）：

- 默认知识库：54 个节点 · 34 条关系
- 研发笔记：1 个节点 · 0 条关系

页面无 JS 报错。

截图：

- `/tmp/space-overview-all.png`
- `/tmp/space-overview-default.png`
- `/tmp/space-overview-dev.png`
- `/tmp/space-graph-default.png`
- `/tmp/space-graph-dev.png`

### 门禁

- `cd pros/api && go build ./... && go test ./internal/...` → 全绿
- `cd pros/web && npx vitest run` → 338 文件 / 2442 用例全过
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error

## 遗留 / 未做

- 「业务标签词库」仍是项目级（见上）。
- 「空间成员」是项目级成员，不按知识库区分（权限沿用项目级角色，本就没有知识库级成员）。
- 回收站里的节点跨库可见（回收站是项目级视图，不受 `spaceId` 过滤）。
- 未做导出功能的浏览器实测（导出为下载文件，Playwright 只验证了接口参数透传）。
