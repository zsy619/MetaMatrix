# 选区浮动工具条（Selection Bubble）深度改版

> 结论：选区浮条从「贴边裁切、被大纲面板压住、中文单字按钮」改成
> 「按 Telegram Web K 规范的浮层 + 自研避让定位 + 图标化 + 更多面板收拢」，
> 宽度由 821px 降到 642px，右边缘始终在正文可视区内，不再被遮挡。

## 一、问题

1. **被遮挡**：浮条挂在 `.rte-body` 下、`position: absolute`，宽度 821px，
   而正文可视区（`.rte-canvas`）只有 800px、右侧还有 220px 大纲面板，
   实测 `elementFromPoint(bubble.right - 2)` 命中的是 `rte-outline-item` —— 浮条右端被大纲压住。
2. **压住吸顶工具栏**：浮条跟随 window 滚动计算，`.rte-canvas` 才是真正的滚动容器，
   滚到工具栏下沿时浮条仍按旧位置绘制，出现「浮条盖住标题」的情况。
3. **观感不统一**：容器圆角 8px、阴影 `0 6px 18px`、按钮 6px 圆角，
   与全局 Telegram Web K（12px 圆角、`0 8px 24px rgba(15,23,42,.1)`）不一致；
   「清 / 评 / 复 / 链 / 表 / 改」六个中文单字按钮与整排图标混排，显旧。

## 二、变更

### 2.1 定位：自研避让 + 挂到 body

- 新增 `pros/web/src/utils/rteBubblePlacement.ts`（纯函数 + 7 条单测）：
  - 可用上沿 = `max(吸顶工具栏下沿, 正文区上沿)`，上方放得下就放上方，否则翻到下方；
  - 横向以选区中心对齐，并夹在正文可视区（`.rte-canvas`）内；
  - 纵向始终夹在「工具栏下沿 ~ 正文区底边」之间。
- `RteSelectionBubble.vue` 改用 `getReferencedVirtualElement` 输出参考矩形，
  `options` 固定为 `placement: 'bottom-start'` / `offset: 0` / `flip: false` / `shift: false`，
  避免 floating-ui 的二次偏移推翻避让结果。
- `appendTo` 改为 `document.body` + `strategy: 'fixed'`：浮条不再被
  `.rte-canvas`（`overflow:auto`）裁剪，下拉面板可以溢出正文区；
  同时用 `--rte-bubble-max-w` 变量把浮条宽度钳到正文可视区宽度内。
- 滚动重算：监听 `.rte-canvas` 的 `scroll`，60ms 节流后 dispatch
  `updatePosition`；选区被滚出正文可视区时 dispatch `hide` 直接收起浮条。

### 2.2 结构：次要操作收进「更多」

- 主条保留 15 个高频操作：段落样式 / 字体 / 字号 / 加粗 / 斜体 / 下划线 / 删除线 /
  行内代码 / 文字颜色 / 高亮 / 清除格式 / 链接 / 对齐 / 文内改写 / 更多。
- 「更多」面板收纳：无序列表 / 有序列表 / 任务列表 / 引用 / 添加评论 / 复制文字 /
  转为链接 / 转为表格，以及链接已存在时的打开 / 复制地址 / 取消链接。
- 浮条宽度由 821px → 642px（窄画布时自动换行，不再溢出）。

### 2.3 图标化

`pros/web/src/components/rteToolbarIcons.ts` 新增 6 个线稿图标并登记到 `toolbarIconMap`：
`IconComment` / `IconCopy` / `IconChainPlus` / `IconExternalLink` / `IconUnlink` / `IconMagic`，
替换「评 / 复 / 链 / 表 / 改 / 清 / ↗ / ⧉ / ✕」等字符按钮，浮条内 15 个按钮全部图标化。

### 2.4 样式（全部走 `telegram.css` 的 `--tg-*`）

- 容器：`--tg-surface` 白底、`--tg-radius-md` 12px 圆角、`--tg-border` 1px 发丝线、
  `--tg-shadow-2` 投影、`z-index: 60`（高于吸顶工具栏 40 与大纲 15）。
- 按钮：30×30、8px 圆角、hover `--tg-surface-2`、选中态 `--tg-blue-soft` 底 + `--tg-blue` 字。
- 下拉面板：12px 圆角 + `--tg-border` + `--tg-shadow-2`，条目 8px 圆角，
  选中态浅蓝底 + 蓝色字 + 对勾，危险项（取消链接）hover 转 `--tg-red`。
- 动效统一 `--tg-dur 160ms` + `--tg-ease`，`prefers-reduced-motion` 下关闭。

## 三、验证

浏览器活体（Playwright + 系统 Chrome headless，1600×1000，
文档 `0ba9737b-9e35-46f1-ae98-bed385dd20d1`）：

- 常规选中：浮条 `x=288 w=642 h=38`，右边缘 930 < 正文区右沿 1080（溢出 −150px），
  `elementFromPoint` 左右边缘命中的都是浮条自身，不再是大纲面板。
- 段落贴顶：选区 `top=365`，浮条自动翻到下方 `y=419`，与工具栏下沿 349 保持 70px 间距。
- 滚动出可视区：浮条自动隐藏（`hitClass = null`）。
- 「更多」面板：168×289，8 个条目，右对齐不溢出视口。
- 字体面板：148×345，圆角 12px、边框 `rgb(230,230,230)`、阴影 `rgba(15,23,42,.1) 0 8px 24px`。
- 截图：`/tmp/rte-bubble-normal.png`、`/tmp/rte-bubble-topedge.png`、`/tmp/rte-bubble-more.png`、
  `/tmp/rte-bubble-font.png`。

门禁：

- `cd pros/web && npx vitest run` → 429 文件 / 3096 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- `cd pros/api && go build ./... && go test ./internal/service/...` → ok（本轮无后端改动）。

## 四、遗留 / 风险

- 窄画布（正文可视区 < 320px）时浮条会换行成 3 行，观感偏重；后续可做「窄屏只留图标」模式。
- 浮条改为 `position: fixed` 挂 body：编辑器根节点上的 `data-rte-own` 点击拦截不再覆盖它
  （浮条本身在编辑器根之外，天然不会触发正文点击逻辑）。
- 未验证深色模式（`is-dark-editor`）下的浮条配色。
- 未跑 Safari / Firefox；定位逻辑只用 `getBoundingClientRect` 与 `DOMRect`，理论上通用，但未实测。

## 五、补充：浮条闪烁（内联展开导致的自激振荡）

**现象**：鼠标悬停「文内改写」时，工具条在 642×38 与 784×72 之间反复横跳，
菜单每隔约 240ms 消失又出现。

**根因**：`rte.bubbleRewrite` 的菜单节点是带 `v-if` 的动态 `div`
（`.rte-bubble-swatches.rte-bubble-rewrite`），编译后**没有带 scoped 的 `data-v-*` 属性**
（实测该节点 `scope=[]`，而它的父节点 `span.rte-bubble-slot` 是 `scope=[data-v-8f9639ab]`）。
于是 `editor.scoped.css` 里的
`.rte-bubble-swatches[data-v-8f9639ab] { position: absolute; … }` 整条落空，
菜单退回常规流 —— 工具条被撑成两行 → 按钮横向位移 → 指针离开按钮 → 悬停关闭 → 
工具条复原 → 指针又落回按钮 → 再次展开，形成自激振荡。

**修复**：不再依赖 scoped 规则，把浮层定位写进全局层
（`editor.global.css` 的 `.rte-selection-bubble .rte-bubble-swatches`）：
`position: absolute` + 12px 圆角 + `--tg-border` + `--tg-shadow-2`，
并给改写菜单单独做右对齐（`right: 0`）与 `is-up` 向上展开；
点击开合改走 `toggleRewrite()`，开合前先算一次上下可用空间。

**实测**：悬停「文内改写」「文字颜色」各 2.4s，浮条尺寸恒为 `642×38`（唯一值），
菜单 `position: absolute` / `display: grid` / 132×217；移开指针后两个菜单均正常收起；
页面无 JS 报错。截图 `/tmp/rte-bubble-rewrite.png`、`/tmp/rte-bubble-color.png`。
