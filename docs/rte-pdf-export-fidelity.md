# 富文本 PDF 导出保真修复

## 结论

PDF 导出此前**根本没有按编辑器样式渲染**：导出管线把正文克隆成一个裸 `div`，
编辑器写在 `editor.scoped.css` 里的排版规则（编译为 `.rte-root[data-v-xxxx] .ProseMirror h1 {...}`）
全部失效，标题退回浏览器默认 `32px`、字体栈与行高塌陷、内容列变窄，
于是页数暴增、字巨大 —— 与用户反馈的「导出 PDF 简直是灾难」完全一致。

本轮把导出改为「**保留完整排版链路 + 位图分带渲染 + 文字层按字体分流**」，
导出结果与编辑器逐块字号、行高、字体族、块数一致，并新增保真自检，
排版对不上时直接中止导出而不是产出一份坏文件。

## 一、根因

原管线（`rteExportPdf.ts` 旧版）：

```js
host.appendChild(el.cloneNode(true))   // 没有 .rte-root 祖先链
```

`el` 是 `.ProseMirror`，它的排版规则全部挂在 `.rte-root[data-v-8f9639ab]` 祖先选择器下。
克隆后祖先链丢失 → 所有 `h1/h2/li/blockquote/table` 样式失效。

## 二、改动

### 1. 新增 `pros/web/src/utils/rteExportSurface.ts`（新文件）

- `collectAncestorChain` / `buildExportSurface`：把 `.rte-root → 正文` 的**完整祖先链**
  （含 `data-v-*` scoped 标记）搬进导出宿主，链尾为深拷贝，释放时不留残留节点。
- `findEditorScopeAttribute`：分享页没有编辑器 DOM 时，从运行时样式表反查 `data-v-xxxx`。
- `synthesizeEditorChain`：分享页正文容器是 `.rte-doc-surface`（不是 `.ProseMirror`），
  合成 `.rte-root[data-v] > .tiptap.ProseMirror.rte-prose` 并搬入内容 —— 修掉「分享页导出空白页」。
- `INHERITED_TYPOGRAPHY_PROPERTIES` / `applyInheritedTypography`：把 `.rte-root` 之上的
  字号 / 字体 / 行高等继承属性抄到宿主根节点。
- `compareSurfaceTypography`：比对根节点与前 60 个顶层块的 `font-size` / `font-family`，
  不一致抛 `ExportStyleMismatchError`（提示「已停止导出，未生成文件」）。仅编辑器路径启用。
- `planExportBands` / `createBandHost`：按带（band）切分正文，避免长文档一次性栅格化爆内存。

### 2. 新增 `pros/web/src/utils/rtePdfFont.ts`（新文件）

随包的 `public/fonts/DroidSansFallback.ttf` 是**只含中日韩字形**的子集，cmap 里没有 ASCII 码位。
jsPDF 用 Identity-H 写文本时，遇到字体没有的码位会**整串截断**。

- `parseTtfCoverage`：解析 TTF cmap，得到字体真实支持的码位集合。
- `splitPdfTextRuns`：按字符把文本切成「按字体分段」的片段（ASCII → 内置 Helvetica，CJK → 随包字体）。
- `drawPdfRuns` / `measurePdfRuns` / `wrapPdfTextRuns` / `truncatePdfText`：按分段绘制与测量。

### 3. `pros/web/src/utils/rteExportPdf.ts` 重写

- 整篇一次性栅格化改为**按带出图**（每张位图只覆盖若干页），峰值内存压到一页量级。
- 文字层不再整串交给单一字体：改为 `splitPdfTextRuns` → `drawPdfRuns` 逐段绘制，
  数字与拉丁字符不再整段丢失。
- 文字层按**浏览器的行盒**拆分（`splitElementIntoLines`）：
  用 `Range.getClientRects()` 取行盒，二分求出每段文字落在哪些行，
  再按行聚合、按文档顺序拼接 —— 文本层与位图逐行对齐，选中高亮不错位，阅读顺序与原文一致。
- 零宽兜底路径改用 `buildFallbackHost`（保留排版链路），不再退化成裸 div。

### 4. `pros/web/src/components/rte/composables/useExport.ts`

PNG 导出同步改用 `rasterizeSurfaceForExport`（走同一套排版宿主），与 PDF 保持一致。

## 三、验证

### 编辑器 vs 导出宿主（浏览器实测，24k 字文档）

- 编辑器正文：`width 640 / height 26045`，`h1 26px/36px`、`h2 22px/32px`、`p 16px/26px`、`li 16px/26px`，块数 **727**。
- 导出宿主：`width 640 / height 26045`，上述字号行高字体族**逐项相同**，块数 **727**。
- 保真自检：`compareSurfaceTypography` → **pass**。

### 导出产物

- 24k 字文档导出 **26 页**（A4，含目录页）；`pdftotext` 可完整取出正文，
  数字与拉丁字符不再丢失（例如「30 章」「127452 正文字符」「Stage 6 全书文风定论」）。
- 视觉抽查：导出第 1、3 页与编辑器截图对照，标题层级、引用块、列表、任务勾选框、代码块底色均一致。
- 截图：`/tmp/pdfdiag/fin-01.png`、`/tmp/pdfdiag/fin-02.png`、`/tmp/pdfdiag/editor-vp.png`。

### 测试

- `pros/web/src/utils/rteExportSurface.test.ts`（14 例）：祖先链、scoped 标记反查、继承排版、
  保真自检定位到具体块、分带计划、**宿主里的标题沿用编辑器 scoped 规则（26px）**、宿主释放清理。
- `pros/web/src/utils/rtePdfFont.test.ts`（11 例）：码位分流、真实字体 cmap 覆盖、测量 / 折行 / 截断。
- `pros/web/src/utils/rteExportPdf.test.ts`（13 例）：含「零宽兜底保留 `.rte-root[data-v]` 链路」
  与「文字层按行拆分（不丢字、不乱序）」。

## 四、遗留

- 导出仍是**位图 + 不可见文字层**：视觉与编辑器一致，但文字层是逐行近似定位，
  选中框与字形宽度不会像素级贴合浏览器（复制 / 全文检索可用）。
- 表格跨页表头重复、打印表头等既有能力走的是同一套带状位图，未受本次改动影响。
- 未做：导出为矢量 PDF（`svg` + `pdfkit`），需要额外引入依赖与字体嵌入方案。
- 未做：导出后与编辑器像素级 diff 的自动化回归（当前只有人工抽查 + DOM 数值比对）。
