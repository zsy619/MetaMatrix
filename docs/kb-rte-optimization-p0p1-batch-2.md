# 知识库 / 富文本编辑器 深度优化 · 第二批落地记录（清单 v2 的 P0 全线 + 若干 P1）

> 条目编号沿用 [kb-rte-optimization-checklist-v2.md](./kb-rte-optimization-checklist-v2.md) 的 100 条清单口径。
> 状态图例：`✅ 本批完成` · `🟡 部分完成` · `⬜ 未做（已排入下一批）`。
> 本批与上一批（[kb-rte-optimization-p0p1-batch.md](./kb-rte-optimization-p0p1-batch.md)）不重复编号，只做增量。

---

## 一、结论

- **清单 v2 的 9 条 P0 里，8 条做完、1 条拆成两阶段**（#1 块 JSON 事实源只完成第一阶段的事实澄清，
  路线级改造按原判断独立分支推进，不与其它条目混批）。
- 本批顺手挖出并修掉 **3 个隐性缺陷**：
  1. `el-checkbox-group` 在 element-plus 2.14.7 已并入 `checkbox` 模块，自动导入解析出的
     `element-plus/es/components/checkbox-group/index` 路径不存在 → **整页编译失败**（分享弹窗引入）。
  2. 概览冷启动裁剪里 `loading` 没收尾就建立 observer，`gridRef` 尚未挂载 → **延后面板永远不加载**。
  3. 同步块失效态把「来源已删除」也当越权处理 → **删源即丢正文**，已收窄为只有 `forbidden` 才隐藏快照。
- 门禁全绿：后端 `go build ./...` + `go test ./internal/...` 通过；
  前端 `vitest run` 400 文件 / 2922 用例 0 失败、`vue-tsc -b` 0 error。
- 浏览器活体验证：块级增量保存（请求体 191 字节 vs 整篇）、分享导出策略弹窗，截图
  `/tmp/verify/block-patch.png`、`/tmp/verify/share-export-policy.png`。

---

## 二、P0 落地清单（9 条）

### ✅ #2 块级增量保存（本批新增，写放大治理）

- [x] **服务端增量接口**：`pros/api/internal/service/doc_block_patch.go`
  - `BlockPatchOp` 三种语义：`replace` / `delete` / `insert`（`doc_block_patch.go:60`）。
  - `ApplyBlockPatches`（`doc_block_patch.go:171`）在**已存原文**上做区间替换：
    自写标签扫描器 `scanTag`（`doc_block_patch.go:104`）+ `findBlockRegion`（`doc_block_patch.go:136`），
    **不重新序列化 DOM**，所以原文的空白 / 实体 / 属性引号全部原样保留。
  - `DocumentsService.PatchBlocks`（`doc_block_patch.go:206`）拼回整篇后**走原有 `Update` 管线**：
    乐观锁、块权限守卫、抽取层（`content_text` / `content_markdown`）、审计、修订快照全部复用，
    不另开写路径。
  - 新接口 `PATCH /documents/:id/blocks`（`pros/api/cmd/server/main.go:298`），
    目标块找不到时返回 409 `block_patch_conflict`（客户端据此退回整篇保存，不静默丢内容）。
- [x] **前端差分**：`pros/web/src/utils/rteBlockPatch.ts`
  - `extractBlocks` 按 `data-block-id` 取顶层块；顶层出现没有 block id 的元素或裸文本 → 返回 `null`（**必须整篇保存**）。
  - `diffBlockPatches` 用 LCS 对齐块 id，产出 replace / delete / insert；
    连续新增块串成链，保证同一锚点上的多个新增块顺序不错乱。
- [x] **接入保存管线**：`pros/web/src/components/knowledge/DocView.vue`
  - `savedHtml` 保存服务端认可的基线；`saveWithBlockPatch` 优先走增量，
    拿不准（无法安全差分）或服务端说块对不上时**自动退回整篇保存**。
  - 标题随这次请求一起落库（`patchDocumentBlocks` 支持 `title`），不丢元数据。
- [x] **活体验证**：改一个段落 → 请求 `PATCH /api/documents/<id>/blocks len=191`，
  服务端 `saveVersion 3`，正文 `blk-a` 未动、`blk-b` 被替换、`markdown` 同步重算。

### ✅ #3 引用重映射（复制 / 粘贴后引用跟着换）

- [x] `pros/web/src/utils/rteBlockRefRemap.ts`：`remapAttrs` 按 `old→new` 改写引用属性，
  覆盖 `targetId` / `targetBlockId` / `xrefId` / `data-xref-id` / `data-bookmark-id`；
  属性表**不就地修改**（调用方需重建节点）。
- [x] `pros/web/src/extensions/blockIdentity.ts:213`：`regenerateIdentitiesInSlice` 在换新 id 的同时
  记录 `old→new` 映射，再递归改写切片内的引用目标（`remapFragmentReferences`）。
  指向切片外部块的引用**保持原样**（仍指向原文）。
- [x] 测试：`src/extensions/blockIdentity.remap.test.ts`（2 例）、`src/utils/rteBlockRefRemap.test.ts`（6 例）。

### ✅ #40 协同背压降级

- [x] `pros/web/src/components/knowledge/collab/collabBackpressure.ts`：阈值
  （pendingQueue 30 / pendingAck 30 / 超时连击 3 / 发送超时 30s / 不稳定 15s / 批量 3s·20 条 / 心跳过期 45s）。
- [x] `yDocCollab.ts`：积压时降级为低频批量推送（`Y.mergeUpdates` 合并），恢复后立刻冲刷；
  降级 / 恢复都发结构化埋点。
- [x] `CollabDegradeNotice.vue`：非阻塞状态条（不弹窗、不遮挡正文），警示色改用 `--tg-yellow` 令牌。
- [x] **本批补上接线**：`DocView.vue` 的 `onBackpressure` → `collabDegraded / collabDegradeReason /
  collabBackpressureMetrics`，状态条渲染 `<CollabDegradeNotice>`，退出协同时复位。
- [x] `collabSessionRecorder.ts`（清单 32）：记录「谁在何时改了哪个块」的**元数据**，不落正文原文。

### ✅ #47 跨空间引用权限降级

- [x] `pros/api/internal/service/page_references.go`：修掉 `ListPageRefsByTargetBlock` 的旧表名 bug
  （`canvas_documents` / `page_references` → `kb_documents` / `core_page_references`），
  并新增 `filterRefsBySourcePermission` 按当前权限过滤来源文档。
- [x] `pros/web/src/api/referencePermission.ts`：`GET /knowledge/references/check`（5 分钟缓存）。
- [x] `pros/web/src/utils/rteSyncBlock.ts`：**权限被撤销（forbidden）才隐藏快照正文**，
  改显示「内容已隐藏（来源不可访问）」；来源被删除（missing）保留快照——那是本文仅存的副本，删了就是丢内容。
- [x] `pros/web/src/extensions/syncBlock.ts`：节点视图挂载后校验权限，不可读则 `status='forbidden'` 重绘（不产生脏标记）。

### ✅ #51 检索命中权限二次过滤

- [x] `pros/api/internal/service/knowledge_search_perm.go`：`filterSearchHitsByPermission` /
  `CheckReferencePermissions`；口径为「文档所有者可读 / 空间成员 viewer+ 可读 / 密级 `secret` 仅所有者与空间 admin 可读」。
- [x] 接入 `knowledge_search.go` 的 DSL 检索出口，命中数同步扣除越权切片。
- [x] 测试 `knowledge_search_perm_test.go`（5 例）。

### ✅ #64 分享导出格式白名单

- [x] 模型 `model.KnowledgeShare` 新增 `AllowedExports`；`internal/db/db.go` 的 `ensureShareSchema` 补列。
- [x] `pros/api/internal/service/knowledge_share_export.go`：白名单解析、`none` = 全禁、
  `UpdateShareExportPolicy`、`RecordShareExportAttempt`（写 `share.export` / `share.export.blocked` 事件）。
- [x] 新接口：`PATCH /documents/:id/shares/:shareId/exports`、`POST /knowledge/shares/:token/export-attempt`、
  `GET /knowledge/references/check`。
- [x] `ShareDialog.vue`：新增「禁止访客导出（仅在线查看）」+ 导出格式多选，每条分享可单独改策略；
  `ShareView.vue`：全禁时拦 Ctrl/Cmd+P 与 Ctrl/Cmd+S，打印样式隐藏正文。
- [x] **修掉编译级缺陷**：`el-checkbox-group` 在 element-plus 2.14.7 无对应模块路径，
  改为单个 `el-checkbox` + 受控 `model-value` 自管勾选状态（`ShareDialog.vue:82` 的 `toggleExportFormat`）。

### ✅ #84 保存请求在途合并

- [x] `pros/web/src/utils/rteSaveQueue.ts`：同一文档的在途写合并为一次，队列尾部再冲刷最后一次内容。
- [x] 接线 `pros/web/src/stores/document.ts`（`saveQueues` + `createIsolatedSaveQueue`）。

### ✅ #96 迁移演练进 CI

- [x] `pros/api/scripts/migrate-drill/`：影子库上跑「旧结构 → 存量数据 → 升级 → 校验 → 回滚 → 回滚校验」，
  覆盖度自动校验（补丁源码新增语句而演练没跟上 → 直接失败）。
- [x] `pros/api/scripts/migrate-drill.test.sh`：SQLite 影子库必跑；Postgres 影子库按可用性自动跑或明确 SKIP。
- [x] CI 新增 `migrate-drill` job（`.github/workflows/ci.yml`）。
- [x] **本地实跑通过**：SQLite 4 个用例全过，Postgres 影子库也全过。

### 🟡 #1 正文事实源从 HTML 升级为「块 JSON + HTML 派生视图」

- [x] 事实澄清：`kb_doc_blocks`（派生块表）+ `kb_doc_block_revisions` + `kb_doc_block_refs` 已存在，
  保存链路（`syncExtract` → `syncDocBlocks` → `rebuildRefs`）已经把正文拆成块级结构，
  检索、AI 上下文、块权限都已按块工作。
- [ ] 事实源翻转（以块 JSON 为准、HTML 为渲染产物）**未做**：它牵动保存 / 协同 / 导出三条链路，
  按本清单自己的风险判断独立分支推进。本批的 #2 增量通道是这条路线的前置件——
  服务端已经能在**不重新序列化**的前提下按块改写原文。

---

## 三、P1 落地清单（本批附带）

- [x] **#23 表格运算符筛选面板**：`pros/web/src/utils/rteTableFilterOps.ts`（运算符语义与取值解析）
  + `RteTableEnhanceBar.vue`（浮在表格下方的增强条：升序 / 降序 / 第 N 列 / 筛选 / 清除）。
- [x] **#25 公式函数提示**：`pros/web/src/utils/rteFormulaSuggest.ts` + `RteTableFormulaBar.vue` 接线。
- [x] **#32 协同会话录制器**：`collabSessionRecorder.ts`（只落操作元数据与长度摘要，不落正文）。
- [x] **#85 知识库冷启动裁剪**：`pros/web/src/utils/knowledgeColdStart.ts` +
  `SpaceHome.vue`（首屏只拉概览，其余面板进入视口才拉）。
  **本批修掉致命缺陷**：`loading` 未收尾时 `gridRef` 尚未挂载 → observer 建不起来 → 延后资源永不加载；
  同时 `loadResource` 之前没有把「已进入视口」记进 `visibleResources`，`shouldLoadNow` 永远返回 false。
  修好后由 `SpaceHome.coldStart.test.ts` 锁住行为。
- [x] **#89 构建体积门禁**：`pros/web/scripts/check-bundle-size.mjs` + 基线配置，
  CI 新增 `bundle-size` job（体积相对基线增长超 10% 即失败）。

---

## 四、验证

- 后端：`cd pros/api && go build ./... && go test ./internal/...` 全绿。
  新增 `doc_block_patch_test.go` 7 例（replace / delete / insert / 嵌套标签 / 目标缺失 / 版本过期 / 失败不写库）。
- 前端：`cd pros/web && npx vitest run` → **400 文件 / 2922 通过 / 1 跳过 / 0 失败**；
  `npx vue-tsc -b --pretty false` → **0 error**。
- 迁移演练：`bash scripts/migrate-drill.test.sh` → SQLite + Postgres 双段全过。
- 体积门禁：`node scripts/check-bundle-size.mjs --dir dist/assets` → 通过（总量 12.17MB / gzip 3.76MB）。
- 浏览器活体（Playwright + 系统 Chrome headless）：
  - 块级增量保存：改段落 → `PATCH /api/documents/<id>/blocks len=191`，
    服务端 `saveVersion 3`、正文 `blk-b` 替换、`blk-a` 未动、`markdown` 重算；截图 `/tmp/verify/block-patch.png`。
  - 分享导出策略弹窗：对话框 box `{x:290, y:209, w:860, h:482}`，
    「禁止访客导出」勾选框 1 个、格式勾选 5 个（PDF / Markdown / HTML / Word / EPUB）；
    截图 `/tmp/verify/share-export-policy.png`；控制台错误 0。

---

## 五、跳过了什么 / 没检查什么 / 风险

- **跳过了**
  - #1 事实源翻转（路线级，见上）。
  - 清单 v2 的其余 P1 / P2 条目（约 50 条）本批未动，仍是 ⬜。
  - 协同降级提示没有做「人为断网 / 限速」的端到端演练，只做了组件级单测与接线。
- **没检查**
  - 深色模式、Firefox / Safari 下的分享弹窗与增量保存表现。
  - 增量保存与「协同模式 + 离线队列」同时开启时的冲突收敛（代码路径共用，但没跑长会话）。
  - 大文档（10 万字以上）下一次块级差分的耗时（差分是 O(n·m) 的 LCS，块数上千时要留意）。
- **风险**
  - 增量保存依赖「客户端基线 = 服务端原文」这一前提；两端分叉时靠服务端的
    `block_patch_conflict` 回退整篇保存。若将来有人改了服务端 HTML 归一化逻辑，
    块区间定位可能失配——**必须保留整篇保存这条兜底路径**。
  - `ApplyBlockPatches` 的标签扫描器是自己写的浅层实现（不解析属性里的 `>`），
  只对 ProseMirror 产出的规范 HTML 成立；导入的畸形 HTML 建议先整篇归一化。
  - 分享导出白名单目前只覆盖前端入口与分享页的打印拦截，**不构成防泄密的强边界**：
    能拿到正文的人仍可自行复制。真正的边界要靠块级权限 + 审计。
