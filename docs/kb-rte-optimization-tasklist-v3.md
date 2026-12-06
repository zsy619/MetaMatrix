# 知识库 / 富文本优化任务单 v3（P0 + P1）

> 生成日期：2026-12-04　基线：`main` @ `770a2a3a`
> 来源清单：[kb-rte-optimization-checklist-v3.md](./kb-rte-optimization-checklist-v3.md)（100 条）
> 分级：`P0` 3 条 · `P1` 46 条 · `P2` 51 条（本任务单只覆盖 P0 + P1）
>
> 状态标记：`✅` 已落地 · `🟡` 部分落地 · `⬜` 未开始
>
> 编号沿用清单 v3 的条目号，便于双向对照。

---

## 一、P0 任务单（3 条，本轮已落地）

### P0-1 · #43 文档密级 / 保密等级的端到端 ✅

- **现状**：`kb_doc_policies` 表、模型、服务（`PutDocPolicy` / `GetDocPolicy` / `ActReview` /
  `CheckDocEdit`）、路由（`GET|PUT /projects/:pid/knowledge/docs/:docId/policy`、
  `POST .../review`）**全部齐备**；前端只有 `getDocPolicy` 被 `DocView.vue` 用来读 `frozen`，
  `putDocPolicy` **零调用**，评审动作接口**完全没接**。
- **动作**
  1. `pros/web/src/api/knowledgeExpand.ts`：补 `actReview(projectId, docId, action)`；
     `DocPolicy` 类型补 `ownerId`。
  2. 新增 `pros/web/src/components/knowledge/DocPolicyPanel.vue`：
     密级（公开/内部/机密）分段控件、冻结开关、保留天数、评审阶段徽标、发布时间、
     小改动开关、责任人、标签；底部按当前阶段给出可执行动作
     （提交评审 / 通过 / 发布 / 撤回 / 退回）。
  3. 挂到 `DocView.vue`（文档头部「⋯」菜单 → 治理策略），保存成功后同步 `policyFrozen`。
- **验收**
  - 面板能读出当前策略并保存，刷新后值不变；
  - 阶段流转与后端 `AdvanceReview` 一致：`draft|write →review →approve →published →retracted`，
    `publish` 在缺 owner / tags 时报 `ErrReviewBlocked` 并在面板里给出可读原因；
  - 冻结后正文保存被拒（`ErrDocFrozen`），面板可解冻；
  - 浏览器实测：面板 DOM 数值 + 截图 `/tmp/doc-policy-panel.png`。
- **不做**：不改后端；不新增表。

### P0-2 · #65 分享「禁止复制」的服务端加固 ✅

- **现状（修正清单措辞）**：`ResolveShare` 无条件返回完整正文 HTML，
  `AllowCopy` 只是前端标志位。**真正裁掉正文会让只读查看失效**，因此原清单的
  「服务端裁剪正文」不可实施；导出侧已经被服务端拦住
  （`AllowedExports` / `ExportsBlocked` / `docShareDownloadAllowed`）。
- **可实施的诚实范围**
  1. `AllowCopy=false` 时，服务端剥离**可复用结构属性**
     （`data-block-id` / `data-xref-id` / `data-bookmark-id` / `data-target-id` /
     `data-target-block-id` / `data-comment-thread` / `data-sync-*`），
     使响应体不能被直接再导入成文档；**保留**渲染必需属性
     （`data-option` / `data-formula` / `data-tex` / `data-crop-*` / `data-bg` / `colwidth`）。
  2. 分享读路由加**按 IP 的限流**（现有 `middleware.RateLimit` 依赖登录态 uid，
     公开路由上没有 uid 会直接放行 —— 等于没限）。
- **落点**：
  - 新增 `pros/api/internal/service/share_html.go`（属性剥离，纯函数 + 单测）；
  - `pros/api/internal/service/knowledge_v3.go` 的 `resolveShareContent` 接入；
  - 新增 `pros/api/internal/middleware/ratelimit.go` 的 `RateLimitByIP`；
  - `pros/api/cmd/server/main.go` 给 5 条 `/knowledge/shares/:token*` 公开路由挂限流。
- **验收**
  - `AllowCopy=false` 的分享响应里 `grep -c 'data-block-id'` = 0；`AllowCopy=true` 时不变；
  - 分享页渲染不受影响（截图 + 控制台 0 error）；
  - 单测覆盖：剥离 / 保留两组属性、非法 HTML 不 panic；
  - 限流：同一 IP 连续请求超阈值返回 `42901`。
- **残留风险（必须写进交付说明）**：正文文本仍在响应体里，下决心抓的人仍能拿到；
  真正的防线是限流 + 导出拦截 + 水印，不是这一条。

### P0-3 · #41 文档 schema 版本号的迁移链 ✅

- **现状**：`CanvasDocument.SchemaVersion` 列已存在（`internal/model/models.go:74`，
  `not null default 1`），但**取值恒为 1**，没有任何升级器；payload 级
  `current_data.schemaVersion` 只有 `ValidateCanvasImport` 校验了取值范围，
  **没有任何代码识别或推进它**。
- **动作**：新增 `pros/api/internal/service/doc_schema.go`（已落地，并修正上限）
  - `CurrentPayloadSchemaVersion = 2`。任务单原稿写「恒为 1」会拒绝现网 Y 模型画布
    （`templates/y-model-v1.json` 与 `types/canvas.ts` 的 `schemaVersion: 2`）。
    1 与 2 都是现网可读形状，空链**不会**把 1 改写成 2。
  - `payloadMigrations` 当前为空；登记 `migrations[n]` 后，版本 n 会在下次保存升到 n+1。
  - 缺失 / JSON null → 视为 1；非整数 / <1 → `ErrValidation`；高于 2 → `ErrSchemaTooNew`。
  - 没有实际迁移时**不重排 JSON**，避免一次保存被当成内容变更。
  - **写路径**：`DocumentsService.Update` 与 `Create`。未来版本在事务之前返回，不落库；
    内容变化时把 `kb_documents.schema_version` 写成迁移后的版本。
  - **读路径**（`documentHTML` / `currentDataHTML`）只打日志，不阻断。
  - 对外错误码 `schema_too_new`（409）。
- **验收**：单测四种输入 —— 缺失 / 当前 / 未来 / 非法 JSON；
  未来版本写保存返回 4xx 且不落库；老文档读取不受影响。
- **不做**：不写实际迁移函数。1 与 2 的保存字节不变。唯一行为变化是拒绝 `schemaVersion > 2`（原先 `ValidateCanvasImport` 放到 100）。

---

## 二、P1 任务单（46 条，按章节分组）

> 每条格式：**动作** → 验收口径 → 落点。未落地的一律标 `⬜`。

### 导航与查找（#1 / #2 / #3 / #10）

- ⬜ **#1 全局快速跳转（⌘K）**——新增 `KbQuickSwitcher.vue` + `utils/kbQuickSwitch.ts`，
  索引复用 `listCatalogViews` 口径。验收：输入 2 字符出候选，回车直达文档并回到上次阅读位置。
- ⬜ **#2 文档大纲常驻面板**——新增 `DocOutlinePanel.vue`，直接接已有
  `getDocOutline` / `reorderDocOutline`。验收：点击定位、拖拽排序、折叠子树三项可用。
- ⬜ **#3 目录树键盘全导航**——`KnowledgeTree.vue` 的 `onKeydown` 补
  ↑↓←→ 漫游 / Home / End / Enter / Space。验收：纯键盘可遍历整棵树且焦点可见。
- ⬜ **#10 空间级审计面板**——`api/knowledge.ts` 补 `auditSpace` 封装 + 新增
  `SpaceAuditPanel.vue`（后端 `AuditSpace` 已存在，前端零调用）。验收：按人/按动作筛选可用。

### 富文本交互（#15 / #18）

- ⬜ **#15 右键菜单上下文感知**——`useRteExtensions.ts` 的 `contextmenu`
  按块类型分派菜单。验收：表格内右键出表格菜单、图表内出图表菜单。
- ⬜ **#18 全库替换**——新增 `KbReplaceAllPanel.vue` + 服务端批量改写，
  **必须走 `doc_block_patch` 增量通道**，禁止整篇重写。验收：预览命中数 → 逐条确认 → 可撤销。

### 表格与数据（#21 / #23 / #24 / #25 / #29）

- ⬜ **#21 图表 ↔ 数据表双向编辑**——`ChartPanel.vue` 接 `tableGridToChartData`。
  验收：改数据表即时改图、改图不改数据表（单向声明清楚）。
- ⬜ **#23 合并单元格的列宽禁用态原因**——`RteTableEnhanceBar.vue` 给禁用原因文案。
  验收：hover 提示「存在合并单元格」而不是静默不可拖。
- ⬜ **#24 表格筛选 / 排序态持久化**——条件写进表格 `data-filter` / `data-sort`。
  验收：重开文档后筛选与排序仍在。
- ⬜ **#25 表格列宽批量操作**——`rteTableWidth.ts` 补「自适应 / 全等宽 / 分布剩余」。
  验收：三按钮各有用例且不破坏合并单元格。
- ⬜ **#29 Excel 不规则区域粘贴归一化**——`rteWordPaste.ts` 补 TSV 归一化。
  验收：合并单元格 / 空行粘贴后表结构正确。

### 图表与多媒体（#31 / #32 / #33 / #34 / #37）

- ⬜ **#31 图表无障碍数据表**——新增 `echarts/chartA11yDom.ts` 输出隐藏 `<table>`。
  验收：读屏可读出系列名与数值。
- ⬜ **#32 图表随暗色换主题**——`echartsBlock.ts` 接 `rteChartTheme.ts`。
  验收：暗色编辑区里图表不再是白块。
- ⬜ **#33 图表 option 跨端降级**——HTML / MD / DOCX 导出把图表降级为占位。
  验收：三种导出产物都不含坏图。
- ⬜ **#34 打印预览里图表渲染**——`RtePortals.vue` 接 `rteExportChartSnapshots`。
  验收：预览浮层里图表可见。
- ⬜ **#37 图片 OCR 进检索**——新增 `rteImageOcr.ts` + 切片侧落库。
  验收：图片里的文字能被检索命中。

### 知识库内容与数据模型（#42 / #44 / #45 / #48）

- ⬜ **#42 字段级权限**——`DocProperties.vue` 的自定义字段加可见性。
  验收：受限角色看不到该字段。
- ⬜ **#44 文档责任人与到期复审**——`kb_documents` 加列（**须按 AGENTS §9 登记 + 重生成
  `docs/db-tables.json`**）+ `DocProperties.vue` 入口。验收：责任人可选、复审日期可设。
- ⬜ **#45 文档合并**——`documents.go` 新增 `MergeDocuments`。
  验收：A 保留身份、B 内容与子节点并入、引用重映射正确。
- ⬜ **#48 到期 / 归档提醒**——仿 `publish/due` 的定时范式做保留期推送。
  验收：到期前有通知、到期后有清单。

### 检索与问答（#51 / #52 / #54 / #57 / #58）

- ⬜ **#51 向量索引手动重建入口**——`SpaceHome.vue` 加按钮 + 进度条（`indexDocument` 前端零调用）。
- ⬜ **#52 命中在正文内高亮定位**——`DocView.vue` 接 `chunk.start/end`。
  验收：点检索结果后滚到命中处并高亮。
- ⬜ **#54 拼写容错**——`knowledge_search.go` 补编辑距离候选 + 「您是不是要找」。
- ⬜ **#57 结果按文档聚合**——`kbDeep.ts` 的 `groupSearchHits` 加文档级权重。
- ⬜ **#58 时间 / 作者 / 标签维度 UI**——`KbSearchPanel.vue` 补三组筛选控件。

### 分享、权限与合规（#61 / #62 / #64 / #66 / #68 / #70）

- ✅ **#61 撤销后给说明页**——撤销改软撤销（`kb_shares.revoked_at`），
  服务端区分 `share_revoked` / `share_expired` / `share_consumed` / 不存在（410 Gone），
  `ShareView.vue` 按原因给标题与说明。详见 `docs/share-lifecycle-states.md`。
- ✅ **#62 口令强度与轮换**——`ShareDialog.vue` 补强度条（很弱/弱/中/强），
  分享行加「改口令 / 设口令」；后端 `UpdateSharePassword`（token 不变、旧口令立刻失效、
  空串清除、已撤销不可改、长度仍 6~64）+
  `PATCH /documents/:id/shares/:shareId/password` 与节点版路由。
  详见 `docs/share-password-security.md` 第二节。
- ⬜ **#64 外链点击分级确认**——`rteAutoLink.ts` 复用外链白名单，同域免确认。
- ⬜ **#66 离职权限批量回收**——`SpaceMembers.vue` + `knowledge_v3.go`。
- 🟡 **#68 分享页爬虫防护与限流**——本轮随 P0-2 一起落地（IP 限流），
  剩余「爬虫 UA 识别」留 P2。
- ⬜ **#70 保留期自动执行与到期清单 UI**——`knowledge_v2.go` + `SpaceHome.vue`。

### 导入导出（#71 / #72 / #74 / #75 / #80）

- ⬜ **#71 附件导入为节点**——`ImportDialog.vue` 接 `importKnowledgeAttachment`（前端零调用）。
- ⬜ **#72 导入解析器版本记录**——`kb_documents` 加列（AGENTS §9）+ `knowledge_import.go` 落值。
- ⬜ **#74 PDF 嵌入中文字体**——`rteExportPdf.ts` 换服务端/内嵌字体方案。
- ⬜ **#75 导出范围选择**——`useExport.ts` 补「选区 / 当前章节 / 全文」。
- ⬜ **#80 Office 可编辑导入**——`knowledge_office_source.go` + `knowledge_import.go`。

### 性能与工程化（#81 / #82 / #84 / #86 / #87 / #88）

- ⬜ **#81 Y.Doc GC 内存闸**——`yDocGC.ts` 加阈值提示与强制压缩。
- ⬜ **#82 目录树分片加载**——`knowledge.go` 的 `Tree` 改按层取 + 前端按目录懒加载。
- ⬜ **#84 检索慢查询日志**——`knowledge_search.go` 区分「慢」与「超」并落日志。
- ⬜ **#86 协同房间人数上限**——`collab.go` 加在线上限与只读降级。
- ⬜ **#87 前端 traceId 贯通**——`rteErrorReporter.ts` 上报带 traceId 且 UI 可复制。
- ⬜ **#88 知识库端到端冒烟**——新增 `pros/web/scripts/kb-smoke-e2e.mjs` + CI job。

### 知识组织与协作运营（#91 / #98 / #99 / #100）

- ⬜ **#91 模板市场 / 团队模板库**——`TemplateCenterView.vue` + `knowledge_v2.go`。
- ⬜ **#98 纪要 → 任务 → 回链闭环**——`MeetingMinutesDialog.vue` + `BuildMeetingMinutes`。
- ⬜ **#99 写作助手多形态**——`WriteAssist.vue` 补改写 / 扩写 / 缩写 / 润色 / 换语气，
  `suggestWriting` 加 `mode`。
- ⬜ **#100 大纲作为统一导航源**——`getDocStructure` 供大纲面板 / 目录页 / 检索定位三处复用。

---

## 三、落地顺序（本轮已做完）

1. **P0-1（#43）** ✅ 治理策略面板。发布前先落库；保存不回退别人刚推进的阶段；定时发布按本地时间换 UTC。
2. **P0-2（#65 + #68 的 IP 限流）** ✅ 属性剥离 + 四条公开分享路由按 IP 限流。token 收进同一桶。
3. **P0-3（#41）** ✅ 迁移链与守卫。上限取 2，避免拒绝现网 Y 模型画布。
4. 单测覆盖剥离、限流键、schema 四种输入与「未来版本不落库」。

## 四、跳过了什么 / 风险

- P1 的其余条目本轮**只保留任务单，不落地**；其中 #44 / #72 涉及 `kb_documents` 加列，
  落地时必须走 AGENTS §9 全流程（登记表 + `db-tables.json` + 守卫测试）。
- P0-2 无法真正阻止抓取：正文文本仍在响应体里。防线是限流 + 导出拦截 + 水印。
  直接打到 API、且能伪造 `X-Forwarded-For` 时，IP 限流可以被换地址绕过。
- #68 的爬虫 UA 识别未做。
- P0-3 不改写版本 1 / 2 的 payload。`schemaVersion > 2` 的写入从本轮起返回 409 `schema_too_new`。
