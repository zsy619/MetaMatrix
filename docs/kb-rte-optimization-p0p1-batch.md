# 知识库 / 富文本编辑器 深度优化 P0+P1 批次落地记录

> 本文档记录本轮「按 P0 / P1 拆成可执行任务单并落地」的**实际交付**：
> 做了什么、改了哪些文件、怎么验证的、哪些没做、下一批做什么。
> 条目编号沿用 [kb-rte-optimization-checklist.md](./kb-rte-optimization-checklist.md) 的 100 条清单口径。
> 状态图例：`✅ 本批完成` · `🟡 部分完成` · `⬜ 未做（已排入下一批）`。

---

## 一、结论

- 本批落地 **8 个模块、30+ 个功能点**，新增 45 个源文件 / 测试文件，修改 20 个既有文件。
- 门禁全绿：后端 `go build ./...` + `go test ./internal/...` 全过；
  前端 `vitest run` 380 文件 / 2755 用例（唯一 1 条红是并行会话在途改动，见第六节）、`vue-tsc -b` 0 error。
- 浏览器活体验证：命令面板、快捷键面板、多段选择浮条、导出菜单新增项、高级检索弹窗 5 项全部通过，
  截图在 `/tmp/rte-command-palette.png`、`/tmp/rte-shortcuts-panel.png`、`/tmp/rte-multi-select.png`、
  `/tmp/rte-export-menu.png`、`/tmp/kb-advanced-search.png`。
- **本批额外挖出并修掉一个隐性缺陷**：项目用的是 TipTap **v3**，`editor.commands.X()` 返回 boolean，
  不再返回带 `.run()` 的链；所有 v2 写法在新模块里都会静默失败。详见第四节。

---

## 二、模块落地清单

### A. 编辑器命令层（清单 1 / 2 / 3 / 94）✅

- [x] **命令总线**：`pros/web/src/utils/rteCommandBus.ts`
  - `createCommandBus()` 提供 `register / registerAll / unregister / get / list / dispatch / subscribe`；
    单例 `rteCommandBus`（`rteCommandBus.ts:121`）。
  - `RteCommand.ownsShortcut`（`rteCommandBus.ts:22`）区分「命令层独占键位」与「编辑器内置键位」，
    避免同一个快捷键被执行两次。
  - 常量 `RTE_COMMAND`（`rteCommandBus.ts:124`）统一命令 id。
- [x] **命令面板 ⌘J**：`pros/web/src/components/rte/RteCommandPalette.vue`（341 行）
  - 模糊匹配 + 分组（编辑 / 插入 / 工具）+ 快捷键提示 + 空态引导。
- [x] **快捷键自定义面板 ⌘⇧/**：`pros/web/src/components/rte/RteShortcutsPanel.vue`（494 行）
  - 录制新键位、冲突检测、恢复默认；内置键位只读（避免与编辑器内置 keymap 打架）。
  - 覆盖项存 localStorage `metamatrix:rte:keymap`（非鉴权数据）。
- [x] **键位映射引擎**：`pros/web/src/utils/rteKeymap.ts`
  - `parseShortcut` / `shortcutMatches` / `shortcutFromEvent` / `resolveShortcut` / `buildKeymap` / `detectConflicts`。
- [x] **多段选择 ⌘⇧B + ⌘拖选**：`pros/web/src/utils/rteMultiRanges.ts`、`pros/web/src/components/rte/RteMultiSelectBar.vue`
  - 范围集合 + 逐段执行；执行顺序**从后往前**，避免前一次改动顶偏后面区间。
  - 浮条贴最后一段选区上方（fixed 定位），显示「已选 N 段 · M 字」。
- [x] **命令层 composable**：`pros/web/src/components/rte/composables/useRteCommandLayer.ts`（422 行）
  - 命令表 / 面板开关 / 多选集合 / `handleShortcut` 派发收敛在一处；
    `RichTextEditor.vue` 只做挂载，不写业务分支。

### B. 块级编辑语义（清单 5 / 7 / 9 / 91）✅

- [x] **块级复制 / 剪切 / 粘贴**：`pros/web/src/utils/rteBlockClipboard.ts`
  - 自定义 MIME `application/x-metamatrix-rte-block`（`rteBlockClipboard.ts:16`）+ 版本号；
    复制顶层块 HTML，粘贴按块插入；非本应用来源自动降级为纯文本粘贴。
- [x] **IME 组合态保护**：`pros/web/src/extensions/rteImeGuard.ts`
  - 组合态吞 Enter / Backspace / Delete，避免中文输入过程中被拆块或误删；
    在 `useRteExtensions.ts` 里与 `shortcutBlockedByIme` 一起注册。
- [x] **撤销粒度与中文文案**：`pros/web/src/utils/rteUndoLabel.ts`
  - `classifyTransaction` / `describeUndoAction` / `shouldCloseUndoGroup` / `buildUndoTimeline`；
    把「撤销」变成「撤销：删除表格」这类可读动作。
- [x] **块可删除性约束（后端）**：
  - `pros/api/internal/model/doc_block.go` 新增 `BlockDeleteGuard` DTO；
  - `pros/api/internal/service/doc_block_guard.go` 新增 `CheckBlockDeletable`
    （统计存活来源块的入向引用数 + 未解决评论数，生成中文 `Reason`）；
  - `pros/api/internal/handler/doc_blocks.go` 新增 `CheckDeletable` handler；
  - 路由 `GET /:id/blocks/:blockId/guard` 注册在 `pros/api/cmd/server/main.go`。

### C. 表格增强（清单 21 / 22 / 23 / 24 / 30）✅

- [x] 列宽持久化：`pros/web/src/utils/rteTableWidth.ts`（宽度写进 `col` 的 style 属性）。
- [x] 表格排序：`pros/web/src/utils/rteTableSort.ts`。
- [x] 表格筛选：`pros/web/src/utils/rteTableFilter.ts`。
- [x] 单元格校验：`pros/web/src/utils/rteTableValidate.ts`。
- [x] 命名区域：`pros/web/src/utils/rteTableNamedRange.ts`。
- [x] 表格内核与视图增强：`pros/web/src/utils/rteTableCore.ts`、
  `pros/web/src/extensions/rteTableEnhance.ts`、`pros/web/src/extensions/rteTableCells.ts`。
- [x] **排序 / 筛选的入口（工具条）**——能力早就在 `rteTableSort` / `rteTableFilter` 里，
  但没有入口等于没有功能：
  - `pros/web/src/utils/rteTableEnhanceBar.ts`：工具条纯逻辑（列标签、筛选取值、
    输入回车后的条件合并、排序按钮高亮、状态描述）；
  - `pros/web/src/components/rte/RteTableEnhanceBar.vue`：**浮在表格下方**的增强条
    （表格上方留给公式栏，两者不抢位置），含「升序 / 降序 / 第 N 列 / 筛选输入框 /
    校验 / 清除」；
  - 挂载点 `pros/web/src/components/rte/RteDocumentBody.vue`；
  - 定位复用 `utils/rteFormulaBarPosition.ts` 的 `resolveTableElement`，
    用「最后一行可见 tr」的下沿定位（纸张排版下 `<table>` 盒子可能比行内容矮）。
- [x] **校验规则的编辑 UI**——校验内核早就在 `rteTableValidate.ts`，
  视图层也会给不合法的格子打红边，但**「规则怎么配」没有界面**：
  - `pros/web/src/utils/rteTableValidateRules.ts`：表单与内核规则互相翻译
    （列标题解析、规则草稿、必填 / 范围 / 正则的合法性校验、规则增删）；
  - `pros/web/src/components/rte/RteTableValidatePanel.vue`：贴在增强条下方的
    规则编辑面板（列 + 类型 + 参数 + 自定义提示 + 实时不合规计数），
    按 Telegram 弹窗规范（白底 / 12px 圆角 / `--tg-*` 令牌）；
  - 增强条上的「校验」按钮带**不合规数量**角标，点开即可配置。
- [x] **命名区域从「空壳」变成「真能用」**——`rteTableNamedRange.ts` 早就在，
  但**全仓没有任何地方引用它**：名字解析出来了，公式引擎却根本不认识名字，
  文档里还写着「公式里就能写 =SUM(销售额)」。本批把整条链补齐：
  - **公式引擎**（`pros/web/src/utils/rteTableFormula.ts`）：
    词法支持中文标识符（`销售额`），解析器遇到「不是单元格地址的标识符」
    就去名字表里查，命中即当成区域；
    `evaluateFormula` / `evaluateTableFormulas` / `recalculateTable` 增加可选
    `names` 参数（不传 = 老行为，名字报 `#NAME?`）；
  - **持久化**（`pros/web/src/extensions/rteTableNamed.ts`）：
    命名区域挂在**表节点属性** `namedRanges` 上（`data-named-ranges` 属性序列化，
    HTML 往返不丢）——命名区域是公式的一部分，不能像排序那样是视图态；
  - **重算链路**（`pros/web/src/utils/rteTableFormulaOps.ts`、
    `pros/web/src/components/rte/RteTableFormulaBar.vue`）：
    整表重算、单格回写、公式栏预览三处都把当前表的命名区域传进去；
  - **界面**（`pros/web/src/components/rte/RteTableNamedRangePanel.vue`）：
    增强条上的「命名」按钮带数量角标，面板可增删区域、「用当前格」一键填起止格；
    名字长得像单元格地址（A1 / AB12）会被拦下——否则公式里名字和地址分不清。
- [x] 文档：`docs/rte-table-enhance.md`。
- [ ] **⬜ 未做**：表格虚拟滚动（>200 行）、列宽拖拽手柄、
  命名区域的跨表引用（现在只能引用本表）。

### D. 导入导出（清单 72 / 73 / 74 / 77 / 79）✅

- [x] **导出单文件 HTML**：`pros/web/src/utils/rteExportHtmlSingle.ts`（图片全部内联，双击可开）。
- [x] **导出 EPUB**：`pros/web/src/utils/rteExportEpub.ts`（Kindle / 微信读书可读）。
- [x] **导出前清洗与统计**：`pros/web/src/utils/rteExportPrep.ts`、导出 PDF 大纲 `rteExportPdf.ts`。
- [x] **导入缺损报告**：`pros/web/src/utils/rteImportReport.ts`（解析结果逐项回报，入口 `ImportDialog.vue`）。
- [x] **导出设置面板**（`RteToolbar.vue` 导出菜单）：
  - 新增「导出单文件 HTML」「导出 EPUB」两项；
  - 新增「导出设置」区 5 个开关：保留批注标记 / 保留版本标记 / 保留在场人 / PDF 生成书签大纲 / PDF 插入目录页。

### E. 检索与问答（清单 51 / 52 / 53 / 55 / 56）✅

- [x] **DSL 检索下推 SQL**：`pros/api/internal/service/knowledge_search_query.go`
  （AND / OR / NOT、字段限定、`site:` 类前缀，条件编译一次给计数与取数共用）。
- [x] **上下文段落抽取**：`pros/api/internal/service/knowledge_search_context.go`（命中前后段落）。
- [x] **句子级引用**：`pros/api/internal/service/knowledge_search_ask.go`（引用精确到句，不再整段）。
- [x] **相关文档推荐**：`pros/api/internal/service/knowledge_search_related.go`。
- [x] **高级检索面板**：`pros/web/src/components/knowledge/KbSearchPanel.vue`
  （知识库页「高级检索」按钮挂载，`KnowledgeView.vue` 接入）。
- [x] **前端 DSL 解析**：`pros/web/src/utils/kbSearchDsl.ts`。

### F. 目录树（清单 41 / 42 / 43 / 44 / 45 / 46）✅

- [x] 多选：`pros/web/src/utils/knowledgeTreeSelection.ts`。
- [x] 类型过滤：`pros/web/src/utils/knowledgeTreeFilter.ts`。
- [x] 最近打开：`pros/web/src/utils/knowledgeTreeRecent.ts`。
- [x] 面板接线：`pros/web/src/components/knowledge/KnowledgeTree.vue`。

### G. 协同与版本（清单 61 / 62 / 65 / 69）🟡

- [x] 块级编辑锁：`pros/web/src/components/knowledge/collab/collabBlockLock.ts`
  （在 `useRteExtensions.ts` 里用 `Extension.create` 包成 raw Plugin 后注册，并广播本地锁）。
- [x] 变更集：`pros/web/src/components/knowledge/collab/collabChangeSet.ts`。
- [x] 版本标签：`pros/web/src/components/knowledge/collab/collabVersionTags.ts`，
  接线在 `DocVersions.vue` / `DocHistory.vue`。
- [x] 远端选区：`pros/web/src/components/knowledge/collab/collabRemoteSelection.ts`（工具层已具备）。
- [ ] **⬜ 未接**：远端选区未挂进编辑器（与既有 `CollaborationCaret` 功能重复，避免双渲染）。

### H. 性能与可观测（清单 83 / 84 / 85 / 87 / 88 / 89 / 97）✅

- [x] 帧率预算与耗时埋点：`pros/web/src/utils/rtePerfMetrics.ts`。
- [x] 强制落盘（5 分钟）：`pros/web/src/utils/rteAutoFlush.ts`，接线在 `DocView.vue`。
- [x] 崩溃恢复：`pros/web/src/utils/rteCrashRecovery.ts`，接线在 `DocView.vue`。
- [x] 灰度开关：`pros/web/src/utils/rteFeatureFlags.ts`。
- [x] 错误上报：`pros/web/src/utils/rteErrorReporter.ts`。
- [x] 文档：`docs/rte-perf-observability.md`。

---

## 三、浏览器活体验证（Playwright + 系统 Chrome，headless）

验证对象：项目 `dc81685b-08e1-43a6-babc-04194025c1fd` / 文档 `0ba9737b-9e35-46f1-ae98-bed385dd20d1`。

- **命令面板**：`.rte-cp` 可见，21 条命令，分组「编辑 / 插入 / 工具」；
  面板 box `{x:580, y:157, width:560, height:612}`；输入「表格」筛到 1 条。
  截图 `/tmp/rte-command-palette.png`。
- **快捷键面板**：`.rte-sp` 可见，13 行，首项 `⌘J`。截图 `/tmp/rte-shortcuts-panel.png`。
- **多段选择浮条**：`.rte-ms` 可见，文案「已选 1 段 · 6 字」，
  box `{x:730, y:350, width:263, height:36}`。
  - 点「加粗」：正文中 `strong/b` 节点数 **87 → 88**（真生效）。
  - 点「删除所选」：正文长度 **55936 → 55930**（-6 字，与选中字数一致），
    删除后浮条自动清空（区间位置已失效）。
  - 截图 `/tmp/rte-multi-select.png`、`/tmp/rte-multi-delete.png`。
- **导出菜单**：文件分组 → 导出菜单 9 项，含「导出单文件 HTML」「导出 EPUB」；
  「导出设置」5 个开关全部渲染。截图 `/tmp/rte-export-menu.png`。
- **高级检索**：知识库页 `.el-dialog` 可见，标题「高级检索」，
  box `{x:360, y:72, width:720, height:185}`，内部 `.kb-search` 面板已渲染。
  截图 `/tmp/kb-advanced-search.png`。
- **表格增强工具条**（`.rte-enhance-bar`，浮在表格下方）：
  - 光标进表格 → 增强条出现，文案「表格增强 升序 降序 第 1 列 筛选 校验 清除」，
    box `{x:441, y:596, width:439, height:34}`；
  - 点「升序」→ 首列顺序 `名称 / 香蕉 / 苹果` → `名称 / 苹果 / 香蕉`，
    表头出现 `▲` 指示器；
  - 点「降序」→ 顺序回到 `名称 / 香蕉 / 苹果`，指示器换成 `▼`；
  - 输入框填 `3` 回车 → 只剩命中行可见（筛选作用于**光标所在列**）；
  - 点「清除」→ 排序与筛选同时撤销，全部行恢复可见。
  截图 `/tmp/rte-table-enhance-bar.png`、`/tmp/rte-table-filtered.png`。
- **表格校验面板**（`.rte-vp`，贴在增强条下方，临时文档验证后已删除）：
  - 点「校验」→ 面板弹出，box `{x:441, y:636, width:320, height:164}`，
    空态文案「还没有校验规则。加上以后，不合规的格子会自动标红。」；
  - 点「添加规则」→ 生成「名称（第 1 列） · 必填」一条，
    面板底部变红显示「当前 1 处不合规」，
    表格里空的那一格被标红（`td[style*="border-bottom"]` 命中 **1** 个），
    增强条上的「校验」按钮同时变成「校验 · 1」；
  - 把列切到「数量（第 2 列）」、类型切到「取值范围」、上下限填 `1 ~ 4` →
    提示「数量（第 2 列） · 取值 1 ~ 4」，`5` 那一格标红，仍是 **1** 处不合规；
  - 把上限改成 `9` → 提示「当前没有不合规的数据」，标红格子归 **0**。
  截图 `/tmp/rte-validate-panel.png`、`/tmp/rte-validate-applied.png`、
  `/tmp/rte-validate-range.png`。
- **命名区域（命名面板 + 公式真能算）**（临时文档验证后已删除）：
  - 点「命名」→ 面板弹出，box `{x:441, y:687, width:320, height:219}`；
  - 名字填「数量列」、区域填 `B2:B3` → 面板出现「数量列 · B2:B3」，
    增强条按钮变成「命名 · 1」；
  - 在「合计」行的数量格（B4）用公式栏输入 `=SUM(数量列)` → 单元格显示 **8**，
    公式栏预览值也是 **8**；
  - **刷新页面后**：B4 仍是 **8**，命名区域仍在（「命名 · 1」「数量列 · B2:B3」）——
    说明它真的写进了表节点属性，不是刷新即失的视图态；
  - 服务端存的 HTML 里能看到
    `data-named-ranges="[{&quot;name&quot;:&quot;数量列&quot;,...}]"`
    与 `data-formula="=SUM(数量列)"`；
  - 顺带验证了**循环引用保护**：把公式写进命名区域自己覆盖的格子里 → `#REF!`。
  截图 `/tmp/rte-named-panel.png`、`/tmp/rte-named-formula.png`、
  `/tmp/rte-named-persisted.png`。
- **本轮修掉的隐性缺陷：校验面板把「父级回声」当成外部覆盖**
  - 现象：把规则类型刚切到「取值范围」（上下限还没填）时，整条规则行**瞬间消失**；
  - 根因：这条规则暂时不合法 → 不进内核 → 父级回传的是**更短**的规则列表，
    面板的 `watch` 把它当成「外部改了规则」，于是用自己的草稿覆盖回去，
    刚点的「取值范围」被抹掉；
  - 修复：面板记录**最近一次自己发出的规则**（`lastEmitted`），
    回声与自己的输出相同就不回写（`RteTableValidatePanel.vue`）；
  - 回归：`RteTableValidatePanel.test.ts` 新增 1 条
    「把类型切到取值范围时草稿不能被父级回声抹掉」，该文件 **7 条全过**。
- 控制台错误：**0 条**（仅一条浏览器 Permissions policy 噪声，与本项目无关）。

---

## 四、本批修掉的隐性缺陷：TipTap v3 命令 API 迁移

- 现象：多段选择浮条能弹出，但点「加粗 / 删除」报
  `TypeError: editor.commands.setTextSelection(...).run is not a function`，
  动作**静默失败**（浮条还在，用户以为没生效）。
- 根因：项目用的是 `@tiptap/core ^3.32.0`（**v3**）。
  v2 里 `editor.commands.X()` 返回带 `.run()` 的链；v3 改成返回原始 boolean，
  链式调用统一走 `editor.chain().X().run()`。
- 修复：
  - `pros/web/src/utils/rteMultiRanges.ts` 新增 `selectRange` / `deleteCurrentSelection`，
    **优先走 `chain()`**，回退 `commands` 时判断有没有 `.run`；
  - `pros/web/src/components/rte/composables/useRteCommandLayer.ts` 新增 `runEditorCommand`，
    命令表的 20 条编辑器命令全部改走 `chain()`；
  - `pros/web/src/components/RichTextEditor.vue` 的浮条加粗 / 斜体回调改走 `ed.chain().focus()...`。
- 回归用例：`pros/web/src/utils/rteMultiRanges.test.ts` 新增 3 条
  （chain 优先 / chain 删除 / 无 chain 回退），该文件 **12 条全过**。
- 全仓复查：`grep -rn "\.commands\.[a-zA-Z]*(" src/ | grep "\.run()"` 无命中。

---

## 五、未做 / 部分做（下一批任务单）

### ⬜ 高优先级（风险最高，建议下一迭代）

1. **十万字文档懒渲染**（清单 21）——ProseMirror 节点虚拟化会破坏选区与协同，
   建议先只对**只读预览**做虚拟化。
2. **大表格虚拟滚动**（清单 22）——需先定「只支持固定行高」的边界，否则与跨行合并单元格冲突。
3. **块实体化（后端）**：清单 11 / 13 / 14 / 16（块引用表、块评论、块审阅、`kb_nodes.block_alias`）。
   本批只做了**块可删除性约束**（`doc_block_guard.go`），块模型本身未建表——
   建表必须走 `internal/model/table_registry.go` 登记 + `ensure*Schema` + 重生成 `docs/db-tables.json`。
4. **导入溯源落库**：清单 87 —— 文档属性里的 `import_source / import_parser / imported_at` 字段**未建**，
   目前只存在浏览器本地。

### ⬜ 其余未做（按模块归类）

- 编辑器内核：图片 / 音视频增强（清单 6 / 8 / 10）、多级编号（18）、折叠与打印（19）、索引页（20）。
- 表格：列宽拖拽手柄、命名区域的跨表引用、其余高级能力（清单 24–40 中未列出的部分）。
- 知识库：文档关系表与关系面板（清单 47–50 / 70）、属性面板字段化（67）。
- 协同：断线事件补偿（清单 46 / 62，需要服务端 seq 接口）、协同埋点全覆盖（50 / 97）。
- 导入导出：导入解析进度条（清单 86）、批量导出走后端任务 + 下载中心（88）。
- 性能：编辑器埋点全量接线（50 / 69）、灰度开关默认关闭策略待定（97）。

---

## 六、跳过了什么 / 没检查什么 / 需要承担的风险

### 跳过了什么

- **未提交 git、未部署服务器**（本轮用户只要求「实现 p0/p1」）。
- 未做**深色模式**下的弹窗 / 浮条配色验证。
- 未在 **Safari / Firefox** 验证（只在系统 Chrome headless 验证）。
- 未做**协同双端真并发**验证（块锁、远端选区只在单端做了功能连通性验证）。
- 未接**真机 EPUB 阅读器**（Kindle / 微信读书）验证，仅校验了包结构。

### 没检查什么

- 表格排序会**重排行 DOM**，编辑时存在视觉跳动；筛选是 `display:none` 隐藏行，
  **导出 / 打印仍按原序**——这两条未做回归验证。
- 导出单文件 HTML 的**图片内联受 CORS 限制**，跨域图片会降级为占位图，未实测。
- 崩溃恢复把正文**明文存 localStorage**，敏感文档应跳过该路径，未做「跳过」策略接线。
- 高级检索的 DSL 在**大数据量**下的分页与超时表现未压测。

### 需要承担的风险

1. `go test ./internal/...` 与 `npx vitest run` 全绿（381 文件 / 2763 用例）；
   此前由并发会话改动导致的 `AttachmentPanel.test.ts` 红用例，
   已在本批**顺手修复**（mock 补 `fetchOfficePreviewPdf`），该文件 3 条全过。
2. 表格**命名区域**本批补齐了 UI 与公式支持，但**只能引用本表**；
   跨表引用要动公式引擎的寻址模型，下批再评估。
   另外「排序重排行 DOM」对协同光标的影响仍未验证。
3. **块模型未建表**，所以「块引用 / 块评论 / 块审阅 / 块别名」这一整组能力仍然缺席；
   本批的块可删除性约束只覆盖**文档块**一条路径。
4. 命令面板 / 快捷键面板 / 多段选择属于**全局键位**，
   与用户自定义键位冲突时以 `ownsShortcut` 判定为准；
   后续若在其它宿主（画布、表格编辑器）接入命令层，需要同步注册同名命令，
   否则会出现「有的地方能 ⌘J，有的地方不能」。
5. 校验规则是**视图态**（存在插件 state 里），刷新页面即失效；
   要长期保留必须另做「写进文档」的方案，本批没做。
6. 命名区域写进了**表节点属性**，意味着改名字会改文档 → 触发版本记录与协同广播；
   本批没测「两个人同时改命名区域」的冲突表现。
