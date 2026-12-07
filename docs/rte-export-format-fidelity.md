# 富文本导出全格式保真核对与修复

> 结论：导出菜单的 9 种格式里，**复制为 HTML / 导出 HTML / 导出纯文本 / 导出 Markdown /
> 导出单文件 HTML / 导出 EPUB** 六种保真可用；**导出图片 / 导出 PDF / 导出 Word**
> 三种此前在「含富元素的文档」上会直接失败或丢内容，本轮已修复并复测通过。

## 一、核对范围

导出菜单（`pros/web/src/components/rte/RteToolbar.vue:1555` 起）共 9 项：
复制为 HTML、导出 HTML、导出纯文本、导出 Markdown、导出图片（PNG）、导出 PDF、
导出 Word、导出单文件 HTML、导出 EPUB。

核对用两份文档：

- 长文档「标准流程 SOP」（24425 字，list 大量勾选项、删除线、高亮、多级标题）；
- 临时富元素文档「ZZ-导出保真核对」（表格 / 图片 / 超链接 / 代码块 / 任务列表 / 引用 / 高亮 / 分割线），
  核对后已删除（documentId `22dee924-323d-424f-af9b-97f13b200559`、节点 `c76dff1a-8815-4ba4-b36a-c7e300f4fd4b`，接口均返回 404）。

## 二、修复前的根因（三条独立缺陷）

### 1. PNG / PDF 在富元素文档上整篇失败（html2canvas 解析不了现代 CSS）

现象：长文档能导出 PNG / PDF，但含 `<em>`、`<mark>` 等元素的文档直接抛错。

根因（实测定位）：

- `pros/web/src/components/rte/styles/editor.global.css:638` 的 `font-style: oblique 12deg`
  → html2canvas 的 font-style 是 IDENT_VALUE 类型，多值即抛
  “multiple values found when expecting only one”；
- `pros/web/src/components/rte/styles/editor.scoped.css:5477` 的 `background: color-mix(...)`
  → Chrome 计算值是 `color(srgb ...)`，html2canvas 抛
  “unsupported color function "color"”。

任何一个元素命中，整篇栅格化就失败（PNG / PDF 都是整篇或整带走 html2canvas）。

修复：新增 `pros/web/src/utils/rteExportCssSanitize.ts`

- `sanitizeFontStyleValue`：`oblique 12deg` → `italic`；
- `sanitizeCssColorValue`：`color(srgb r g b / a)` → `rgba(r%, g%, b%, a)`；
- `installComputedStyleSanitizer()`：栅格化期间临时接管 `window.getComputedStyle`，
  返回一个 Proxy，只把命中的属性换成 html2canvas 能解析的写法，结束后还原。

接线点：`pros/web/src/utils/rteExportPdf.ts` 的 `rasterizeElementForExport`
（含零宽兜底 `rasterizeOnPaper`）—— PNG 与 PDF 两条链路都经过这里。

不动编辑器本体样式：编辑器里的 12° 斜体仍然保留，只有导出宿主里的计算值被等价替换。

### 2. 长文档导出图片必然失败（像素预算一刀切）

现象：24425 字文档导出 PNG 直接报
`导出内容约需 66677760 像素，超过 64000000 像素的安全预算`。

根因：PNG 路径整篇一次性栅格化，而预算判定是「超了即失败」；PDF 因为按带切分
（`planExportBands`）所以不受影响。

修复：`pros/web/src/utils/rteExportPdf.ts` 新增 `pickSafeRasterScale(width, height, requestedScale, maxPixels)`

- 预算内 → 保持原比例（默认 2 倍）；
- 超预算但 1 倍放得下 → 自动降到 1 倍继续导出；
- 1 倍仍放不下 → 才抛 `ExportPixelBudgetError`（文案不变：未生成不完整文件）。

安全边界不变：**永远不会在预算外分配位图**，只是把「直接失败」换成「降分辨率」。

### 3. 导出 Word 丢超链接、丢高亮、外链图不内嵌

现象（修复前在富元素文档上统计）：`w:hyperlink 0`、`w:highlight 0`、`w:drawing 0`
（外链图退化成一行 alt 文字）。

修复（`pros/web/src/utils/rteExportDocx.ts`）：

- `InlineMark` 增加 `link` / `highlight`；`collectRuns` 识别 `<a href>` 与 `<mark>`；
- 超链接写成 `w:hyperlink` + `word/_rels/document.xml.rels` 里的
  `TargetMode="External"` 关系（同一个 URL 复用同一个关系）；
- `<mark>` 写成 `<w:highlight w:val="yellow"/>`；
- 新增 `inlineRemoteImages()`：导出前把外链图片抓成 data URL 再内嵌
  （失败则退回 alt 文字，不中断整篇导出；单图上限 12MB、最多 24 张）。

## 三、修复后的核对结果

富元素文档「ZZ-导出保真核对」：

- 导出图片 PNG：成功，2,136,635 字节，1280 × 3002 像素；表格 / 列表 / 任务项 / 代码块 /
  引用 / 超链接（蓝色）/ 图片 / 高亮（黄色）/ 分割线全部在位；
- 导出 PDF：成功，681,174 字节；排版与编辑器一致（标题层级、表格边框、代码块底色、
  荧光笔高亮、超链接配色都对）；
- 导出 Word：成功，68,691 字节；`w:hyperlink 1`、`w:highlight 1`、`w:drawing 1`，
  `word/media/image1.jpeg` 已内嵌，关系表含
  `Target="https://www.bilibili.com/video/BV1xx411c7mD" TargetMode="External"`。

长文档「标准流程 SOP」：

- 导出图片 PNG：成功，8,670,285 字节，640 × 26046 像素（自动降到 1 倍，此前必然失败）；
- 导出 PDF：成功，15,505,733 字节（与修复前一致）；
- 导出 Word：成功，145,963 字节（该文档本身没有链接 / 高亮 / 图片，`w:hyperlink 0` 属正常）。

六种文本类格式此前已核对通过，本轮未改动：复制为 HTML、导出 HTML（119,585 字节）、
导出纯文本（69,723 字节）、导出 Markdown（71,970 字节，48 标题 / 293 勾选项 /
删除线 / 高亮全对）、导出单文件 HTML（122,478 字节，含完整样式表）、
导出 EPUB（127,104 字节，5 章 + nav.xhtml + toc.ncx + content.opf）。

## 四、证据文件

- `/tmp/fid-out2/rich-png-ZZ-导出保真核对.png`（PNG 原图 1280 × 3002）
- `/tmp/fid-out2/png-preview.png`（PNG 缩略预览）
- `/tmp/fid-out2/rich-pdf-ZZ-导出保真核对.pdf` + `/tmp/fid-out2/pdfpage-1.png`（PDF 首页渲染）
- `/tmp/fid-out2/rich-docx-ZZ-导出保真核对.docx`
- `/tmp/fid-out2/long-png-标准流程 SOP.png`（640 × 26046）
- `/tmp/fid-out2/long-pdf-标准流程 SOP.pdf`、`/tmp/fid-out2/long-docx-标准流程 SOP.docx`

## 四之二、导出图片的边距设置（追加）

PNG 是「正文截图」，此前四边贴着文字，没有纸张留白。本轮在「导出设置」里加了一档
**图片边距**，四档分段控件（灰底容器 + 白色药丸选中块，Telegram Web K 分段规范）：
无边距 0px / 窄 16px / 标准 32px（默认）/ 宽 64px。

- 纯逻辑：`pros/web/src/utils/rteExportImageMargin.ts`
  - `EXPORT_IMAGE_MARGIN_PRESETS`（四档定义）、`exportImageMarginPx` / `exportImageMarginLabel`；
  - `paddedCanvasSize` / `paddedPixelCount`（补边距后的尺寸与像素数）；
  - `fitMarginToBudget`：边距会把画布等比放大，长文档加边距可能顶出像素预算，
    这时按 4px 步长逐档收窄，实在放不下退回无边距，**不因此让整次导出失败**；
  - `padCanvasWithMargin`：在位图外围补一圈底色留白（暗色编辑区用暗色纸色）。
- 接线：`useExport.ts` 的 `exportAsPng`（栅格化后按实际栅格化比例换算边距像素，
  补边距后再编码 PNG）；`RteToolbar.vue` 的导出设置区新增分段控件；
  `RichTextEditor.vue` 把 `exportImageMargin` / `setExportImageMargin` 透传给工具栏。
- 样式：`pros/web/src/components/rte/styles/editor.scoped.css` 的
  `.rte-export-margin*`（160ms 动效，`prefers-reduced-motion` 下关闭过渡）。

活体验证（临时文档「ZZ-边距验证」，12 段正文，栅格化 2 倍，内容宽 640 CSS px）：

- 无边距：PNG 1280 × 2246
- 窄（16px）：PNG 1344 × 2310（= 1280 + 2×16×2）
- 标准（32px）：PNG 1408 × 2374（= 1280 + 2×32×2）
- 宽（64px）：PNG 1536 × 2502（= 1280 + 2×64×2）

分段控件实测尺寸 181 × 34，默认选中「标准」。
验证后临时文档与节点已删除（接口 404）。

## 五、门禁

- `cd pros/api && go build ./... && go test ./internal/service/...` → ok（后端本轮未改）
- `cd pros/web && npx vitest run` → 433 文件 / 3139 通过 / 1 跳过 / 0 失败
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error

新增测试：`src/utils/rteExportCssSanitize.test.ts`（5 例）、
`src/utils/rteExportDocx.group.test.ts`（+2 例：超链接关系 / 荧光笔）、
`src/utils/rteExportPdf.test.ts`（+3 例：比例挑选 / 降采样 / 仍超预算报错）。

## 六、遗留与风险

- 导出图片降采样后长文档只有 1 倍分辨率（640px 宽），打印级清晰度需要用 PDF；
- Word 的图片内嵌依赖对方图片站允许跨域（CORS）。失败时按设计退回 alt 文字，不报错；
- Word 不支持编辑器里的自定义块（提示块、分栏按设计保留为文字 / 表格）；
- html2canvas 仍不认识 `color-mix()` / `oblique` 等写法，本轮用「导出期等价替换」兜住，
  将来编辑器若再引入新的现代 CSS，需要在 `rteExportCssSanitize.ts` 里补一条规则。
