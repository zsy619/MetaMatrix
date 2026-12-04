# 知识库 / 富文本编辑器 深度优化知识点清单 v2（100 条）

> 生成日期：2026-12-04　基线：`main` @ `4fbc5e9e`
> 与 [kb-rte-optimization-checklist.md](./kb-rte-optimization-checklist.md)（上一版 100 条，含 59 条已落地）**不重复**：
> 本版只写「还没做 / 做得不够」的点，上一版已标 ✅ 的能力不再出现。
> 标注：`⬜` 未做 · `🟡` 有桩/半成品需补齐 · `✅` 本轮复核确认已具备（仅作衔接说明）
> 优先级：`P0` 用户可见失败或数据风险 · `P1` 体验/能力缺口 · `P2` 工程与治理

## 一、文档内容模型与块语义（1-10）

1. ⬜ **正文事实源从 HTML 升级为「块 JSON + HTML 派生视图」**——HTML 不利于块级 AI 改写与结构化检索，应以块 JSON 为准、HTML 为渲染产物。落点：`pros/api/internal/model/knowledge_v3.go`（`kb_documents.current_data`）、`pros/web/src/components/rte/composables/useRteExtensions.ts`。验收：同一文档可同时产出 HTML / Markdown / Docx 三种产物且互不污染。（P0·路线级）
2. ⬜ **块级增量保存**——只写变更块的 patch，而不是每次整篇 `current_data` 重写，降低写放大与协同冲突半径。落点：`pros/web/src/stores/document.ts`、`pros/api/internal/service/knowledge.go`（文档保存服务）。验收：改 1 段落的请求体不随文档长度线性膨胀。（P0）
3. ⬜ **引用重映射（remap）**——复制 / 移动 / 拆分文档时，同步改写正文里指向被移动块的引用与反链，不留死引用。落点：`pros/web/src/utils/rteBlockRef.ts`、`pros/web/src/utils/rteBlockClipboard.ts`。验收：复制含交叉引用的文档后，目标文档内引用全部指向副本且原文档引用不变。（P0）
4. ⬜ **文档状态机**——草稿 / 评审中 / 已发布 / 已归档四态，节点上显示状态徽标，并限制「已发布」文档的直接编辑。落点：`pros/api/internal/model/knowledge_v3.go`、`pros/web/src/components/knowledge/KnowledgeTree.vue`。验收：已发布文档进入编辑需显式「退回草稿」，状态在树与列表一致可见。（P1）
5. ⬜ **自定义属性的类型化 schema + 校验引擎**——属性支持必填 / 数值范围 / 唯一 / 正则 / 选项枚举，保存时阻断并定位到具体属性行。落点：`pros/api/internal/model/knowledge_v5.go`（文档属性）、`pros/web/src/components/knowledge/DocProperties.vue`。验收：非法属性值保存返回 422 并在面板高亮该字段。（P1）
6. ⬜ **敏感信息命中定位到块**——`scanSensitiveText` 只出文本结论，需把命中位置映射回 block / 字符区间并在侧栏逐条跳转。落点：`pros/api/internal/service/knowledge_v2.go`（`ScanSensitiveText`）、`pros/web/src/components/knowledge/DocAudit.vue`。验收：命中项点击后定位到正文对应句并高亮。（P1）
7. ⬜ **版本差异升级为块级 diff**——现有版本对比是整篇文本 diff，应按块切分并保留块 ID，才能做「只回滚这一块」。落点：`pros/api/internal/service/knowledge_v2.go`（`DiffDocVersions`）。验收：版本对比视图按块分组，可单块恢复且不影响其它块。（P1）
8. ⬜ **文档语言 / 阅读方向元数据**——zh / en / ja + RTL 段落方向，供断词、拼写检查与导出排版使用。落点：`pros/api/internal/model/knowledge_v3.go`、`pros/web/src/components/rte/styles/editor.global.css`。验收：同一文档内中英段落与希伯来语段落各自按语言规则断行。（P2）
9. ⬜ **统计口径统一**——列表页展示的字数 / 阅读时长明确是「正文净字数」还是「含附件与评论」，与导出统计、图谱统计共用一套口径函数。落点：`pros/web/src/utils/rteWordStats.ts`、`pros/web/src/components/knowledge/SpaceHome.vue`。验收：三处统计对同一文档给出同一数字。（P1）
10. ⬜ **style 属性白名单**——正文里的 `style` 只允许受控属性（对齐 / 缩进 / 底色），其余在解析阶段剥离，避免外来 HTML 带进任意样式污染排版。落点：`pros/web/src/utils/rtePasteClean.ts`、`pros/web/src/utils/rteContent.ts`。验收：粘贴含 `position:fixed` 的 HTML 后正文无该样式且版式不塌。（P1）

## 二、编辑器内核与交互（11-20）

11. ⬜ **智能粘贴合并**——粘贴多段内容时自动去掉冗余空行、续接同结构列表、合并相邻同格式段落。落点：`pros/web/src/extensions/rteMarkdownInputRules.ts`、`pros/web/src/components/rte/composables/useRteExtensions.ts`（`transformPastedHTML`）。验收：从飞书粘 20 段带空行正文，落库段落数与源一致且无连续空段。（P1）
12. ⬜ **外部资源拖入正文**——从目录树 / 模板 / 素材库把文档或图片拖进正文，落点高亮并插为同步块 / 图片块。落点：`pros/web/src/components/rte/extensions/`（块拖拽）、`pros/web/src/components/rte/RteDocumentBody.vue`。验收：拖入后生成合法块且可撤销。（P1）
13. ⬜ **源码视图双向同步**——`RteSourceCodeEditor` 目前只读，改源码需能安全回流富文本并保住光标位置。落点：`pros/web/src/components/rte/RteSourceCodeEditor.vue`。验收：源码改标题后切回正文立即生效，且不丢选区。（P1）
14. ⬜ **评论 @ 提醒与站内通知**——评论正文支持 @ 成员，触发站内信与未读角标。落点：`pros/web/src/components/rte/CommentThreadPanel.vue`、`pros/api/internal/model/knowledge_v5.go`（评论表）。验收：被 @ 人未读计数 +1，点开定位到评论线程。（P1）
15. ⬜ **修订视图按人过滤**——建议模式已有接受 / 拒绝，需补「只看我的改动」「按作者筛选」与批量按人处理。落点：`pros/web/src/extensions/`（suggestionMode）、`pros/web/src/components/rte/RteDocumentBody.vue`。验收：切换作者后仅该作者的修订标记可见。（P2）
16. 🟡 **分享页与编辑器排版完全同源**——`.rte-doc-surface` 已共用，但分享页的纸张、页眉页脚、表格与图片样式仍需逐项对齐。落点：`pros/web/src/components/knowledge/SharedCanvasView.vue`。验收：同一文档在分享页与编辑器截图 diff 只差外框。（P1）
17. 🟡 **选区 AI 改写接真实模型**——选区气泡「改写选区」目前是本地 stub，应接 `askKnowledgeFollowUp` 通道并以块级替换写回。落点：`pros/web/src/components/rte/RteSelectionBubble.vue`、`pros/web/src/api/knowledge.ts`。验收：改写结果进正文可撤销，原文在版本历史里可回溯。（P1）
18. ⬜ **块类型转换器**——表格 / 图表 / 代码 / 列表 / 引用之间互转，带「内容可映射才允许」的判定。落点：新增 `pros/web/src/utils/rteBlockConvert.ts`。验收：表格转图表失败时给出不可转换原因而非静默降级。（P2）
19. ⬜ **块级引用卡片**——正文里可引用另一文档的**具体块**（不只整篇），插入可点击卡片并在源文档变化时标记过期。落点：`pros/web/src/extensions/syncBlock.ts`（现为整篇快照）。验收：源块改动后卡片显示「源已更新」并可一键刷新。（P1）
20. ⬜ **正文粘贴图片自动压缩**——粘贴 / 拖入的位图自动转 WebP 并限制宽度，同时保留原图可点开。落点：`pros/web/src/utils/rtePasteImage.ts`、`pros/web/src/extensions/rteImage.ts`。验收：粘贴 8MB 手机截图后正文体积 < 300KB 且清晰度可接受。（P1）

## 三、表格与公式（21-30）

21. ⬜ **RTE 表格条件格式**——色阶 / 图标集 / 公式规则（多维表格已有 `conditionalFormat`，富文本表格缺）。落点：新增 `pros/web/src/extensions/rteTableConditional.ts`。验收：数值列设色阶后单元格底色随值变化且导出保留。（P1）
22. ⬜ **多列稳定排序**——`rteTableSort` 只支持单列，需支持「主列 + 次列」并保证等值行相对顺序稳定。落点：`pros/web/src/utils/rteTableSort.ts`。验收：同值行在两次排序后顺序不变。（P2）
23. ⬜ **完整运算符筛选面板**——现为关键词隐藏行，需补 = ≠ > ≥ < ≤ 包含 属于 为空 日期区间。落点：`pros/web/src/utils/rteTableFilter.ts`、`pros/web/src/components/rte/RteTableEnhanceBar.vue`。验收：数值列按 > 50 过滤只剩命中行，且过滤态不丢。（P1）
24. ⬜ **Excel 复制粘贴自动成表**——从 Excel / 表格软件复制的 TSV 自动转换为富文本表格并保留合并单元格语义。落点：`pros/web/src/utils/rteTableGrid.ts`、`pros/web/src/components/rte/composables/useRteExtensions.ts`。验收：粘贴 3×4 区域生成 3 行 4 列表格，Tab 分隔被正确切分。（P1）
25. ⬜ **公式函数提示面板**——输入 `=` 时列出可用函数、参数签名与示例。落点：新增 `pros/web/src/utils/rteFormulaSuggest.ts`，接入 `pros/web/src/components/rte/RteTableFormulaBar.vue`。验收：输入 `=SU` 弹出 SUM/AVERAGE 候选，选中自动补全参数名。（P2）
26. ⬜ **跨表引用与依赖追踪**——命名区域目前只支持本表；需支持跨表引用，并画出公式依赖链（谁引用了我）。落点：`pros/web/src/utils/rteTableNamedRange.ts`、`pros/web/src/utils/rteTableFormula.ts`。验收：A 表公式引用 B 表区域，改 B 后 A 自动重算并标出依赖边。（P2）
27. ⬜ **单元格批注 / 备注**——表格单元格可挂评论，显示小角标，悬停看内容。落点：新增 `pros/web/src/extensions/rteTableComment.ts` + `kb_doc_comments` 扩展字段。验收：批注在导出 HTML 中降级为脚注文本。（P2）
28. ⬜ **列宽拖拽手柄**——RTE 表格列宽只存 `colwidth` 无拖拽交互（Base 网格已有）。落点：`pros/web/src/utils/rteTableWidth.ts`。验收：拖拽后列宽写回 HTML 并可撤销。（P1）
29. ⬜ **表格跨页不断行**——打印 / PDF 时禁止单行被页边界截断，行内元素不可分页。落点：`pros/web/src/utils/rtePrintTableHead.ts`、`pros/web/src/components/rte/styles/` 打印样式。验收：打印预览中无「半行跨页」。（P2）
30. ⬜ **内嵌多维表格块双向写回**——`databaseBlock` / `baseEmbed` 已有，需支持在文档内改行并写回 Base，写回冲突时给出行级提示。落点：`pros/web/src/extensions/databaseBlock.ts`、`pros/web/src/extensions/baseEmbed/`。验收：文档内改一行，Base 列表同步且产生一条审计。（P1）

## 四、协同与版本（31-40）

31. ⬜ **三方合并编辑器**——`conflictParagraphs` 只标红冲突，需给出「以我为准 / 以对方为准 / 手工合并」的三方合并视图。落点：`pros/web/src/components/knowledge/conflictParagraphs.ts`。验收：合并后可保存，冲突计数归零。（P1）
32. ⬜ **协同会话录制与回放**——记录会话内的块级操作序列，可回放任意时间点的文档状态用于复盘。落点：`pros/api/internal/model/knowledge_v6.go`（`kb_crdt_updates` 旁路）、`pros/web/src/components/knowledge/collab/`。验收：选一个时间点能还原当时的正文快照。（P2）
33. ⬜ **变更集定时汇总**——`collabChangeSet` 已能聚类变更，需补「每日 / 每周汇总」推送（站内信 + 邮件降级）。落点：`pros/web/src/components/knowledge/collab/collabChangeSet.ts`。验收：定时任务产出汇总条目并对未读者计数。（P2）
34. ⬜ **版本自动命名**——自动存档点用内容摘要命名（如「补充财务章节」），不再一律「自动保存」。落点：`pros/api/internal/service/knowledge_v2.go`（`SaveDocVersion`）、`pros/web/src/components/knowledge/DocVersions.vue`。验收：新版本名可读且不重复。（P2）
35. ⬜ **版本保留策略可配置**——目前自动版本上限硬编码 15 条，应支持按空间 / 时间 / 用户配置保留期与清理。落点：`pros/api/internal/service/knowledge_v2.go`。验收：策略生效后过期版本被清理且留审计。（P1）
36. ⬜ **离线队列条目级处置**——离线队列可整体重放，需支持逐条「合并 / 丢弃 / 重试」并显示冲突预判。落点：`pros/web/src/components/knowledge/collab/collabOfflineQueue.ts`。验收：丢弃某条后服务端状态与本地一致。（P1）
37. ⬜ **只读域随模板继承**——`BlockPermissionPanel` 支持块级权限，需支持模板中标记的只读段落随模板创建一并继承。落点：`pros/web/src/components/knowledge/BlockPermissionPanel.vue`、`pros/web/src/components/knowledge/docTemplates.ts`。验收：由模板创建的文档中只读块不可编辑。（P1）
38. ⬜ **在场成员角色着色**——在线名单按 owner / editor / commenter / viewer 给不同标记与颜色，而非统一光标色。落点：`pros/web/src/components/knowledge/collab/`。验收：四种角色在名单与光标上可区分。（P2）
39. ⬜ **审计与版本双向打通**——从审计条目直接跳到「该时刻的版本快照」，从版本回看「这一段是谁改的」。落点：`pros/api/internal/service/knowledge_v2.go`（审计列表）、`pros/web/src/components/knowledge/DocAudit.vue`。验收：两条跳转链路都能落地到具体块。（P1）
40. ⬜ **协同 WebSocket 背压与降级**——消息积压时自动降级为 HTTP 轮询并提示，避免长会话卡死。落点：`pros/web/src/components/knowledge/collab/`（Hocuspocus provider 配置）。验收：人为断网 / 限速后恢复能收敛到同一状态。（P0）

## 五、知识组织与目录树（41-50）

41. ⬜ **目录树万级节点虚拟滚动**——节点多时按可视区渲染，避免一次性铺 DOM。落点：`pros/web/src/components/knowledge/KnowledgeTree.vue`、`pros/web/src/utils/knowledgeTreeFilter.ts`。验收：5000 节点下滚动帧率 ≥ 50fps。（P1）
42. ⬜ **层级标签体系**——标签支持层级 / 颜色 / 批量打标 / 合并重命名，标签本身也可被检索。落点：`pros/api/internal/model/knowledge_v3.go`（标签表）、`pros/web/src/components/knowledge/KnowledgeTree.vue`。验收：标签合并后旧文档引用自动迁移。（P1）
43. ⬜ **置顶区**——收藏 / 常用文档支持置顶并单独成区，与手动排序并存。落点：`pros/web/src/components/knowledge/KnowledgeTree.vue`、`pros/web/src/api/knowledge.ts`。验收：置顶项在四视图切换后位置稳定。（P1）
44. ⬜ **回收站恢复预览**——恢复前可预览文档内容、原目录位置与原引用关系。落点：`pros/web/src/components/knowledge/FolderPanel.vue`、`pros/api/internal/service/knowledge.go`（`ListTrash`）。验收：预览内容与恢复后一致。（P2）
45. ⬜ **空间级容量与配额看板**——统计存储 / 节点 / 媒体占用，给出清理建议与超限预警（当前配额只存在于 demo 桩）。落点：`pros/api/internal/service/knowledge_v2.go`（`SpaceSummary`）、`pros/web/src/components/knowledge/SpaceHome.vue`。验收：占用与实际文件大小对得上，超限有提示条。（P1）
46. ⬜ **相似文档去重合并向导**——`listSimilarDocs` 已能找相似，需给合并入口（保留哪个、合并标签 / 评论 / 引用）。落点：`pros/web/src/api/knowledge.ts`、`pros/web/src/components/knowledge/SpaceHome.vue`。验收：合并后被删文档的入链全部改指向保留文档。（P1）
47. ⬜ **跨空间引用**——A 空间文档引用 B 空间文档时，按被引用者权限二次校验，权限撤销即降级为「无权查看」占位。落点：`pros/web/src/utils/rteCrossDoc.ts`、`pros/web/src/api/knowledge.ts`。验收：撤销权限后引用处不再泄露标题。（P0）
48. ⬜ **模板变量占位**——模板支持 `{{作者}}` `{{日期}}` `{{项目}}` 变量，创建时填写并回填。落点：`pros/web/src/components/knowledge/docTemplates.ts`、`pros/web/src/api/knowledge.ts`（模板 CRUD）。验收：同一模板创建两份文档，变量取值不同且互不影响。（P1）
49. ⬜ **目录树与多维表格双向对齐**——表格行可「另存为知识库节点」，节点也可反查其表格行，统一一处管理。落点：`pros/web/src/components/knowledge/KnowledgeTree.vue`、`pros/web/src/modules/base/`。验收：任一侧改动后另一侧引用同步更新。（P2）
50. ⬜ **空间健康度诊断与一键修复**——在现有质量体检之上加空间级诊断（孤儿文档 / 无标题文档 / 重复标签 / 超期未更新），给一键修复入口。落点：`pros/api/internal/service/knowledge_v4.go`（`QualityAudit`）、`pros/web/src/components/knowledge/SpaceHome.vue`。验收：诊断项可一键处理并记录审计。（P1）

## 六、检索与问答（51-60）

51. ⬜ **命中结果的权限二次过滤**——切片命中后再按文档 / 空间权限过滤，避免越权召回泄露片段。落点：`pros/api/internal/service/knowledge_search.go`、`pros/api/internal/service/knowledge_scope.go`。验收：无权限文档的切片不进入结果且计数同步扣除。（P0）
52. ⬜ **检索结果导出**——把命中片段导出为 Markdown / CSV，带来源与块锚点。落点：`pros/web/src/api/knowledge.ts`、`pros/web/src/utils/kbSearchDsl.ts`。验收：导出文件每条含标题 + 片段 + 可点链接。（P2）
53. 🟡 **检索保存为订阅**——`kbHundred` 有 `saveSearch` 桩，需接真实接口：保存查询条件并定期推送新增命中。落点：`pros/api/internal/service/knowledge_search.go`、`pros/web/src/components/knowledge/KbSearchPanel.vue`。验收：订阅在有新增命中时产生一条通知。（P2）
54. ⬜ **中英混排分词与同义词扩展**——建立停用词 / 同义词 / 领域词表，提升中文短词与中英混排召回。落点：`pros/api/internal/service/knowledge_search.go`。验收：给定查询的召回率在固定样本集上提升可量化（≥10%）。（P1）
55. ⬜ **命中片段上下文窗口扩展**——返回命中前后各 N 段（含所在表格上下文），答案不再只有孤句。落点：`pros/api/internal/service/knowledge_search.go`。验收：返回体带 `contextBefore/contextAfter` 且长度可控。（P1）
56. ⬜ **问答答案脚注回源**——答案里的引用编号可点击跳到原文对应句并高亮，而非只给文档名。落点：`pros/web/src/api/knowledge.ts`（`askKnowledgeSpace`）、`pros/web/src/components/knowledge/AiPanel.vue`。验收：点脚注跳转并高亮该句。（P1）
57. ⬜ **检索 DSL 与 Base 筛选共享语义**——同一条件对象渲染成 DSL 文本与表格筛选两种 UI，避免两套语法漂移。落点：`pros/web/src/utils/kbSearchDsl.ts`、`pros/web/src/modules/base/query/`。验收：同一条件在两处求值结果一致。（P1）
58. ⬜ **问答的作用域选择**——问答可指定「当前空间 / 指定空间 / 指定标签 / 排除某空间」，而不是默认全项目。落点：`pros/web/src/components/knowledge/AiPanel.vue`、`pros/api/internal/service/knowledge_v3.go`。验收：作用域切换后答案引用文档集合随之变化。（P1）
59. ⬜ **检索结果去重与折叠**——同一文档的多条切片折叠为一条，可展开看全部命中。落点：`pros/web/src/components/knowledge/KbSearchPanel.vue`。验收：结果计数显示文档数与命中数两个口径。（P2）
60. ⬜ **零结果可解释性**——区分「被停用词过滤 / 无权限 / 库中无此词 / 命中但正文为空」四种原因分别提示。落点：`pros/api/internal/service/knowledge_search.go`。验收：前端提示语与后端 `reason` 字段一一对应。（P2）

## 七、分享、权限与合规（61-70）

61. ⬜ **分享链接有效期**——支持设置过期时间，过期后接口直接拒绝并给出明确原因。落点：`pros/api/internal/model/knowledge_v3.go`（`kb_shares`）、`pros/api/internal/service/knowledge.go`（分享服务）。验收：过期链接返回 410 而非 404 模糊错误。（P1）
62. ⬜ **分享访问统计**——记录访问者、时间、来源 IP（脱敏），分享者可自查「谁看过」。落点：新增 `kb_share_visits` 表（按 AGENTS §9 登记到 `internal/model/table_registry.go`）。验收：分享详情页可见访问流水（脱敏 IP）。（P2）
63. ⬜ **分享页动态水印**——水印叠加访问者标识（邮箱 + 时间），比编辑器水印更贴分享场景。落点：`pros/web/src/utils/rteWatermark.ts`、`pros/web/src/components/knowledge/SharedCanvasView.vue`。验收：水印随访问者变化且截图可见。（P2）
64. ⬜ **分享导出格式白名单**——按分享链接限制可导出格式（只读链接禁导出、只允许 PDF 等）。落点：`pros/api/internal/service/knowledge.go`（分享校验）、`pros/web/src/components/rte/RtePortals.vue`（导出菜单）。验收：越权导出接口直接报错并写审计。（P0）
65. ⬜ **空间级权限继承链**——空间默认权限，子文档可覆盖，继承关系可视化。落点：`pros/api/internal/model/knowledge_v3.go`、`pros/web/src/components/knowledge/SpaceMembers.vue`。验收：权限面板显示「继承自 XX 空间」，覆盖后立即生效。（P1）
66. ⬜ **外链打开统一出口审计**——正文外链点击统一走一个出口，记录谁在何时打开了哪个域名。落点：`pros/web/src/extensions/rteAutoLink.ts`、`pros/api/internal/service/knowledge.go`（审计）。验收：审计列表可按域名筛选。（P2）
67. ⬜ **审计日志多维检索与导出**——按人 / 对象 / 时间窗 / 动作筛选，并导出 CSV。落点：`pros/web/src/components/knowledge/DocAudit.vue`、`pros/api/internal/service/knowledge_v2.go`。验收：筛选条件可组合，导出与筛选结果一致。（P1）
68. ⬜ **导出前自动脱敏执行器**——按《知识库数据留存与脱敏规范》在导出时遮蔽手机号 / 身份证 / 银行卡，并提示已脱敏字段数。落点：`pros/web/src/utils/rteExportPrep.ts`、`docs/知识库数据留存与脱敏规范.md`。验收：导出文件中敏感串被替换且面板显示脱敏统计。（P1）
69. ⬜ **「忘记我」清理通道**——按用户清理其创建内容中的可识别信息（保留内容、清身份）。落点：`pros/api/internal/service/knowledge.go`、`docs/知识库数据留存与脱敏规范.md`。验收：清理有审计且不可逆提示明确。（P2）
70. ⬜ **分享会话超时与二次校验**——闲置超时自动失效，敏感分享可要求口令二次验证。落点：`pros/api/internal/service/knowledge.go`（分享校验）。验收：超时后再操作需重新验证。（P2）

## 八、导入、导出与格式互转（71-80）

71. ⬜ **导入内容逐条勾选与映射**——导入前展示解析结果（标题树 / 表格 / 图片数），可勾选保留并映射到目标目录与属性。落点：`pros/web/src/components/knowledge/ImportDialog.vue`、`pros/web/src/utils/rteImportReport.ts`。验收：勾选后只导入选中项，报告与实际条数一致。（P1）
72. ⬜ **CSV / Excel 导入多维表格并推断列类型**——自动推断文本 / 数字 / 日期 / 布尔，可手工纠正后再落库。落点：`pros/web/src/components/knowledge/ImportDialog.vue`、`pros/api/internal/base/`（字段类型注册）。验收：推断错误可在导入前改，落库类型与界面一致。（P1）
73. ⬜ **导入字段映射预设**——把「源字段 → 目标属性 / 标签 / 负责人」的映射存为预设，批量复用。落点：`pros/web/src/components/knowledge/ImportDialog.vue`、`pros/web/src/api/knowledge.ts`。验收：第二次导入可一键套用上次的映射。（P2）
74. ⬜ **导出 HTML 保留锚点回跳**——导出后链接可定位到对应块（生成块 ID 锚点表）。落点：`pros/web/src/utils/rteExportHtmlSingle.ts`。验收：导出文件中每个块有稳定锚点，目录链接可跳转。（P2）
75. ⬜ **PDF 附件打包**——导出 PDF 时把正文引用的附件以附录形式打包（可选清单 / 内嵌）。落点：`pros/web/src/utils/rteExportPdf.ts`、`pros/web/src/utils/rteExportPrep.ts`。验收：附录按正文引用顺序排列。（P2）
76. ⬜ **可交互 HTML 导出**——保留折叠块与评论线程，导出的单文件在浏览器里可展开、可看讨论。落点：`pros/web/src/utils/rteExportHtmlSingle.ts`。验收：导出文件里折叠块可展开、评论可见。（P2）
77. ⬜ **全格式互转回归矩阵**——md ↔ html ↔ docx ↔ pdf ↔ epub 双向结构等价测试，纳入 CI。落点：`pros/web/src/utils/rteMarkdown.roundtrip.test.ts`（现仅 md↔html）。验收：新增 5 条往返用例并接入 `vitest run`。（P1）
78. ⬜ **许可与来源标记贯穿导出**——文档 / 块 / 附件可带许可（内部 / CC-BY / 保密），导出时保留声明。落点：`pros/api/internal/model/knowledge_v3.go`（文档属性）、`pros/web/src/utils/rteExportPrep.ts`。验收：导出头部含来源与许可声明。（P2）
79. ⬜ **附件与正文引用一致性巡检**——正文已删除但附件仍在（或反之）时给出清理提醒。落点：`pros/web/src/components/knowledge/AttachmentPanel.vue`、`pros/api/internal/service/knowledge.go`。验收：巡检结果列出孤儿附件并支持一键清理。（P1）
80. ⬜ **导出任务可观测面板**——导出成功率 / 耗时 / 失败原因 / 队列长度可查。落点：`pros/web/src/utils/rteExportPrep.ts`、`pros/web/src/components/rte/RtePortals.vue`（导出菜单）。验收：失败导出给出可复制的错误原因与重试入口。（P2）

## 九、性能与稳定性（81-90）

81. ⬜ **编辑会话内存 / GC 监控面板**——长会话（>2 小时）不降速，能看到堆占用、节点数、插件装饰数。落点：`pros/web/src/utils/rtePerfMetrics.ts`、`pros/web/src/components/rte/RteDocumentBody.vue`。验收：压测 2 小时后输入延迟不劣化。（P1）
82. ⬜ **表格列虚拟化**——宽表（>30 列）横向滚动时只渲染可视列。落点：`pros/web/src/utils/rteTableGrid.ts`。验收：50 列表格滚动时 DOM 列数 < 15。（P2）
83. ⬜ **图片渐进加载与解码**——`IntersectionObserver` 进入视口才 `decode()`，长文滚动不抖动。落点：`pros/web/src/extensions/rteImage.ts`、`pros/web/src/components/rte/styles/editor.global.css`。验收：100 张图的文档首屏只解码可见图。（P1）
84. ⬜ **保存请求在途合并**——同一文档的并发写合并为一次（防抖之外再做在途合并），避免队列堆积。落点：`pros/web/src/stores/document.ts`。验收：连续 10 次编辑产生 ≤ 2 次写请求且不丢最后一次内容。（P0）
85. ⬜ **知识库冷启动裁剪**——进入知识库只拉概览与树，正文 / 图谱 / 成员按需拉取。落点：`pros/web/src/components/knowledge/SpaceHome.vue`、`pros/web/src/api/knowledge.ts`。验收：首屏请求数 ≤ 6，正文按需。（P1）
86. ⬜ **检索索引增量重建**——节点更新只重建受影响切片，不全量重建。落点：`pros/api/internal/service/knowledge_search.go`、`kb_chunks` 相关服务。验收：改一段落只影响相关切片，重建耗时与改动量成正比。（P1）
87. ⬜ **索引脏标记与一致性巡检**——索引与正文不一致时打脏标记并提供重建入口，避免静默漏召回。落点：`pros/api/internal/service/knowledge_search.go`。验收：巡检能列出漏索引文档并支持一键重建。（P1）
88. ⬜ **错误面板直连请求日志**——前端报错带 traceId，错误面板可一键跳到该次后端请求日志。落点：`pros/web/src/utils/rteErrorReporter.ts`、`pros/web/src/utils/http/`。验收：错误条目可复制 traceId 并在日志中检索到。（P1）
89. ⬜ **构建体积门禁进 CI**——除「干净 worktree 构建 + 特征串核对」外，增加产物体积阈值与依赖白名单检查。落点：`pros/build.sh`、CI 工作流。验收：单 chunk 超阈值即 CI 失败并给出增量归因。（P2）
90. ⬜ **编辑器扩展按需加载**——图表 / 公式 / 表情 / 模板等重扩展改为动态 import，未使用时不进首包。落点：`pros/web/src/components/rte/composables/useRteExtensions.ts`。验收：首屏 chunk 体积下降且各功能仍可用。（P1）

## 十、工程化、测试与可观测（91-100）

91. ⬜ **RTE 回归用例库收敛**——散落的 `scripts/rte-*.mjs` 收敛为一套可按标签筛选的用例集 + 截图基线对比。落点：`pros/web/scripts/`。验收：`npm run rte:e2e -- --tag=table` 可跑子集并产出对比报告。（P1）
92. ⬜ **粘贴 / 导入 fuzz**——随机畸形 HTML / Markdown 输入不得抛异常、不得静默丢内容。落点：`pros/web/src/utils/rtePasteClean.ts`（fuzz 测试）。验收：10 万次随机输入零未捕获异常。（P1）
93. ⬜ **可访问性门禁**——键盘可达、焦点顺序、`aria-label`、对比度纳入 CI（axe 扫描）。落点：新增 `pros/web/scripts/rte-a11y.mjs` 与 CI 步骤。验收：主要页面 axe 违规为 0。（P1）
94. ⬜ **性能预算断言**——编辑器初始化耗时、输入延迟、滚动帧率设阈值并进 CI。落点：`pros/web/src/utils/rtePerfMetrics.ts`。验收：超出预算即 CI 失败并输出归因。（P2）
95. ⬜ **前后端契约测试**——OpenAPI 生成的类型与前端调用签名一致，接口改动即红。落点：`pros/api/cmd/server`（OpenAPI 输出）、`pros/web/src/api/`。验收：故意改一个字段类型，契约测试失败。（P1）
96. ⬜ **迁移演练**——每个 `ensure*Schema` 补丁在影子库上跑「旧版数据 → 升级 → 回滚」三段演练。落点：`pros/api/internal/db/db.go`、新增 `pros/api/migrations/` 演练脚本。验收：演练脚本纳入 CI 且保留数据校验通过。（P0）
97. ⟡ **灰度开关与账号联动**——`rteFeatureFlags` 已支持开关，需支持按用户 / 按空间灰度并记录曝光。落点：`pros/web/src/utils/rteFeatureFlags.ts`。验收：能只对指定账号开新特性并统计使用率。（P2）
98. ⬜ **操作录制回放**——记录用户操作序列（命令 + 参数），可回放复现编辑器异常。落点：`pros/web/src/utils/rteCommandBus.ts`（命令总线已有）、新增录制器。验收：录制一段操作后回放能还原同样正文。（P2）
99. ⬜ **设计规范静态检查**——CI 扫描组件里硬编码色值 / 圆角，强制走 `telegram.css` 的 `--tg-*` 令牌。落点：新增 `pros/web/scripts/check-design-tokens.mjs`。验收：新增硬编码颜色即 CI 失败并指出文件行号。（P1）
100. ⬜ **变更交付模板**——涉及编辑器 / 知识库的提交强制附「影响面 + 截图 + 门禁结果」，形成可追溯的质量账。落点：仓库模板 `.github/`（PR 模板）+ `AGENTS.md` 交付段。验收：PR 缺截图或门禁结果时 CI 提示缺失。（P1）

## 统计与建议

- 分级：`P0` 9 条 · `P1` 57 条 · `P2` 34 条；状态：`⬜` 96 条 · `🟡` 3 条（#16 / #17 / #53）· `⟡` 1 条（#97 需扩灰度）· `✅` 0 条（本版只列未做项）。
- 建议先做的 Top 8（收益高且互相独立）：
  1. **#51 命中结果权限二次过滤**（安全，检索层一处改动即可闭环）
  2. **#47 跨空间引用权限降级**（安全，防跨空间越权泄露）
  3. **#64 分享导出格式白名单**（安全，分享服务一处拦截）
  4. **#84 保存请求在途合并**（稳定性，直接影响「内容回来了」类问题的复发率）
  5. **#40 协同 WebSocket 背压降级**（稳定性，长会话必踩）
  6. **#96 迁移演练进 CI**（数据安全，本轮唯一带 P0 的工程项）
  7. **#23 表格运算符筛选面板 + #25 公式函数提示**（RTE 表格可用性缺口最明显的一块）
  8. **#93 可访问性门禁 + #99 设计令牌静态检查**（把规范变成机器约束，避免规范漂移）
- 落地节奏建议：先做 4 条安全项（#51 / #47 / #64 / #68）→ 再做 2 条稳定性项（#84 / #40）→ 然后 3 条内容模型项（#2 / #3 / #7）→ 最后铺表格（#21~#29）与检索体验（#52~#60）。

## 跳过了什么 / 没检查什么 / 风险

- **跳过了**：上一版 100 条中已标 ✅ 的 59 项、demo 桩（`utils/hundredFeatures.ts` / `utils/kbHundred.ts`）里已列但未接真实 UI 的 100+ 功能点、已在 `docs/base-engine-多维表格-优化清单.md` 记录的 Base 专项项。
- **没检查**：飞书 / Notion 当前线上版本的逐项实测（无租户凭证）；移动端真机手势与真实系统输入法；跨库（Postgres → SQLite 影子）迁移在生产数据量下的耗时。
- **风险**：#1（块 JSON 事实源）、#2（块级增量保存）属结构性改造，会牵动保存 / 协同 / 导出三条链路，建议独立分支推进，不要与其它条目混在同一批次。
