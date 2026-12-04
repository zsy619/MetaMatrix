# 品牌九宫格加载动画（BrandMatrix）

## 结论

登录 / 注册页提交遮罩里那套「元矩阵九宫格」动画，原来是**长在 `AuthSubmitOverlay` 内部**的私货：
DOM 结构与三段 keyframes（`overlay-pulse` / `overlay-breathe` / `overlay-dot`）全写在遮罩组件的
scoped CSS 里，别的组件拿不到。结果就是：附件预览、Office 预览这类**局部**加载态只能退化成
一行灰字「文档加载中…」，系统在忙什么完全看不出来。

本轮把这套动画抽成可复用组件 `pros/web/src/components/ui/BrandMatrix.vue`，
并接入附件面板与 Office 预览弹窗的 9 处加载态。主界面走 Telegram 设计系统的 `--tg-*` 令牌，
登录遮罩保留自己的 `--mm-*` 皮肤，**登录页视觉零变化**。

## 组件

`pros/web/src/components/ui/BrandMatrix.vue`

- props
  - `size?: 'sm' | 'md'`（默认 `sm`）：`sm` 适合行内提示，`md` 适合面板级空态
  - `label?: string`：文案；给了才渲染文字
  - `ellipsis?: boolean`（默认 `true`）：文案末尾的三点跳动
- 视觉：3×3 九宫格，8 个外围格沿对角线依次脉冲（延迟由内联 `--i` 决定，`calc(var(--i) * 0.11s)`），
  中心格持续呼吸并带白色圆点
- 无障碍：有 `label` 时根元素 `role="status" aria-live="polite"`；无 `label` 时不播报（纯装饰）
- 动效降级：`prefers-reduced-motion: reduce` 下全部关掉动画，保留静态配色
- 颜色：只走 CSS 变量 `--bm-accent` / `--bm-accent-soft` / `--bm-label`，
  默认回退 `--tg-blue` / `--tg-blue-soft` / `--tg-text-2`；**不新增任何颜色令牌**
- **九宫格几何**：中心格（呼吸 + 白点）固定在第 2 行第 2 列，8 个外围格占其余 8 位；
  脉冲步号按**反对角线**分组（左上角 0 → 右下角 4），波纹沿对角线推进而非按行平铺

## 遮罩定位修正

`AuthSubmitOverlay` 原来把卡片吸在视口顶部（`align-items: flex-start` + `padding-top: 14px`），
提交时进度卡飘在页面顶端、离用户视线焦点很远。改为视口正中
（`align-items: center` + 去掉 `padding-top`），上下左右留白完全相等。

## 接入点

- `pros/web/src/components/ui/AuthSubmitOverlay.vue`
  删除内部九宫格 DOM 与三条 keyframes，改用 `<BrandMatrix class="auth-overlay__matrix" size="sm" />`；
  `.auth-overlay__matrix` 只保留皮肤覆盖：
  `--bm-accent: var(--mm-blue); --bm-accent-soft: var(--mm-blue-soft); --bm-label: var(--mm-muted);`
- `pros/web/src/components/knowledge/AttachmentPanel.vue`
  8 处加载态（面板级「加载中」+ 内嵌区图片 / 文档 / PDF / Markdown / 文本 + 全屏层同款）
  全部换成 `<BrandMatrix size="md" label="…" />`
- `pros/web/src/components/common/OfficePreviewDialog.vue`
  「文档加载中…」→ `<BrandMatrix size="md" label="文档加载中" />`

## 验证

单测（`npx vitest run`）

- `pros/web/src/components/ui/brandMatrix.test.ts`：9 格渲染 / 无 label 不播报 / 有 label 为 `status` /
  sm-md 尺寸类 / `--i` 延迟变量 —— 5 条全过
- `pros/web/src/components/knowledge/AttachmentPanel.test.ts`：新增第 10 条
  「加载态用登录页的九宫格动画，而不是一行灰字」—— 断言 `.brand-matrix` 存在、9 格、文案含「PDF 加载中」
- `authSubmitOverlay.test.ts` + `loginProgress.test.ts` 22 条全过（登录页无回归）
- `npx vue-tsc -b --pretty false` → **0 error**

浏览器活体（Playwright + 系统 Chrome headless，本地 5173）

- 附件面板 PDF 加载态：`.kn-att__loading` box `{x:280, y:220, w:1160, h:680}`；
  `.brand-matrix` box `{x:822, y:506, w:76, h:76}`，9 格；
  `cellBg=rgba(51,144,236,0.51)`、`cellAnim=bm-pulse-3edc56c1`、`cellDelay=0s`、
  `coreBg=rgb(51,144,236)`，文案「PDF 加载中」
  截图：`/tmp/bm-loading.png`
- 登录提交遮罩：`.auth-overlay` 存在，`.auth-overlay__matrix` 9 格，改动前后视觉一致
  截图：`/tmp/bm-login-overlay.png`
- 登录提交遮罩（居中 + 九宫格几何修正后，视口 1400×880）：
  面板 box `{x:566, y:389, w:268, h:103}`，
  四边留白 `left 566 / right 566 / top 389 / bottom 389`（上下左右完全相等）；
  中心格实测在 `row 2 / col 2`，九宫格 9 格
  截图：`/tmp/auth-overlay-center.png`

## 遗留

- `DocView` / `CanvasPanel` / `MindmapEditor` 的面板级加载走的是另一套 `AppLoading.vue`
  （环形 + 九宫格），**本轮未统一**；后续可让 `AppLoading` 也切到 `BrandMatrix`。
- `RteAttachmentPreview.vue` 的「正在打开附件…」未改。
- 移动端窄屏下「九宫格 + 文案」组合未做专项适配。
