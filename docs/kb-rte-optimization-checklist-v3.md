# 知识库 / 富文本编辑器 深度优化知识点清单 v3（100 条）

> 生成日期：2026-12-04　基线：`main` @ `770a2a3a`
>
> **去重口径**：本版不重复
> - [kb-rte-optimization-checklist.md](./kb-rte-optimization-checklist.md)（v1，100 条，含 59 条已落地）
> - [kb-rte-optimization-checklist-v2.md](./kb-rte-optimization-checklist-v2.md)（v2，100 条未做项）
> - [kb-rte-optimization-p0p1-batch.md](./kb-rte-optimization-p0p1-batch.md) / [p0p1-batch-2.md](./kb-rte-optimization-p0p1-batch-2.md)（v1/v2 的落地记录）
> - [base-engine-多维表格-优化清单.md](./base-engine-多维表格-优化清单.md)（多维表格专项）
>
> 本版只写**还没做 / 做得不够**的点，且每条都标注了本轮**实际核对过的落点文件**
> （文件不存在或只有 API 层无 UI 调用的，均已标注）。
>
> 标注：`⬜` 未做 · `🟡` 有桩/半成品 · `✅` 本轮复核确认已具备（仅作衔接说明）
> 优先级：`P0` 用户可见失败或数据风险 · `P1` 体验/能力缺口 · `P2` 工程与治理

## 一、导航与查找（1-10）

1. ⬜ **全局快速跳转（⌘K / Ctrl+K）**——当前只有编辑器内的命令面板
   （`pros/web/src/components/rte/RteCommandPalette.vue`），知识库**页面级**没有跨空间、跨文档、
   跨节点的统一跳转器。落点：新增 `pros/web/src/components/knowledge/KbQuickSwitcher.vue` +
   `pros/web/src/utils/kbQuickSwitch.ts`（索引来源复用 `listCatalogViews` 的查询口径）。
   验收：⌘K 打开后输入 2 个字符即出候选，回车直达文档并把光标放到上次阅读位置。（P1）
2. ⬜ **文档大纲常驻面板**——`getDocOutline` 只在 `DocProperties.vue` 里当结构统计用，
   没有像飞书那样的左侧常驻大纲（可点击定位、可拖拽排序、可折叠子树）。
   落点：`pros/web/src/components/knowledge/DocOutlinePanel.vue` + `api/knowledge_v5.ts`
   的 `getDocOutline` / `reorderDocOutline` 已有，可直接接。（P1）
3. ⬜ **目录树键盘全导航**——`KnowledgeTree.vue:1906` 的 `onKeydown` 只处理了少量快捷键，
   没有 ↑↓←→ 的树形漫游、Home/End 跳首尾、Enter 打开、Space 预览。
   落点：`pros/web/src/components/knowledge/KnowledgeTree.vue`。（P1）
4. ⬜ **浏览历史前进/后退**——`stores/documentTabs.ts` 有标签页，但没有跨文档的浏览栈，
   关闭标签后无法回退到上一份文档。落点：新增 `pros/web/src/utils/kbNavHistory.ts`（环形栈 + 键盘快捷键）。（P2）
5. ⬜ **最近访问跨端同步**——`listRecentViews` / `knowledgeTreeRecent.ts` 的最近打开只落本机
   `localStorage`，换设备就没了；`listReadLater` / `listUnread` 已经走服务端，可以对齐口径。
   落点：`pros/web/src/api/knowledgeExpand.ts`、`pros/web/src/utils/knowledgeTreeRecent.ts`。（P2）
6. ⬜ **文档缩略图导航**——没有网格视图 / 缩略图墙，目录树只能看标题。
   落点：新增 `pros/web/src/components/knowledge/KbGridView.vue`（复用 `utils/mediaThumb.ts` 的缩略图管线）。（P2）
7. ⬜ **长文档 minimap**——`minimap` 在前端只出现一次（无实现）。十万字文档缺缩略导航条，
   滚动定位全靠大纲。落点：新增 `pros/web/src/components/rte/RteMinimap.vue`（复用 `rtePerfMetrics` 的节点定位）。（P2）
8. ⬜ **侧栏宽度与折叠态持久化到服务端**——`utils/kbPanelWidth.ts` 只记本机，
   换设备就丢；`knowledgeWorkspace` 的服务端状态同步通道已经具备（`kbWorkspaceSync.ts`），
   可直接复用。落点：`pros/web/src/utils/kbPanelWidth.ts` + `api/knowledgeWorkspace.ts`。（P2）
9. ⬜ **目录树按「类型 / 时间 / 大小 / 自定义」排序**——当前只有固定顺序 + 拖拽，
   没有排序视图。落点：新增 `pros/web/src/utils/knowledgeTreeSort.ts`。（P2）
10. ⬜ **空间级审计面板**——后端有 `AuditSpace`（`pros/api/internal/service/knowledge_expand.go:2091`，
    路由 `GET /spaces/:spaceId/audit`），但**前端零调用**：`api/knowledge.ts` 没有对应封装，
    `DocAudit.vue` 只看单篇文档。空间管理员没有「这个空间最近谁改了什么」的总览入口。
    落点：`pros/web/src/api/knowledge.ts` + 新增 `pros/web/src/components/knowledge/SpaceAuditPanel.vue`。（P1）

## 二、富文本交互与输入体验（11-20）

11. ⬜ **多光标 / 框选多段同时编辑**——`utils/rteMultiRanges.ts` 的注释已明说
    「不追求原生多光标（协同下极易错位）」，但**单文档内**（非协同）可以安全支持。
    落点：`pros/web/src/utils/rteMultiRanges.ts`（新增 `applyToRanges` 的 Ctrl 合并、
    多处同时输入桩）。（P2）
12. ⬜ **剪贴板历史面板**——`localStorage` 里没有剪贴板环形缓冲，
    误复制只能系统层找回。落点：新增 `pros/web/src/utils/rteClipboardHistory.ts`（仅本机、上限 20 条、不落正文）。（P2）
13. ⬜ **语音输入（Web Speech API）**——`utils/rteTextTidy.ts` 已经把「整理」做成了纯函数，
    但没有把语音转出的文字走同一条清洗链路。落点：新增 `pros/web/src/utils/rteVoiceInput.ts`。（P2）
14. ⬜ **输入法候选窗跟随光标（IME 定位）**——`utils/rteIme.ts` 已有 `shortcutBlockedByIme`，
    但没解决长按候选窗遮挡正文的问题；需要在 composing 态给候选窗预留位置。
    落点：`pros/web/src/utils/rteIme.ts` + `pros/web/src/components/rte/styles/editor.global.css`。（P2）
15. ⬜ **右键菜单上下文感知**——`rteBlockMenu.ts` 只在块手柄上有，
    正文右键应按「当前块类型」给出对应菜单（表格内右键出表格菜单、图表内出图表菜单）。
    落点：`pros/web/src/components/rte/composables/useRteExtensions.ts`（`handleDOMEvents.contextmenu`）。（P1）
16. ⬜ **块级「复制为纯文本 / 复制为 Markdown / 复制为链接」**——`rteBlockClipboard.ts` 已有块剪贴板，
    但复制菜单只有富文本一种形态。落点：`pros/web/src/utils/rteBlockClipboard.ts`、
    `pros/web/src/utils/rteExportMd.ts`。（P2）
17. ⬜ **粘贴时保留源站链接与格式开关的记忆化**——`pasteFormatMode` 每次会话重置，
    用户「总是以纯文本粘贴」的偏好记不住。落点：`pros/web/src/utils/rteViewPrefs.ts`（同款本机偏好容器）。（P2）
18. ⬜ **全库替换（跨文档）**——`useFindReplace.ts` 只作用于当前编辑器；
    后端已有 `kb_chunks` 可支撑跨文档检索式替换，但**改写**链路缺失且有风险。
    落点：新增 `pros/web/src/components/knowledge/KbReplaceAllPanel.vue` + 服务端批量改写接口（必须走
    `doc_block_patch` 的增量通道，不能整篇重写）。（P1）
19. ⬜ **文本整理的「自定义规则」**——`rteTextTidy.ts` 的 8 个模式是硬编码的，
    团队常见的「去除中文括号 / 统一术语 / 去尾随标点」无法自定义。
    落点：`pros/web/src/utils/rteTextTidy.ts`（规则数组可注入）+ 规则持久化到 `kb_doc_templates` 之外的
    用户偏好表（按 AGENTS §9 登记新表）。（P2）
20. ⟡ **大小写转换只有 3 档**——`utils/rteCaseTransform.ts` 支持 `upper/lower/title`，
    缺 `sentence`（句首大写）与 `toggle`（切换）。落点：`pros/web/src/utils/rteCaseTransform.ts`。（P2）

## 三、表格与数据呈现（21-30）

21. ⬜ **表格图表的「数据表」联动编辑**——`useChartPanel.ts` 只能手写 option JSON，
    飞书是「数据表 ↔ 图表」双向。落点：`pros/web/src/components/rte/chart-panel/ChartPanel.vue`
    + `pros/web/src/utils/echarts/chartDataMapping.ts`（已有 `tableGridToChartData` 可复用）。（P1）
22. ⬜ **图表 option 复制到别处的降级规则**——`rte-feishu-gap.md` 记着「复制到飞书只会显示占位文案」，
    至今没做降级规范。落点：`pros/web/src/utils/rteExportMd.ts` / `rteExportHtmlSingle.ts`
    （导出时图表降级为「数据表 + 说明」而非一句占位）。（P2）
23. ⬜ **表格合并单元格的列宽口径分歧**——`utils/rteTableCore.ts:30` 用「视觉列号」展开跨列，
    但 `rteTableLayout.ts:96` 明确「有合并单元格时不动」，用户看到的是「列宽拖不动」而不是原因说明。
    落点：`pros/web/src/utils/rteTableCore.ts` + `pros/web/src/components/rte/RteTableEnhanceBar.vue`（给禁用态原因）。（P1）
24. ⬜ **表格筛选 / 排序态的持久化**——`extensions/rteTableEnhance.ts` 的装饰 key 每次重算，
    重新打开文档后筛选条件丢失。落点：`pros/web/src/extensions/rteTableEnhance.ts`
    （条件写进表格 `data-filter` / `data-sort` 属性）。（P1）
25. ⬜ **表格列宽的批量操作**——`rteTableWidth.ts` 只能逐列拖，没有「按内容自适应 / 全部等宽 /
    分布剩余空间」的批量入口。落点：`pros/web/src/utils/rteTableWidth.ts`、
    `pros/web/src/components/rte/RteTableEnhanceBar.vue`。（P1）
26. ⬜ **表格脚注 / 单元格来源标注**——表格内容与正文之间没有引用关系，
    无法标注「此数据来自 XX 文档」。落点：新增 `pros/web/src/extensions/rteTableSource.ts`。（P2）
27. ⬜ **表格公式的调试面板**——`rte-feishu-gap.md` 明确记着「没有公式求值时的调试面板」，
    至今未做。落点：`pros/web/src/components/rte/RteTableFormulaBar.vue`（展开求值树）。（P2）
28. ⬜ **表格公式引用跨表**——`utils/rteTableFormula.ts` 只在本表内解析区域，
    跨表引用（同空间另一张表）完全没有。落点：`pros/web/src/utils/rteTableFormula.ts` +
    `pros/web/src/utils/rteTableNamedRange.ts`（命名区域已有，跨表解析缺失）。（P2）
29. ⬜ **表格「粘贴为表格」的 TSV 边界**——`rteWordPaste.ts` 处理 Word 粘贴，
    但从 Excel 复制的不规则区域（合并单元格、空行）无归一化规则。
    落点：`pros/web/src/utils/rteWordPaste.ts`。（P1）
30. ⬜ **表格内的行内公式引用提示**——输入 `=` 时没有候选列表（v2 #25 记为未做，本条是**另一角度**：
    不仅要候选，还要显示该公式依赖的单元格范围并在表格里高亮）。
    落点：`pros/web/src/components/rte/RteTableFormulaBar.vue` + `pros/web/src/extensions/rteTableEnhance.ts`。（P2）

## 四、图表与多媒体（31-40）

31. ⬜ **图表的无障碍数据表**——`utils/echarts/chartA11y.ts` 已有 aria 方案，
    但没有给读屏用户准备的隐藏数据表（`rte-feishu-gap.md` 明确列为未做）。
    落点：`pros/web/src/utils/echarts/chartA11yDom.ts`。（P1）
32. ⬜ **图表随暗色编辑区换主题**——`extensions/echartsBlock.ts` 固定浅色白底，
    暗色编辑区里是一块刺眼的白。落点：`pros/web/src/extensions/echartsBlock.ts`、
    `pros/web/src/utils/rteChartTheme.ts`（主题文件已有，未接进块）。（P1）
33. ⬜ **图表 option 跨端降级**——导出 HTML / Markdown / Word 时图表降级为占位文字（不含图）。
    落点：`pros/web/src/utils/rteExportHtmlSingle.ts`、`rteExportMd.ts`、`rteExportDocx.ts`。（P1）
34. ⬜ **打印预览面板里图表不渲染**——正式打印与 PDF 走快照路径，
    但「打印预览」浮层里图表是空的。落点：`pros/web/src/components/rte/RtePortals.vue`、
    `pros/web/src/utils/rteExportChartSnapshots.ts`（快照函数已有，预览面板未接）。（P1）
35. ⬜ **图片组内留白可调**——`extensions/imageGroup.ts` 有左右中三种对齐与组内宽度比例，
    但**图片之间的间距**不能调（`rte-feishu-gap.md` 仍缺项第 5 条）。
    落点：`pros/web/src/extensions/imageGroup.ts`。（P2）
36. ⬜ **图片批量重命名 / 批量改路径**——`rteImageDrag.ts` 支持拖拽并排，
    但批量选中多图后统一改名 / 改存储路径没有入口。落点：`pros/web/src/extensions/rteImage.ts`。（P2）
37. ⬜ **图片 OCR 文字提取进检索**——正文图片里的文字目前完全不可检索。
    落点：新增 `pros/web/src/utils/rteImageOcr.ts` + `pros/api/internal/service/knowledge_search.go`（切片侧）。（P1）
38. ⬜ **视频 / 音频的正文内时长与波形**——`rteAvPickDialog` 能插，
    但正文里只有播放器占位，没有时长与波形，也不支持音频转文字。落点：
    `pros/web/src/components/rte/RteAvPickDialog.vue`、`pros/web/src/extensions/rteImage.ts`。（P2）
39. ⬜ **图片压缩参数的统一策略**——`useMediaLibrary.ts` 有 `imageCompressOnInsert` 开关，
    但压缩质量 / 最大宽度只有默认值，没有统一的压缩策略配置。
    落点：`pros/web/src/components/rte/composables/useMediaLibrary.ts`、
    `pros/web/src/utils/rteViewPrefs.ts`。（P2）
40. ⬜ **素材库的孤儿清理与引用计数**——素材库图片存 `localStorage`
    （`metamatrix:rte-image-assets`），正文删了素材库里还留着。
    落点：`pros/web/src/components/rte/composables/useMediaLibrary.ts`（正文块引用扫描 → 标记未引用）。。（P2）

## 五、知识库内容与数据模型（41-50）

41. ✅ **文档 schema 版本号的迁移链**——写路径已接入 `pros/api/internal/service/doc_schema.go`。
    上限是 **2** 而不是 1：Y 模型画布的 payload 已经是 `schemaVersion: 2`，空迁移链不能把 1 改写成 2。
    缺失视为 1；1 和 2 原样保存（不重排 JSON）；高于 2 返回 `schema_too_new` 且不落库；
    读路径只告警。迁移函数表当前为空，有结构演进时往 `payloadMigrations` 登记即可。（P0）
42. ⬜ **知识库字段级权限**——`BlockPermissionPanel.vue` 是**块**级，
    但单个自定义字段（`DocProperties.vue` 的 `updateDocFields`）没有独立可见性。
    落点：`pros/api/internal/model/knowledge_v5.go`、`pros/web/src/components/knowledge/DocProperties.vue`。（P1）
43. ✅ **文档密级 / 保密等级的端到端**——文档头部「⋯ → 治理策略」打开
    `DocPolicyPanel.vue`：密级分段、冻结、保留天数、责任人、标签、定时发布（本地时间换 UTC）、
    评审流转。发布前会先把表单落库，避免责任人只写在界面上；保存时若阶段已在别处变化，不把阶段退回去。（P0）
44. ⬜ **文档责任人（owner）与到期复审**——`SpaceMembers.vue` 管的是空间角色，
    文档级的「谁负责、什么时候该复审」没有。落点：`pros/api/internal/model/knowledge_v3.go`
    （`kb_documents` 加字段，须按 AGENTS §9 登记）+ `pros/web/src/components/knowledge/DocProperties.vue`。（P1）
45. ⬜ **文档合并（两篇合成一篇）**——只有 `copyNode` / `DeleteNode`，
    没有「合并 A + B，保留 A 的身份、吸收 B 的内容与子节点」。落点：
    `pros/api/internal/service/documents_clone_test.go` 所在包（`documents.go` 需新增 `MergeDocuments`）。（P1）
46. ⬜ **文档拆分为多篇（按标题切分）**——反向能力，同样缺失。
    落点：`pros/api/internal/service/documents.go`（`SplitDocument`，按 h1/h2 切块并重建块 ID）。（P2）
47. ⬜ **块级引用统计（谁引用了我）**——`DocBackrefs.vue` 有反向引用列表，
    但没有「引用计数」与「引用链深度」，无法判断一个块是不是核心枢纽。
    落点：`pros/web/src/components/knowledge/DocBackrefs.vue` + `pros/api/internal/service/page_references.go`。（P2）
48. ⬜ **文档到期 / 归档提醒**——`retention/due` 有接口但只是被动查询，没有到期推送。
    落点：`pros/api/internal/service/knowledge_v2.go`（保留期）+ 新增定时任务入口
    （`cmd/server/main.go` 已有 `publish/due` 的定时调用范式可仿）。（P1）
49. ⬜ **文档「工作区状态」的服务端同步缺少冲突可视化**——`kbWorkspaceSync.ts` 做了三方合并，
    但冲突时用户看不到「哪几项冲突、选了谁」。落点：`pros/web/src/utils/kbWorkspaceSync.ts`、
    `pros/web/src/components/knowledge/KbWorkbench.vue`。（P2）
50. ⬜ **子空间 / 嵌套空间**——`kb_spaces` 是平铺的（`listKnowledgeSpaces`），
    一个空间不能再分组。落点：`pros/api/internal/model/knowledge_v3.go`（`parent_id` 列）、
    `pros/web/src/api/knowledge.ts`。（P2）

## 六、检索与问答（51-60）

51. ⬜ **向量索引的手动重建入口**——`api/knowledge_v6.ts` 的 `indexDocument` **前端零调用**，
    索引坏了只能等定时任务。落点：`pros/web/src/components/knowledge/SpaceHome.vue`
    （属性看板旁加「重建索引」按钮 + 进度条）。（P1）
52. ⬜ **检索命中在正文内高亮定位**——`kbDeep.ts` 的 `highlightParts` 能在结果列表里标命中词，
    但点进文档后没有在正文里滚到命中位置并高亮。落点：`pros/web/src/components/knowledge/DocView.vue`
    （接 `chunk.start/end` 偏移）。（P1）
53. ⬜ **检索历史与目录视图的跨端同步**——`rememberSearch` / `saveCatalogView` 走服务端，
    但「最近打开」走本机，两套「历史」语义不一致。落点：`pros/web/src/api/knowledgeExpand.ts`。（P2）
54. ⬜ **检索的拼写容错**——`kbSearchDsl.ts` 与后端 `knowledge_search.go` 都是精确匹配，
    输错一个字就零结果（零结果可解释性 v2 #60 提过，但**修复**没做）。
    落点：`pros/api/internal/service/knowledge_search.go`（编辑距离候选 + 「您是不是要找」提示）。（P1）
55. ⬜ **语义检索结果的引用可视化**——`semanticSearch` 返回 `snippet`，
    但没有标出「这句为什么被召回」的向量邻居。落点：`pros/web/src/components/knowledge/KbSearchPanel.vue`。（P2）
56. ⬜ **问答的作用域持久化**——`AiPanel.vue` 的语料范围（当前空间 / 全部项目）每次重置，
    用户上次选的范围不记得。落点：`pros/web/src/components/knowledge/AiPanel.vue` +
    `api/knowledgeWorkspace.ts`（工作区状态通道）。（P2）
57. ⬜ **检索结果按文档聚合 + 文档级评分**——现在是切片级平铺，
    同一文档的 10 条切片各占一行。落点：`pros/web/src/components/knowledge/KbSearchPanel.vue`
    + `pros/web/src/utils/kbDeep.ts`（`groupSearchHits` 已有，需加文档级聚合与权重）。（P1）
58. ⬜ **检索的「限定时间 / 作者 / 标签」维度**——`kbSearchDsl.ts` 支持关键字与字段条件，
    但没有时间范围与作者过滤的 UI 入口。落点：`pros/web/src/utils/kbSearchDsl.ts`、
    `pros/web/src/components/knowledge/KbSearchPanel.vue`。（P1）
59. ⬜ **问答的答案复用与「换个问法」**——同一问题反复问会重复走全流程，
    没有答案缓存与「相似问题推荐」。落点：`pros/api/internal/service/knowledge_v3.go`（`Ask`）+ 前端缓存层。（P2）
60. ⬜ **检索结果的「出处可信度」标注**——同一条切片可能来自旧版本或草稿，
    结果里没有「来自哪个版本 / 是否已归档」的提示。落点：`pros/api/internal/service/knowledge_search.go`。（P2）

## 七、分享、权限与合规（61-70）

61. ⬜ **分享链接的「静默失效」而非报错**——`kb_shares` 支持撤销，
    但被撤销后访问者看到的是错误页；应给出「链接已失效，作者已停止分享」的说明页。
    落点：`pros/web/src/views/ShareView.vue`。（P1）
62. ⬜ **分享口令的强度与轮换**——口令只存 SHA-256 摘要（v1 #71 ✅），
    但没有强度校验、也没有「改口令」入口。落点：`pros/web/src/components/knowledge/ShareDialog.vue`、
    `pros/api/internal/service/knowledge_share_export.go`（同包的分享服务）。（P1）
63. ⬜ **分享页的「谁在看」实时提示**——分享者看不到当前访客数与正在看的人。
    落点：`pros/api/internal/service/page_references.go`（`ListDocPresence` 已有服务端）+
    `pros/web/src/views/ShareView.vue`。（P2）
64. ⬜ **对外链点击的整页拦截改为细粒度**——`rteAutoLink.ts` 的外链确认策略是全局开关，
    无法按「同域免确认 / 外域确认」分级。落点：`pros/web/src/extensions/rteAutoLink.ts`、
    `pros/web/src/components/rte/RtePortals.vue`（水印弹窗里的外链白名单已在，
    可把同一份白名单接到点击拦截）。（P1）
65. ✅ **文档「复制正文」的服务端加固**——整段删掉正文会让只读查看失效，因此不做。
    `AllowCopy=false` 且角色不是 `edit` 时，`share_html.go` 剥掉 `data-block-id` 等可再导入的结构属性，
    保留图表 / 公式 / 裁剪等渲染属性。正文文本仍在响应里，见任务单残留风险。**（P0）**
66. ⬜ **空间级成员调岗 / 离职的权限回收**——`SpaceMembers.vue` 能增删，
    但没有「离职批量回收」入口，也没接组织架构变动。落点：
    `pros/web/src/components/knowledge/SpaceMembers.vue`、`pros/api/internal/service/knowledge_v3.go`。（P1）
67. ⬜ **审计日志的不可篡改链**——`doc_audit.go` 是普通追加表，
    没有哈希链 / 签名，管理员可改。落点：`pros/api/internal/service/doc_audit.go` + 新列（须登记表）。（P2）
68. 🟡 **分享页的爬虫防护与频率限制**——四条公开分享路由已挂 `RateLimitByIP`
    （默认 5 rps / 突发 20，超限 `42901`）。分享 token 不是 UUID，限流键按「IP × 接口类别」把 token 收成同一桶。
    爬虫 UA 识别仍未做。（P1）
69. ⬜ **合规导出清单（谁导了什么）**——`share.export` 事件已记录，
    但没有面向管理员的导出审计报表页。落点：`pros/web/src/components/knowledge/DocAudit.vue`。（P2）
70. ⬜ **数据保留期的自动化执行与到期清单 UI**——`retention/due` 只返回列表，
    保留期到了没有自动清理、没有「即将到期」提醒面板。落点：
    `pros/api/internal/service/knowledge_v2.go`、`pros/web/src/components/knowledge/SpaceHome.vue`。（P1）

## 八、导入、导出与格式互转（71-80）

71. ⬜ **导入附件为知识库节点**——`api/knowledge_v5.ts` 的 `importKnowledgeAttachment` **前端零调用**，
    附件只能作为正文里的附件块，不能变成目录里的独立节点。落点：
    `pros/web/src/components/knowledge/ImportDialog.vue`。（P1）
72. ⬜ **导入时的字段映射预设**（v2 #73 的**另一半**）——v2 写的是「源字段 → 目标属性 / 标签 / 负责人」，
    本条是**导入器的解析器版本记录**：`kb_documents` 没记「这份文档是用哪个版本的解析器导进来的」，
    解析器升级后无法复现历史导入结果。落点：`pros/api/internal/model/knowledge_v3.go`（加列）、
    `pros/api/internal/service/knowledge_import.go`。（P1）
73. ⬜ **导出的 HTML 自包含资源外链化**——`rteExportHtmlSingle.ts` 是单文件，
    但图片是远程 URL，离线打开即烂图；需要「内嵌 base64」或「资源包」开关。
    落点：`pros/web/src/utils/rteExportHtmlSingle.ts`。（P2）
74. ⬜ **导出的 PDF 嵌入字体**——PDF 走浏览器打印，中文字体不嵌入，
    换台机器就是豆腐块。落点：`pros/web/src/utils/rteExportPdf.ts`。（P1）
75. ⬜ **导出范围选择（选区 / 当前章节 / 全文）**——导出菜单没有范围选项，
    只能整篇导出。落点：`pros/web/src/components/rte/composables/useExport.ts`、
    `pros/web/src/components/rte/RtePortals.vue`。（P1）
76. ⬜ **导出的目录页 / 索引页**——`tocBlock.ts` 只在正文里插目录块，
    导出时没有生成独立的「目录 + 正文分节」结构。落点：`pros/web/src/utils/rteExportHtmlSingle.ts`、
    `pros/web/src/extensions/tocBlock.ts`。（P2）
77. ⬜ **PDF 的打印范围与页码范围**——`rtePrintTableHead.ts` 处理了表头重复，
    但「只打印第 3–8 页」这种页码范围没有。落点：`pros/web/src/utils/rteExportPdf.ts`。（P2）
78. ⬜ **导入导出往返的富文本保真度评分**——`rteMarkdown.roundtrip.test.ts` 只有 md↔html，
    没有「导出 → 再导入 → 差异对比」的保真度指标。落点：新增
    `pros/web/src/utils/rteRoundtrip.test.ts`。（P2）
79. ⬜ **导出任务的历史与重下**——`rteExportPrep.ts` 每次都重新生成，
    大文档导出没有任务记录、不能重新下载上一份。落点：`pros/web/src/utils/rteExportPrep.ts`
    + 服务端任务表（须按 AGENTS §9 登记）。（P2）
80. ⬜ **Office 文档的可编辑导入**——`knowledge_office_source.go` 只做在线预览源，
    docx/xlsx/pptx 不能转成可编辑的知识库文档。落点：`pros/api/internal/service/knowledge_office_source.go`
    + `knowledge_import.go`。（P1）

## 九、性能、可观测与工程化（81-90）

81. ⬜ **协同 Y.Doc 的 GC 与内存上限**——`components/knowledge/collab/yDocGC.ts` 已有 GC，
    但没有「会话内存超阈值时提示 + 强制压缩」的闸。落点：
    `pros/web/src/components/knowledge/collab/yDocGC.ts`。（P1）
82. ⬜ **目录树万级节点的分片加载**（v2 #41 的**另一角度**）——v2 讲的是渲染虚拟化，
    本条讲的是**接口层**：`getKnowledgeTree` 一次性返回整棵树，10 万节点时响应体巨大。
    落点：`pros/api/internal/service/knowledge.go`（`Tree`）+ `pros/web/src/api/knowledge.ts`（按目录逐层取）。（P1）
83. ⬜ **知识库页面的请求瀑布图与首屏预算断言**——`knowledgeColdStart.ts` 做了冷启动裁剪，
    但没有把「首屏请求数 ≤ 6」变成 CI 里会红的断言。落点：新增
    `pros/web/scripts/rte-a11y.mjs` 同级的 `pros/web/scripts/kb-budget.mjs`。（P2）
84. ⬜ **检索的慢查询日志与超时分级**——检索有 2s 超时降级，
    但没有把慢查询 SQL 记进日志，也没区分「慢」与「超」。落点：
    `pros/api/internal/service/knowledge_search.go`。（P1）
85. ⬜ **块级增量的写放大度量**——`doc_block_patch.go` 已上线，
    但没有统计「每次保存平均写多少块 / 多少字节」，无法证明写放大真的降了。
    落点：`pros/api/internal/service/doc_block_patch.go`（埋点）+ `pros/api/internal/service/doc_audit.go`。（P2）
86. ⬜ **协同的连接数与房间上限**——`collabBackpressure.ts` 管的是**单会话**背压，
    没有「同一文档在线人数上限 / 超过后只读降级」的服务端保护。
    落点：`pros/api/internal/service/collab.go`。（P1）
87. ⬜ **前端错误的 traceId 贯通**（v2 #88 的**收敛版**）——v2 提的是错误面板跳后端日志，
    本条只做**前端**：把 `rteErrorReporter.ts` 的错误上报接到统一入口，
    并在 UI 上显示可复制的 traceId。落点：`pros/web/src/utils/rteErrorReporter.ts`。（P1）
88. ⬜ **CI 里的知识库端到端冒烟**——`scripts/rte-*.mjs` 只覆盖富文本，
    「建空间 → 建文档 → 编辑 → 保存 → 检索 → 分享」这条主链路没有自动化。
    落点：新增 `pros/web/scripts/kb-smoke-e2e.mjs` + CI job。（P1）
89. ⬜ **本地开发环境的数据库种子脚本**——新同事拉起仓库后没有种子数据，
    知识库 / 多维表格 / 画布全是空。落点：新增 `pros/api/scripts/seed-dev.sql`（**不得**进生产）。（P2）
90. ⬜ **设计令牌与组件 API 的 lint 规则**——v2 #99 提的是「扫硬编码色值」，
    本条是**更严**的一层：禁止在 `components/knowledge/**` 与 `components/rte/**` 里
    新增 `el-dialog` / `el-message-box`（必须走 Telegram 规范的自绘弹窗）。
    落点：新增 `pros/web/scripts/check-dialog-usage.mjs` + CI。（P2）

## 十、知识组织与协作运营（91-100）

91. ⬜ **模板市场 / 团队模板共享**——`publishTemplate` 只发到当前项目，
    没有跨项目的团队模板库与「一键套用 + 变量」流程。
    落点：`pros/web/src/views/TemplateCenterView.vue`、`pros/api/internal/service/knowledge_v2.go`。（P1）
92. ⬜ **模板的版本与差异**——模板改了以后，已创建的文档不知依据哪一版。
    落点：`pros/api/internal/model/knowledge_v3.go`（模板版本列）+ `pros/web/src/components/knowledge/docTemplates.ts`。（P2）
93. ⬜ **子空间 / 知识库的可见范围继承**（与 v2 #65 的**区别**）——v2 #65 讲的是**权限角色**继承，
    本条讲的是**可见范围**（空间 / 项目 / 私有）在嵌套结构里的继承与覆盖可视化。
    落点：`pros/web/src/components/knowledge/BlockPermissionPanel.vue`。（P2）
94. ⬜ **空间级的「最近变更」动态流**——`SpaceHome.vue` 有「最近活动」列表，
    但没有按人 / 按类型过滤，也没有订阅式推送。落点：
    `pros/web/src/components/knowledge/SpaceHome.vue`、`pros/web/src/api/knowledge.ts`（`listKnowledgeEvents`）。（P2）
95. ⬜ **文档的「负责人交接」**——文档移交（owner 变更）没有留痕与确认流程，
    涉及权限与审计。落点：`pros/api/internal/service/knowledge.go`（`TransferDocument` 已在，
    但缺交接确认与审计事件）。（P2）
96. ⬜ **知识库的 onboarding 引导**——新建空间后是空的，没有「推荐先做这三件事」
    之类的引导。落点：`pros/web/src/components/knowledge/SpaceHome.vue`（空态设计）。（P2）
97. ⬜ **评论 / 批注的归档与清理**——评论只增不减，没有「已解决超过 N 天自动归档」，
    侧栏长期堆积。落点：`pros/api/internal/service/knowledge_v5.go`（评论表）、
    `pros/web/src/components/knowledge/DocComments.vue`。（P2）
98. ⬜ **会议纪要 → 任务 → 回链文档的闭环**——`MeetingMinutesDialog.vue` 能生成纪要存成文档，
    但纪要里的待办不能一键转成任务并回链到责任人。落点：
    `pros/web/src/components/knowledge/MeetingMinutesDialog.vue`、
    `pros/api/internal/service/knowledge_v3.go`（`BuildMeetingMinutes`）。（P1）
99. ⬜ **写作助手的多形态输出**——`WriteAssist.vue` 只做「续写」，
    缺「改写 / 扩写 / 缩写 / 润色 / 换语气」五种常用动作。
    落点：`pros/web/src/components/knowledge/WriteAssist.vue`、
    `pros/web/src/api/knowledge_v6.ts`（`suggestWriting` 需加 `mode` 参数）。（P1）
100. ⬜ **文档结构化大纲作为导航数据源**——`getDocStructure` 只被 `DocProperties.vue`
     当统计用；它本可以成为「全文大纲 + 章节字数 + 块数」的统一导航源，
     并支撑大纲面板、目录页、检索定位三处复用。落点：
     `pros/web/src/api/knowledge_v6.ts`、`pros/web/src/components/knowledge/DocOutlinePanel.vue`。（P1）

## 统计与建议

- 分级：`P0` 3 条（#41 / #43 / #65，本轮已落地）· `P1` 57 条 · `P2` 40 条；
  状态：`✅` 3 条（#41 / #43 / #65）· `🟡` #68（IP 限流已接，爬虫识别未做）· 其余仍按条目标记未做。
- 与 v1 / v2 的关系：本版 **0 条**与 v1 的 59 条已落地能力重复，也 **0 条**与 v2 的 100 条未做项重复；
  #23 / #24 / #30 / #52 / #82 / #87 / #93 等与 v2 有主题交集，但落点文件与改造内容不同（已在条目内注明）。
- 建议先做的 Top 8（互相独立、收益明确）：
  1. **#65 分享页服务端裁剪正文**（安全，当前「禁止复制」只挡前端，正文仍可被抓）
  2. **#43 文档密级策略接进 UI**（安全，`putDocPolicy` 前后端已有，只差一个入口）
  3. **#41 文档 schema 版本与迁移链**（数据安全，后续所有结构演进的地基）
  4. **#82 目录树接口层分片**（性能，10 万节点时响应体直接爆）
  5. **#52 检索命中在正文内高亮定位**（体验，改动小、感知强）
  6. **#18 全库替换走增量通道**（功能缺口，但必须基于 `doc_block_patch` 实现）
  7. **#86 协同房间人数上限 + #81 Y.Doc 内存闸**（稳定性，长会话必踩）
  8. **#88 知识库主链路 CI 冒烟**（工程，当前富文本有 e2e、知识库主链路没有）

## 跳过了什么 / 没检查什么 / 风险

- **跳过了**
  - v1 已标 ✅ 的 59 项、v2 已列的 100 项、Base 专项清单的全部条目；
  - `utils/hundredFeatures.ts` / `utils/kbHundred.ts` 两个 demo 桩里已列但未接 UI 的 100+ 功能点
    （它们本身是「假数据演示」，列进来会重复 v2 的口径）；
  - 视觉设计层面的美化工单（配色、间距、动效），这些走 `docs/design/telegram-design-system.md` 的规范约束，
    不适合当「知识点」列。
- **没检查**
  - 飞书 / Notion 当前线上版本的逐项实测（无租户凭证），本版的差距对照只基于仓库内
    `docs/rte-feishu-gap.md` / `docs/rte-feature-matrix.md` 的历史记录与本轮代码核对；
  - 移动端真机手势与真实系统输入法；
  - Postgres → SQLite 影子迁移在生产数据量下的耗时；
  - `docs/_sources` 与 `docs/acceptance` 下的历史验收记录（只读未逐条对照）。
- **风险**
  - #41（schema 版本）、#45 / #46（合并拆分）、#42（字段级权限）都会动表结构或正文主键规则，
    必须按 AGENTS §9 走「模型 → `table_registry.go` 登记 → `AutoMigrate` → `ensure*Schema` →
    重生成 `docs/db-tables.json` → 跑守卫测试」，且改名/加列迁移要排在 `AutoMigrate` 之前；
  - #18 全库替换是批量改写正文的高危操作，建议与 #41 一起做，先有 schema 版本与回滚点再放开；
  - #65 服务端裁剪会改变分享接口的返回体，属于**破坏性契约变更**，需与 #69 合规导出清单同步推进。
