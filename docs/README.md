# docs/

产品与设计文档目录。

**系统总览已移至仓库根目录：** [../README.md](../README.md)

| 文档 | 说明 |
| --- | --- |
| [技术选型.md](./技术选型.md) | 栈、Schema、版本、开源对标 |
| [deploy-ci.md](./deploy-ci.md) | 生产发布通道：本地脚本 vs GitHub Actions 工作流、必需 Secrets 与触发验证 |
| [rte-block-panel-menu.md](./rte-block-panel-menu.md) | 「+」块操作面板：命令去重口径与落点 |
| [rte-emoji-library.md](./rte-emoji-library.md) | 富文本表情库：emoji1016 集成、分类与去重 |
| [rte-template-panel.md](./rte-template-panel.md) | 富文本「模板」面板：搜索、分组色标与卡片式条目 |
| [rte-wordstats-panel.md](./rte-wordstats-panel.md) | 富文本「字数统计」面板：概览卡 + 明细网格 + 选区高亮 |
| [rte-emoji-panel.md](./rte-emoji-panel.md) | 富文本「表情」面板：搜索框 + 图标分类条 + 自适应网格 |
| [rte-special-chars-panel.md](./rte-special-chars-panel.md) | 富文本「符号」面板：与表情面板共用的选择器外壳 |
| [rte-page-margin-symmetry.md](./rte-page-margin-symmetry.md) | 富文本纸张左右留白对称：块手柄列与页边距的取值口径 |
| [rte-chart-group-menu.md](./rte-chart-group-menu.md) | 图表一级分类下拉面板：39 类别专属图标 + 标题栏/子列表/底部入口 |
| [rte-block-panel-ui.md](./rte-block-panel-ui.md) | 「+」块操作面板：基础区四列带标签格子 + 分组发丝线层级 |
| [rte-collab-block-roadmap.md](./rte-collab-block-roadmap.md) | 富文本协同与块实体化：修正后的实施顺序（A 块身份 ‖ 协同底座 ‖ 存储消息 → B 协作光标/块实体化 → C 收口） |
| [rte-watermark-dialog.md](./rte-watermark-dialog.md) | 富文本「文档治理」弹窗（水印/外链/审计/文内 AI）改版：标题栏 + 分段控件 + 芯片预设 + 单一动作区；外链页改策略开关 + 白名单芯片 + 外链清单 |
| [rte-dialog-unification.md](./rte-dialog-unification.md) | 富文本全部 19 类弹窗统一到全局设计规范：唯一皮肤层 + 标题栏/关闭按钮补齐 + 动作区右对齐 |
| [rte-delete-rollback-fix.md](./rte-delete-rollback-fix.md) | 富文本「全选删除后内容立刻回来」的根因与修复：blockIdentity 越界取节点抛错导致用户事务被整笔回滚 |
| [icon-picker-numeric-letter.md](./icon-picker-numeric-letter.md) | 图标选择器：数字 00~99 / 字母 A~Z 徽标分组 + 搜索排序打分 + 最近使用 |
| [icon-badge-render-unified.md](./icon-badge-render-unified.md) | 图标徽标在选择器外的统一渲染（IconGlyph + 全局徽标样式） |
| [project-list-order-pin.md](./project-list-order-pin.md) | 项目列表拖拽排序 + 固定到顶部：数据模型、/projects/reorder 接口、键盘排序与门禁取证 |
| [project-multi-knowledge-bases.md](./project-multi-knowledge-bases.md) | 一个项目多个知识库：kb_spaces 模型与迁移、空间 CRUD 接口、项目页并列展示与知识库切换器 |
| [knowledge-space-scoped-overview.md](./knowledge-space-scoped-overview.md) | 知识库概览 / 知识图谱按当前知识库统计：作用域口径、spaceId 参数链路、活体实测与门禁取证 |
| [project-items-order-pin.md](./project-items-order-pin.md) | 项目页画布与知识库：拖拽排序 + 固定到顶部（sort_order / pinned 列、reorder 接口、分组与键盘排序） |
| [knowledge-tree-collapse-persistence.md](./knowledge-tree-collapse-persistence.md) | 知识库目录树：折叠状态按「项目 + 知识库」分桶持久化，刷新 / 重进按最后状态恢复；「无摘要」「钉住」归位到「包含归档」行 |
| [attachment-inline-preview.md](./attachment-inline-preview.md) | 附件面板取消「打开即最大化」：预览落在右侧区域内，补 PDF / 纯文本内嵌渲染，最大化改为显式操作 |
| [brand-loading-animation.md](./brand-loading-animation.md) | 品牌九宫格加载动画（BrandMatrix）：从登录遮罩抽成公共组件，接入附件面板与 Office 预览的 9 处加载态 |
| [base-realtime-patch-and-query-error.md](./base-realtime-patch-and-query-error.md) | 多维表格：实时事件局部刷新 + 查询失败归因到筛选条件行 |
| [kb-rte-optimization-tasklist.md](./kb-rte-optimization-tasklist.md) | 知识库 / 富文本 深度优化任务单（P0/P1/P2，含验收标准） |
| [kb-rte-optimization-checklist.md](./kb-rte-optimization-checklist.md) | 知识库 / 富文本 深度优化知识点清单（100 条，含落地状态） |
| [kb-rte-optimization-checklist-v2.md](./kb-rte-optimization-checklist-v2.md) | 知识库 / 富文本 深度优化知识点清单 v2（100 条，只列未做项，与上一版不重复） |
| [kb-rte-optimization-checklist-v3.md](./kb-rte-optimization-checklist-v3.md) | 知识库 / 富文本 深度优化知识点清单 v3（100 条，避开 v1/v2、两批落地记录与 Base 专项） |
| [kb-rte-optimization-tasklist-v3.md](./kb-rte-optimization-tasklist-v3.md) | 文档治理、分享加固与 schema 迁移的任务单：范围、动作、验收口径与残留风险 |
| [kb-rte-optimization-checklist-v4.md](./kb-rte-optimization-checklist-v4.md) | 知识库 / 富文本 深度优化知识点清单 v4（100 条，本轮落地 7 条，其余未做） |
| [kb-rte-optimization-checklist-v6.md](./kb-rte-optimization-checklist-v6.md) | 知识库 / 富文本 深度优化知识点清单 v6（100 条，避开 v1–v5；本批落地 #41 筛选器状态持久化、#81 字数统计 Worker） |
| [rte-export-menu-icons.md](./rte-export-menu-icons.md) | 富文本导入 / 导出菜单改用系统图标库的彩色字符图标（12 项，无背景底板） |
| [rte-export-format-fidelity.md](./rte-export-format-fidelity.md) | 富文本导出 9 种格式保真核对与修复：html2canvas 现代 CSS 消毒（PNG / PDF 不再整篇失败）、长文档 PNG 自动降采样、Word 超链接 / 荧光笔 / 外链图内嵌、导出图片四档边距设置 |
| [kb-rte-optimization-v6-p0-batch.md](./kb-rte-optimization-v6-p0-batch.md) | 清单 v6 首批落地记录：#41 目录树筛选器状态持久化、#81 字数统计下沉 Worker，含活体验证数据与遗留 |
| [kb-rte-optimization-p0p1-batch.md](./kb-rte-optimization-p0p1-batch.md) | 知识库 / 富文本 P0+P1 批次落地记录：8 模块 30+ 功能点、TipTap v3 命令 API 迁移修复、活体验证数据与下一批任务单 |
| [kb-rte-optimization-p0p1-batch-2.md](./kb-rte-optimization-p0p1-batch-2.md) | 知识库 / 富文本 第二批落地：清单 v2 的 9 条 P0（8 条完成 + 1 条分阶段）、块级增量保存新接口、引用重映射、检索与分享权限二次校验、迁移演练与体积门禁进 CI |
| [rte-table-enhance.md](./rte-table-enhance.md) | 表格能力增强：列宽 / 排序 / 筛选 / 校验内核 + 表格下方增强条 + 校验规则编辑面板 |
| [rte-perf-observability.md](./rte-perf-observability.md) | 富文本编辑器性能与可观测性：帧率预算 / 打开耗时 / 保存埋点 / 强制落盘 / 崩溃恢复 / 灰度开关 / 错误上报（5 个纯工具 + 主线接线清单） |
| [kb-rte-p1-batch.md](./kb-rte-p1-batch.md) | 知识库 / 富文本 P1 批次：导出前统计、只读态统一、模板分类筛选、检索超时降级 |
| [kb-rte-security-p0-batch.md](./kb-rte-security-p0-batch.md) | 安全与健壮性 P0 批次：访问日志 token 脱敏、上传 magic bytes + 读取侧内联白名单、SSRF 守卫与外链图片转存、载荷嵌套深度上限、越权测试用例库、序列化往返幂等、客户端时钟、超大文档前端预检、正文版本记录不跨文档污染、未知节点降级、关联表结构变更对内嵌块的影响 |
| [knowledge-embedded-row-permission.md](./knowledge-embedded-row-permission.md) | 分享链路与内嵌多维表格的行数据边界（清单 v5 #34 Stage 1）：禁止复制时剥离内嵌表格行数据与行指纹、保留字段与视图结构、分享页占位提示；附 Stage 2 行级权限任务单 |
| [kb-rte-optimization-v5-status.md](./kb-rte-optimization-v5-status.md) | 清单 v5 的 P0 逐条落地状态、门禁结果、部署阻塞说明与下一批建议顺序 |
| [share-export-whitelist.md](./share-export-whitelist.md) | 分享页导出白名单真正生效：按白名单提供导出入口、导出前服务端报备、导出动作必留痕（无项目时写活动日志兜底） |
| [share-password-security.md](./share-password-security.md) | 分享口令加固：口令改走请求体（POST /knowledge/shares/:token/unlock）不再进 URL，创建时强制 6~64 位长度；强度条 + 原地改口令（PATCH …/shares/:shareId/password，token 不变） |
| [kb-rte-link-preview-server-fetch.md](./kb-rte-link-preview-server-fetch.md) | 链接卡片预览改由服务端抓取（清单 v5 #81 收口）：走 netguard 拒绝内网/元数据地址，封面图转存附件库，前端不再直连第三方 |
| [rte-video-embed.md](./rte-video-embed.md) | 视频链接直接嵌入播放器：插入链接弹层识别哔哩哔哩 / YouTube / Vimeo / 腾讯视频 / 爱奇艺 / 优酷播放页，一键换成官方播放器 iframe（白名单 + sandbox + 全屏权限） |
| [rte-selection-bubble-redesign.md](./rte-selection-bubble-redesign.md) | 选区浮动工具条深度改版：自研避让定位（不压吸顶工具栏、不被右侧大纲遮挡）+ 挂 body 不被裁剪 + 按钮图标化 + 次要操作收进「更多」面板 + Telegram Web K 皮肤 |
| [rte-markdown-preview-1to1.md](./rte-markdown-preview-1to1.md) | 知识库 Markdown 预览 1:1：共享 Mermaid 渲染内核（预览里 flowchart 直接画成流程图）、预览按编辑器 schema 归一化、行内字符样式白名单穿过 Markdown、当前正文预览默认渲染原 HTML 不洗块级格式 |
| [rte-pdf-export-fidelity.md](./rte-pdf-export-fidelity.md) | 富文本 PDF 导出保真修复：保留编辑器排版链路（`.rte-root[data-v]` 祖先链）+ 分带位图渲染 + 文字层按字体分流与按行对齐 + 导出前排版保真自检 |
| [share-lifecycle-states.md](./share-lifecycle-states.md) | 分享链接的四种状态（清单 v3 #61）：撤销改软撤销并区分「已撤销 / 已过期 / 已使用 / 不存在」，失效原因码与访客说明页 |
| [base-engine-多维表格技术方案.md](./base-engine-多维表格技术方案.md) | 多维表格 Base Engine 技术方案：领域模型、字段注册表、查询/公式引擎、实时协同与富文本融合路径 |
| [base-engine-多维表格验收报告.md](./base-engine-多维表格验收报告.md) | 多维表格 Base Engine 重构验收报告：交付清单、逐项证据、门禁结果与已知限制 |
| [base-engine-多维表格-三方对照复盘.md](./base-engine-多维表格-三方对照复盘.md) | 多维表格三方对照复盘：ChatGPT 文档编辑器方案 ↔ 多维表格原始规范 ↔ 本项目实现，含写路径前后性能实测与后续计划 |
| [base-engine-多维表格-优化清单.md](./base-engine-多维表格-优化清单.md) | 多维表格深度优化清单：P0 正确性缺陷（多字段排序 500 / lookup 不自动重算 / 投影 5000 行截断）、P0 性能、P1 能力与执行批次 |
| [base-engine-MET16-P0落地报告.md](./base-engine-MET16-P0落地报告.md) | MET-16 深度分析的 P0 全部落地报告：分页追加接线、导出拉全量、表单默认可填、人员/分组选择器、OpenAPI 补齐，含活体验证与门禁取证 |
| [office-preview-1to1.md](./office-preview-1to1.md) | Office / PDF 原件 1:1 在线预览：服务端 LibreOffice 转 PDF、缓存与回落策略、目录树入口、服务器安装要求 |
| [db-table-naming.md](./db-table-naming.md) | 数据库表命名规范：core / kb / base / media 四域前缀、39 张表改名对照、迁移方式与对智能体的强制条款 |
| [db-tables.json](./db-tables.json) | 全库 39 张表的机器可读清单（name / domain / purpose / model），改表前先查 |
| [GLOBAL_RULES/db-naming.md](./GLOBAL_RULES/db-naming.md) | 表命名全局规则速查：对人类与所有智能体强制 |
| [GLOBAL_RULES/](./GLOBAL_RULES/) | 全局交互规则 |
| [_sources/](./_sources/) | 原始材料归档 |
