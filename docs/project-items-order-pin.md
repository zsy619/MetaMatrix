# 项目页：画布与知识库的拖拽排序 + 固定

## 结论

项目详情页（`/projects/:projectId`）的两个分区——**画布**与**知识库**——都支持：

1. **拖拽排序**：卡片右侧有抓手，拖到目标卡片左侧 / 右侧即可插到它前后，顺序立即落库。
2. **固定到顶部**：卡片 ⋯ 菜单里「固定到顶部 / 取消固定」，固定项单独归入「已固定」分组并打星标。
3. **键盘排序**：把手聚焦后按 ↑ / ↓ 在同组内移动（拖拽之外的可达路径）。

两个分区**各自独立**：画布的顺序不会影响知识库，反之亦然。

排序口径（前后端一致）：**固定优先 → 手工顺序位升序 → 最近更新倒序 → id 升序**。
拖拽只在同一分组内进行（固定组 / 普通组不互拖），固定项始终压在普通项之上。

## 数据模型

画布就是 `kb_documents` 里 `canvas_type='node-graph'` 的文档，所以排序位与固定标记
直接挂在文档行上；知识库是 `kb_spaces` 表。

| 表 | 新增列 | 含义 |
| --- | --- | --- |
| `kb_documents` | `sort_order integer not null default 0` | 项目内手工顺序位，越小越靠前 |
| `kb_documents` | `pinned boolean not null default false` | 是否固定到项目页顶部 |
| `kb_spaces` | `pinned boolean not null default false` | 同上 |

迁移在 `pros/api/internal/db/db.go` 的 `ensureProjectItemsOrderingSchema`
（排在 `AutoMigrate` 之后调用）：

- `ADD COLUMN IF NOT EXISTS` 补列（可重复执行）。
- 建索引 `idx_docs_project_pinned_sort (project_id, pinned DESC, sort_order ASC, updated_at DESC)`
  与 `idx_kb_spaces_project_pinned_sort (project_id, pinned DESC, sort_order ASC)`，
  列表查询走索引。
- 存量回填：`kb_documents` 按 `updated_at DESC` 给每个项目内的画布排连续顺序位，
  `kb_spaces` 按 `created_at ASC` 排。**只处理仍为 0 的行**，避免二次迁移打乱已排好的顺序。

## 接口

- `PATCH /documents/:id/pin` body `{ pinned: boolean }` → 固定 / 取消固定画布。
  审计 action 区分 `pin` / `unpin`。
- `PUT /projects/:id/canvases/reorder` body `{ ids: string[] }` → 按给定顺序重排项目下的画布。
- `POST /projects/:projectId/knowledge/spaces/reorder` body `{ ids: string[] }` → 重排知识库。
- `PATCH /projects/:projectId/knowledge/spaces/:spaceId` body `{ pinned: boolean }` → 固定知识库
  （复用既有的知识库更新接口，不新增端点）。
- `GET /documents?projectId=…&category=node-graph&projectItemsOrder=1` →
  按项目页口径返回画布列表。**不带这个参数时仍是「最近更新倒序」**，其它调用方不受影响。

路由注册注意（`pros/api/cmd/server/main.go`）：

- `projects.PUT("/:id/canvases/reorder", …)` 与 `knowledge.POST("/spaces/reorder", …)`
  都要排在各自的 `:id` / `:spaceId` 动态段**之前**（或至少段数不同），
  否则 `/reorder` 会被当成 id 解析。

权限口径与各自已有接口一致：

- 画布：`WHERE id = ? AND owner_user_id = ? AND project_id = ?`；
  别人的 id 直接跳过，不报错。
- 知识库：沿用项目级角色校验（`assertSpaceAccess`）。

## 前端

- 新增 `pros/web/src/utils/projectItemsOrder.ts`：`useSortableSection()`
  封装「拖拽 / 键盘排序 / 乐观更新 / 失败回滚」，纯逻辑可单测。
- `pros/web/src/views/ProjectDetailView.vue`：
  两个分区各接一个 `useSortableSection`；卡片加把手（`Rank` 图标）与星标徽标；
  ⋯ 菜单加「固定到顶部 / 取消固定」；有固定项时分「已固定 / 其它画布（或其它知识库）」两段。
- `pros/web/src/api/documents.ts`：`setDocumentPinned` / `reorderProjectCanvases`，
  `listDocuments` 增加 `projectItemsOrder` 参数，`DocumentSummary` 补 `sortOrder` / `pinned`。
- `pros/web/src/api/knowledge.ts`：`reorderKnowledgeSpaces`，
  `updateKnowledgeSpace` 支持 `pinned`，`KnowledgeSpace` 补 `pinned`。

新建画布接在已有画布**之后**（`nextProjectItemOrder` 取「项目内最大顺序位 + 1」），
不会带着 `sort_order = 0` 挤到列表最前面。

## 验证

后端：

- `go build ./...` 通过。
- `go test ./internal/...` 全绿（新增 `internal/service/project_items_order_test.go`：
  重排落库、固定优先、他人 id 跳过、他人文档不可固定、新建画布排末尾、知识库重排与固定）。

前端：

- `npx vitest run`：**338 文件 / 2442 用例全部通过**（新增 `src/utils/projectItemsOrder.test.ts` 6 例）。
- `npx vue-tsc -b --pretty false`：**0 error**。

浏览器实测（Playwright + 系统 Chrome，本地 5173 / 3000）：

- 画布区拖拽「拖拽测试A」到「拖拽测试B」之前 → 顺序变为 `[版本 1, 拖拽测试A, 拖拽测试B]`，
  刷新后保持。
- 知识库区拖拽「产品手册」到「研发笔记」之前 → 顺序变为
  `[默认知识库, 产品手册, 研发笔记]`，刷新后保持。
- ⋯ 菜单「固定到顶部」→ 目标卡片出现在「已固定」分组并带星标徽标，刷新后保持。
- 把手与 ⋯ 按钮垂直对齐：`handleTop - moreTop = 0`（卡片高 73px，把手 24×28px）。
- 落点指示线：`width 3px / height 50.5px / left -8px / rgb(26,115,232)`（网格布局用竖线而非横线）。

截图：`/tmp/pj_order_03_page.png`（初始分组）、`/tmp/pj_order_05_pinned.png`（固定态）、
`/tmp/pj_order_06_canvas_pinned.png`（两分区都固定）。

## 遗留与未覆盖

- 未做跨分区的拖拽（画布 ↔ 知识库互相拖）：两者是不同语义集合，跨拖没有明确落点。
- 未做多选批量拖拽：一次只能移动一条。
- 未在 Safari / Firefox 上实测（HTML5 拖拽行为在各浏览器略有差异）。
- 移动端没有把手（触屏没有 hover 态）：窄屏下靠「固定」而不是拖拽来调整顺序。
