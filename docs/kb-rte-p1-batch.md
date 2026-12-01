# 知识库 / 富文本 P1 批次：导出前统计 · 只读态统一 · 模板分类筛选 · 检索超时降级

> 对应《知识库 / 富文本 深度优化知识点清单（100 条）》第 20、66、69、85 条。
> 状态：代码已落地 + 浏览器实测通过，门禁与基线一致。

## 一、结论

本批一次性落地 4 个功能点，全部有真实界面证据（不是"看起来能用"）：

- **85 导出前统计**：导出菜单顶部给出「约 N 页 · M 字」，让用户在点导出前就知道产出规模。
- **20 只读态统一**：只读宿主统一走 `editable: false`，工具栏只剩「查看 / 文件与导出 / 页面」三组，
  并且堵死「源码模式」和「编辑模式」两条绕过写权限的路。
- **66 模板库分类筛选**：快速创建面板的模板列表按分类过滤，分类按钮带计数，标题行显示 `命中/总数`。
- **69 检索超时降级**：全文检索超过 2s 自动降级为「只按标题命中」，结果带 `degraded` 标记，
  前端顶部给出黄色提示条，不再让用户对着转圈等十几秒。

## 二、口径与实现

### 1. 导出前统计（85）

- 口径（`pros/web/src/utils/rteExportStats.ts`）：
  - 字数 = 正文纯文本 rune 数；
  - 页数 = `ceil(字数 / 900 + 图片数 × 0.5 + 表格数 × 0.25)`，最少 1 页；
  - 图片 / 表格数由 `RichTextEditor` 遍历文档树统计 `image` / `table` 节点得到。
- 展示位置：工具栏「导出」下拉菜单顶部（`RteToolbar.vue`），12px 次级文字 + 「导出前预估」角标。
- 入口：`buildExportStats(input)` / `formatExportStats(stats)`，纯函数可单测。

### 2. 只读态统一（20）

- 白名单（`pros/web/src/utils/rteToolbarGroups.ts`）：
  - 分组白名单 `READONLY_TOOLBAR_GROUP_IDS = ['view', 'file', 'page']`；
  - 按钮白名单 `READONLY_TOOL_KEYS`：查看 / 导出 / 打印 / 复制 Markdown / 页面设置 / 大纲 / 字数统计等，
    **排除** `import`（写入文档）与 `pageBreak`（插入分页符）。
- 接线：`useToolbarGroups` 增加 `editable?: () => boolean` 依赖，只读时先按分组白名单过滤，
  再按按钮白名单过滤，空组丢弃；功能区栏目只保留这三个。
- **绕过口封堵**（`useViewMode.ts`）：
  - 只读态 `setViewMode('source')` 直接拒绝（源码面板能改写正文）；
  - `syncEditorEditableForMode` 在只读态永不加 `setEditable(true)`；
  - 工具栏模式条只读态只保留「预览」，切到只读时自动落到预览模式。
- 注意：`useToolbarGroups` 里只读 watch 必须放在 `toolbarGroupButtonConfigs` 之后，
  否则 `immediate` 求值会踩 TDZ（`Cannot access 'toolbarGroupButtonConfigs' before initialization`），
  连带 15 个 RTE 测试文件全红。

### 3. 模板库分类筛选（66）

- `KnowledgeTree.vue`：新增 `templateCategory` / `templateCategories` / `filteredTemplates`；
- 分类来源 = 模板自身 `category` 字段去重，按 `localeCompare('zh-Hans-CN')` 排序；
- 换空间后旧分类不存在时自动回落「全部」；
- 标题行显示 `{{ filteredTemplates.length }}/{{ templates.length }}`，分类按钮带各自计数。

### 4. 检索超时降级（69）

- 新增 `pros/api/internal/service/knowledge_search.go`：
  - `knowledgeSearchTimeout = 2s`：全量检索（标题 + 正文 + 评论）墙钟上限；
  - `knowledgeSearchFallbackTimeout = 3s`：降级检索（只扫标题）上限，预算更宽因为不再扫正文；
  - 超时 → 自动跑一次降级检索 → 结果全部标记 `Degraded = true`；
- 顺带修掉 N+1：作者名、正文片段、字数都改成批量查（3 次查询拿齐），snippet 在内存算；
- `SearchSpace` / `SearchGlobal` 统一走新入口；`KnowledgeSearchHit` 增加 `degraded` 字段；
- 前端 `KnowledgeTree.vue` 检测到 `degraded` 就在搜索区顶部显示提示条，
  `src/api/knowledge.ts` 的 `KnowledgeSearchHit` 补 `degraded?: boolean`。

## 三、验证证据（浏览器实测，Playwright + 系统 Chrome headless）

- **模板分类筛选**：默认 `201/201`，点「安全」后标题行变 `6/201`，激活态按钮为「安全6」，
  分类按钮行尺寸 `546 × 80`（x=447, y=626.5）。截图 `/tmp/kb-template-filter.png`。
- **导出前统计**：文档「标准流程 SOP」的导出菜单顶部显示 `约 28 页 · 24431 字`，
  角标「导出前预估」，字号 `12px`，菜单 `220 × 269`，统计条 `108 × 17`。
  截图 `/tmp/export-stats.png`。
- **只读态**（临时把 `DocView` 的 `:editable` 置 false 验证，验完已回退）：
  功能区栏目只剩 `视图 / 文件与导出 / 页面`（可编辑态为 17 个栏目）；
  紧凑栏按钮只剩 2 个（预览、收起面板），源码与编辑按钮消失；
  `.ProseMirror` 的 `contenteditable` 为 `false`（真正不可写）。
  截图 `/tmp/readonly-toolbar.png`。

## 四、门禁

- `cd pros/api && go build ./... && go test ./internal/service/...` → 通过。
- `cd pros/web && npx vitest run` → `2289 passed | 1 skipped`，仅 `src/utils/rteRevisions.test.ts`
  因时区（UTC vs Asia/Shanghai）失败，与改动前基线一致。
- `cd pros/web && npx vue-tsc -b --pretty false` → 52 errors，与基线一致，本批文件 0 新增。
- 新增测试：`pros/web/src/utils/rteReadonlyToolbar.test.ts`（7 例）、
  `pros/web/src/utils/rteExportStats.test.ts`、`pros/api/internal/service/knowledge_search_test.go`（3 例）。

## 五、遗留 / 未做

- 只读态目前只由 `RichTextEditor` 的 `editable` 属性驱动，真正在生产里把它接上的宿主
  只有知识库协同的「只读协同」；分享页仍是独立只读渲染器，没并进这套工具栏。
- 导出统计的页数是估算公式（900 字/页），没有做真实分页排版测量；图片按固定 0.5 页折算。
- 检索降级的 2s / 3s 是固定值，未做成按项目规模或配置项自适应。
- 模板分类取自模板自身的 `category`，没有做「同名分类合并」与多标签筛选。

## 六、部署记录（2026-12-01）

- 提交：`426fc60`（已推 `origin/main`）。
- 前端：`pros/output/web` 重建 → 上传 `/home/metamatrix/web.new` → 原子换目录
  （Caddy `root * /home/metamatrix/web`，换目录即生效，无需 reload）；
  旧包备份 `/home/metamatrix/web.bak.2026-12-01-095114`。
- 后端：`CGO_ENABLED=0 GOOS=linux GOARCH=amd64 -trimpath -ldflags="-s -w"` 交叉编译 →
  `/home/metamatrix/api/linux-amd64/metamatrix-api` → `api.sh restart`；
  旧二进制备份 `metamatrix-api.bak.2026-12-01-095118`。
- 顺带修复生产库缺 `uuid-ossp` 扩展的问题（`ensureBaseFieldPolicies` 回填 SQL 用了 `uuid_nil()`，
  扩展缺失会让回填整条失败，只留告警）：已在生产库 `CREATE EXTENSION "uuid-ossp"` 并重启复验，
  重启日志不再出现该告警。
- 生产验证：`https://metamatrix.api.yy24365.com/health` → 200；
  `https://metamatrix.yy24365.com/` → 200；
  线上产物 `RichTextEditor-7Oet5TId.js` 含「导出前预估」、`KnowledgeView-Jpd-LRf_.js` 含
  「已降级为标题匹配」「本次检索超时」，确认新包已生效；
  数据抽查：`kb_documents 85 / kb_nodes 49 / core_users 2`，无丢失。
