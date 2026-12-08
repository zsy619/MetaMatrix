# 知识库 Markdown 预览 1:1（含 flowchart 流程图）

> 目标：知识库里的「Markdown 实时预览」做到**所见即所得**——
> 预览里看到的排版就是编辑器正文里的排版，` ```mermaid ` / ` ```flowchart `
> 围栏在预览里直接画成流程图。

## 一、原来的差距（根因）

1. **流程图不显示**：Markdown 解析器把围栏转成
   `<div data-type="mermaid-block" data-code="...">`，
   但真正画图的是 `MermaidBlock` 扩展的 **NodeView**（ProseMirror 节点视图）。
   预览面板只是 `v-html` 静态插入，不会触发 NodeView → 预览里是一个空 div。
2. **样式不同源**：预览用的是 `v-html` 的裸 HTML，和编辑器正文不是同一套
   容器/类名，排版细节对不齐。
3. **块级属性被 Markdown 洗掉**：编辑器里段落对齐、缩进、表格列宽、字符样式
   （字号/字体/颜色）走的是 HTML 属性，标准 Markdown 表达不了；
   `HTML → Markdown → HTML` 一圈跑完这些信息就没了，预览与正文对不上。

## 二、这轮的实现

### 1. 共享 Mermaid 渲染内核

- 新增 `pros/web/src/utils/rteMermaid.ts`
  - `loadMermaid()`：单例加载 + `securityLevel: 'strict'` + `theme: 'neutral'`；
  - `renderMermaidSvg(code)`：渲染成 SVG 字符串；
  - `mermaidErrorText(err)`：报错取首行并截断（不再整段 ASCII 灌进预览）；
  - `pickMermaidFences(source)`：从 Markdown 源码里挑出流程图围栏。
- `pros/web/src/extensions/mermaidBlock.ts` 改为复用这套内核，
  编辑器节点视图与预览用的是**同一个渲染器、同一套主题**，外观必然一致。

### 2. 预览组件化 + 节点视图补画

- 新增 `pros/web/src/components/rte/RteMarkdownPreview.vue`
  - 容器类名与编辑器一致（`.rte-root` + `.ProseMirror` + `mode-edit` + `is-cjk-typography`）；
  - **按编辑器 schema 归一化**：用 `DOMParser.fromSchema(schema)` 解析、
    `DOMSerializer.fromSchema(schema)` 序列化，
    预览里看到的就是「导入后会得到的正文」（段落缩进、标题对齐、任务列表、
    表格结构都会按编辑器规则补齐）；schema 解析失败时退回原始 HTML，不空屏；
  - HTML 落进 DOM 之后扫描 `[data-type="mermaid-block"]`，
    调共享内核把流程图画出来（渲染中显示「流程图加载中…」，失败显示错误首行）。
- `pros/web/src/components/RichTextEditor.vue`：预览区改用该组件，
  并把编辑器实例的 `schema` 传进去（编辑器是异步创建的，schema 后到会重画一次）。

### 3. 字符样式穿过 Markdown（行内 HTML 白名单）

- 新增 `pros/web/src/utils/rteInlineHtml.ts`
  - 只放行固定行内标签 `span / u / mark / sub / sup / br`；
  - `span` 只放行固定 style 属性：字号、字体、字重、字形、颜色、对齐、装饰、字间距、行高；
  - **不放行** `background-color`：TipTap 的 Color 扩展按 `style*="color"` 匹配，
    带 background-color 的 span 会被误当成文字颜色；
  - 属性值禁止 `url()` / `expression()` / `javascript:` / 注释 / 实体编码；
  - 不放行任何 `href` / `src` / `on*` 事件。
- `pros/web/src/utils/rteMarkdown.ts`：解析时按白名单透传行内标签；
  以白名单行内标签开头的行不再被当成「原始 HTML 块」整段转义。
- `pros/web/src/utils/rteExportMd.ts`：导出时把字符样式写成白名单行内 HTML；
  `status-chip` / 脚注等带 `data-type` 的标记优先判定，语义不受影响。

### 4. 流程图与正文的往返

- `htmlToMarkdown` 新增 `div[data-type="mermaid-block"]` 分支：
  导出成 ` ```mermaid ` 围栏（源码在 `data-code`，兼容 `<pre>` 兜底），
  导回来仍然是流程图块，不会被拍平成文本。
- `markdownToHtml` 原本已支持 `mermaid / flowchart / flow` 三种围栏语言，
  围栏信息串按第一个词判定（` ```flowchart LR ` 也算流程图）。

### 5. 「当前正文」预览默认 1:1（不洗格式）

- `pros/web/src/components/rte/composables/useImport.ts`
  - 新模式：打开「当前正文」预览时，**不改源码就直接渲染正文原 HTML**
    （而不是 HTML → Markdown → HTML 的往返结果）；
  - 用户一旦改动源码，预览切到 Markdown 解析结果，
    工具栏出现提示徽标：「预览 = 正文原样」/「预览 = 按源码渲染」；
  - 「替换全文 / 插入到光标 / 追加」在未改源码时用正文原 HTML 落库，
    不会把段落对齐、缩进这类块级格式洗掉。
- 导入 `.md` 文件的路径不变：始终按 Markdown 解析结果预览与落库。

## 三、验证（本地 5173 + 系统 Chrome，Playwright）

临时文档 `ZZ-MD预览1:1验证`（含 H1、18px 红字 span、楷体 span、下划线、
高亮、mermaid 流程图、2 条任务、2×2 表格）：

- 弹窗 `box {x:260,y:125,w:1080,h:750}`；预览区 `box {x:827,y:245,w:471,h:542}`；
- 未改源码：提示「预览 = 正文原样」，
  流程图 SVG `w=108,h=278`，节点标签「开始 / 处理 / 结束」；
  行内样式保留：计算值 `font-size: 18px`、`color: rgb(255, 0, 0)`；
  标题 1、任务项 2、表格单元格 4；
- 改源码后：提示切到「预览 = 按源码渲染」，
  新增小节 `H2: 源码新增小节` 出现，流程图 2 张（`flowSvgCount: 2`），无渲染错误；
- 控制台错误 0 条；截图 `/tmp/md-preview-1to1.png`、`/tmp/md-preview-edited2.png`；
- 验证用临时文档与节点已删除（`GET /documents/<id>` 返回 `not_found`）。

门禁：`npx vitest run` → 438 文件 / 3165 通过 / 1 跳过 / 0 失败；
`npx vue-tsc -b --pretty false` → 0 error；后端本轮未改动。

## 四、跳过了什么 / 没检查什么 / 风险

- **跳过**：Markdown 里的 ECharts 图表块在预览里仍是占位（Markdown 管线本来也不产出
  图表块，正文里的图表走 `data-option`，需要另外接 echartsRuntime 才能画）；
- **跳过**：Markdown 里没有块级属性的表达方式，所以**用户改过源码之后**，
  段落对齐 / 缩进 / 表格列宽这类块级格式仍以编辑器为准（未改源码时是 1:1）；
- **没检查**：多端（协同文档、只读分享页）里的 Markdown 预览入口没走这条链路；
- **风险**：`pros/web/src/utils/rteInlineHtml.ts` 放行了行内 HTML，
  虽然属性与值都做了白名单，但它是 Markdown 管线的安全边界，
  改动白名单前必须补安全回归用例；
- **风险**：预览按 schema 归一化后与「直接插入正文的 HTML」在极少数畸形 HTML 上
  可能存在细微差异（解析失败时已退回原始 HTML）。
