# 画布全方位重构评估（2026-12-16）

> 目标：把 100+ 个画布整体重构一遍，对齐飞书文档 / 幻灯片的丝滑度，
> **前提是功能不能减弱**。
> 结论先说：**「统一数据模型的全方位重构」不可行，「内核收敛 + 外壳统一」可行且已落地第一版。**

## 一、现状盘点（用生产数据核对，不是拍脑袋）

| 项目 | 数量 | 来源 |
| --- | ---: | --- |
| 生产 `kb_documents` 里的画布文档 | 147 篇 | `kb_documents.canvas_type != ''` |
| 生产 `kb_documents` 里的文档 | 98 篇 | 同上统计 |
| 前端画布模板组件 | 102 个 `.vue` | `pros/web/src/components/canvas/` |
| 模板注册表条目 | 84 条 | `pros/web/src/components/canvas/canvasRegistry.ts` |

## 二、为什么「统一数据模型」不可行

画布文档的正文存在 `kb_documents.current_data`（jsonb），**每种模板一套自由 JSON**：

- 四象限：`quadrants / axes / scores`
- 甘特 / 决策三角：`nodes / edges`
- 其它 80 多种模板：各自的 key（`title / subtitle / blocks / rows / categories …`）

要做「统一数据模型」，就必须为 **147 篇存量画布写 147 份迁移器**：

1. 每种模板的字段语义、默认值、必填项都不一样，迁移器本身就是新的 bug 源；
2. 迁移失败 = 用户内容不可逆丢失（这是「功能不能减弱」的红线）；
3. 迁移器要跟着 84 个模板继续演进，长期维护成本比收益高；
4. 102 个模板组件里大量是「一次性排版 + 少量编辑」，强行统一模型会引入大量抽象层。

**判定：不可行。** 除非产品层面明确放弃这批画布的历史数据。

## 三、可行的路线：内核收敛、模板与数据不动

原则：**一个字节的存量数据都不动**，只改「外壳」与「派发」。

### 3.1 派发收敛（已落地）

- 原来 `CanvasViewport.vue` 是 80 多层 `v-if / v-else-if`（722 行）。
- 现在改成一张**模板注册表** `canvasRegistry.ts`：每条 = 判定函数 + 异步组件。
- `CanvasViewport.vue` 从 722 行降到 116 行，只做「取第一个命中的模板 → 渲染」。
- 判定函数、模板组件、文档结构一个都没改 → **存量 147 篇画布零影响**。

### 3.2 外壳能力统一（已落地第一版）

新增 `canvasShell.ts` + `CanvasShellControls.vue`，对 **84 个模板一次生效**：

| 能力 | 说明 |
| --- | --- |
| 缩放 | 复用全局 `ui.zoom`，0.4 ~ 2 |
| 适应视图 | 按内容实际尺寸算缩放比（`fitScale`），不猜模板尺寸 |
| 导出 PNG | `html2canvas`，HTML + SVG 混合模板都能导 |
| 导出 SVG | 容器内有 `<svg>` 时序列化，并把页面样式内联进 `<style>`，避免颜色丢失 |
| 快捷键 | `Cmd/Ctrl + 0 / = / -`：复位 / 放大 / 缩小；输入框内不抢键 |

导出前会把缩放复位到 100%，避免导出被放大的图裁掉。

### 3.2.1 外壳第二批（已落地）

- `canvasDocChrome.ts`：统一读取标题 / 副标题 / 页脚（兼容 `title`/`titleText`、`subtitle`/`description` 等多种字段名），
  并判断模板**是否自带**标题与页脚（按文字比对），自带的不重复渲染。
- `CanvasDocChrome.vue`：统一排版的标题 / 副标题 / 页脚，跟随 `--cv-font-scale` 缩放。
- `CanvasAppearancePanel.vue`：**一次设置对全部 84 个模板生效**——
  页面底色（`theme.paper`）、强调色（`theme.accent`）、字号档（`theme.fontScale`）、
  间距档（`theme.density`），走 `documentStore.setCanvasTheme` → `mutateCanvas` → 既有保存管线。
- 模板覆盖守门：`canvasRegistry.test.ts` 新增「每一个模板 id 都能派发到组件」，
  模板新增后忘了注册会直接红。

### 3.3 分阶段路线（建议）

| 阶段 | 内容 | 风险 | 状态 |
| --- | --- | --- | --- |
| P1 | 派发收敛到注册表 | 无（判定不变） | ✅ 已落地 |
| P2 | 外壳能力统一（缩放 / 适应 / 导出 / 快捷键） | 无（只加不改） | ✅ 已落地 |
| P3 | 模板统一「标题 + 副标题 + 页脚」三段式外壳 | 低 | ✅ 已落地（`CanvasDocChrome.vue`，自带标题的模板不重复渲染） |
| P4 | 统一模板属性面板（间距 / 配色令牌 / 字号档） | 低 | ✅ 已落地（`CanvasAppearancePanel.vue`：底色 / 强调色 / 字号 / 间距，写回 `theme`） |
| P5 | 画布协同（多人光标 + 块级锁） | 中 | ⬜ 未做 |
| P6 | 统一数据模型 + 147 份迁移器 | **极高** | ⛔ 建议不做 |

## 四、这一轮「丝滑度」相关的实测

- 前端全量门禁：`npx vitest run` → 505 文件 / 3634 用例全绿。
- 类型门禁：`node scripts/typecheck.mjs` → 实际 0 错误（基线 9 个在 `RtePortals.vue`，未新增）。
- 导出的性能基线见 `docs/rte-smoothness-baseline-20261215.md`：10 万字文档打字 P95 36.5 ms、0 掉帧。

## 五、跳过了什么 / 风险

- **没有做统一数据模型**，147 篇存量画布零迁移（这是刻意的取舍，见第二节）。
- 导出 PNG 走 `html2canvas`：对 `background-clip: text`、部分 CSS 滤镜、ECharts 动画态还原有限；
  矢量模板优先用「导出 SVG」。
- 外壳控制簇目前只在画布右下角，窄屏下与底部工具栏可能挤，需要真机复核。
- 画布协同（P5）未做。模板标题外壳和外观面板（P3/P4）已经落地，见上文阶段表。
- `DecisionTriangleCanvas.vue` 和 `templates/decision-triangle-v1.json` 还在仓库里，但模板没有被 `document.ts` 导入，注册表也没有派发它。新建模板列表里看不到它。本轮不把它接进去，避免开放一个原先没有入口的画布。
