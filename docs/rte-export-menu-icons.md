# 导入 / 导出菜单彩色图标

## 结论

富文本工具条「导入」「导出」两个下拉菜单的每一行，原先共用一套线稿 SVG
（`rte.toolIcon('exportHtml')` / `'exportText'` / `'exportPng'` / `'exportPdf'` / `'exportDocx'`），
9 个导出项图标几乎一模一样，完全描述不了菜单内容。

现改为**系统图标库（`src/components/common/iconData.ts`）里的彩色字符**，
经统一出口 `src/components/common/IconGlyph.vue` 渲染：

- **彩色**：emoji 自带彩色；
- **无背景底板**：只放裸字符，不加圆角方块 / 色块；
- **一项一项**：按「文件形态」区分格式，按「动作语义」区分复制与导入。

## 图标映射

### 导出菜单（9 项）

`src/utils/rteExportMenuIcons.ts` 的 `EXPORT_MENU_ICONS`：

- `copyFeishu: '📋'` 复制为 HTML（剪贴板 = 复制动作）
- `html: '🌐'` 导出 HTML（地球 = 网页形态）
- `text: '📄'` 导出纯文本（单页文档）
- `markdown: '🔣'` 导出 Markdown（标记符号 = 标记语言）
- `image: '🖼️'` 导出图片（相框）
- `pdf: '📕'` 导出 PDF（红色封皮，与 Word 的蓝封皮区分）
- `word: '📘'` 导出 Word（蓝色封皮）
- `singleFile: '📦'` 导出单文件 HTML（打包盒 = 自包含归档）
- `epub: '📚'` 导出 EPUB（书堆 = 电子书）

### 导入菜单（3 项）

同文件 `IMPORT_MENU_ICONS`：

- `document: '📥'` 导入文档（收件箱 = 收进来）
- `link: '🔗'` 导入链接（链条）
- `markdownPreview: '👀'` Markdown 实时预览（放大镜 = 看一眼）

## 变更

- 新增 `pros/web/src/utils/rteExportMenuIcons.ts`：图标映射 + 尺寸常量 `RTE_MENU_ICON_SIZE`。
- 新增 `pros/web/src/utils/rteExportMenuIcons.test.ts`：断言每个字符真实存在于 `ICON_SEARCH`
  （防豆腐块）、同一菜单内不重复、尺寸为正整数。
- `pros/web/src/components/rte/RteToolbar.vue`：导入 / 导出菜单的 12 处图标
  由 `<component :is="rte.toolIcon(...)" class="rte-ep-icon" />` 换成
  `<IconGlyph :char="..." class="rte-menu-emoji" />`。
- `pros/web/src/components/rte/styles/editor.global.css`：新增 `.rte-menu-emoji`
  （裸字符，`background: transparent`，18×15 px 盒、15 px 字号）。

## 验证

浏览器（Playwright + 系统 Chrome headless），文档 `0ba9737b-9e35-46f1-ae98-bed385dd20d1`：

- 导出菜单 box `{x:298, y:321, w:222, h:541}`，9 行图标字符依次为
  `📋 🌐 📄 🔣 🖼️ 📕 📘 📦 📚`，互不相同；
- 每行图标 `font-size: 15px`、`background: rgba(0, 0, 0, 0)`（无底板）、宽 18 px；
- 导入菜单 box `{x:224, y:321, w:220, h:104}`，3 行图标 `📥 🔗 👀`，
  同样 `background: rgba(0, 0, 0, 0)`。
- 截图：`/tmp/rte-export-menu-icons.png`、`/tmp/rte-import-menu-icons.png`。

门禁：

- `cd pros/web && npx vitest run` → 432 文件 / 3128 通过 / 1 跳过 / 0 失败；
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error；
- `cd pros/api && go build ./... && go test ./internal/service/...` → ok（后端本轮未改）。

## 遗留与风险

- **跳过了什么**：工具条上「导入」「导出」两个**按钮本身**的图标仍是原线稿（属工具条整体视觉，未在本轮范围）；
  其他浮层菜单（表格右键、块操作、命令面板）本轮未改。
- **没检查什么**：Windows / Linux 上 emoji 字形回退（可能显示为单色）未验证，本轮仅在 macOS Chrome 验证；
  暗色主题下的彩色图标对比度未逐项核对。
- **用户需承担的风险**：emoji 是系统字体渲染，不同操作系统观感存在差异；
  若产品要求完全一致的品牌观感，需改为内联 SVG 图标集（工作量另计）。
