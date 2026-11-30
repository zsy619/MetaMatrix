# 图标徽标在选择器外的统一渲染（数字 0~99 / 字母 A~Z）

> 范围：`pros/web/src/utils/iconBadge.ts`（判定）、`pros/web/src/styles/iconBadge.css`（样式）、
> `pros/web/src/components/common/IconGlyph.vue`（渲染出口），
> 以及 10 个图标展示位。
> 起因：徽标型图标在选择器里是彩色徽标，选完落到页面上却退化成白底黑字纯文本。

## 一、结论

- **徽标样式从 IconPicker 的 scoped CSS 提到全局**（`styles/iconBadge.css`），
  选择器与页面展示位共用同一套形状 / 配色，不再两套样式各自漂移。
- 新增渲染出口 `IconGlyph.vue`：**先判定、再渲染**——
  数字 0~99 → 品牌蓝圆角方块，字母 A~Z → 靛紫圆形，其它字符原样输出。
- 10 个展示位全部接入：知识库目录树（3 处）、文档标题、画布面板、项目详情（画布 / 项目 / 编辑预览）、
  文件夹面板（2 处）、附件面板（2 处）、知识库首页（2 处）、右键级联菜单（3 处）、新建项目弹窗。
- 原有图标零影响：keycap 数字 0️⃣–9️⃣ 与方块字母 🅰🅱🅾🅿 仍走原字符渲染，
  判定表只含「数字 0~99」与「字母 A~Z」这 126 个纯文本字符。

## 二、问题

- `iconData.ts` 里数字 / 字母是 `badge: 'number' | 'letter'` 条目，**字符本身就是 `"A"` / `"42"`**（没有 Unicode 字形）。
- 徽标样式原本只写在 `IconPicker.vue` 的 scoped CSS 里（`.icon-picker__badge`）。
- 所有展示位都是 `{{ node.icon }}` 这类**纯文本插值** → 徽标底色、圆角、字重全部丢失，
  页面上的「A」变成白底黑字，和选择器里看到的完全不是一回事（用户反馈的原话：
  「选择图标后展示变色，看看是不是真实的图标」）。

## 三、变更

### 3.1 判定：`pros/web/src/utils/iconBadge.ts`

- 从 `ICON_SEARCH` 建 `Map<char, 'number' | 'letter'>`（构建期一次，运行时 O(1)）。
- `iconBadgeKind(char)`：命中返回类型，否则 `null`（`''` / `null` / `undefined` 安全）。
- `ICON_BADGE_TOTAL` = 126（100 数字 + 26 字母）。

### 3.2 样式：`pros/web/src/styles/iconBadge.css`

- `.mm-icon-badge`：品牌蓝方块（`--tg-blue`），圆角 = 直径 × 0.33，字号 = 直径 × 0.54。
- `.mm-icon-badge.is-letter`：靛紫圆形（`--tg-purple`），字号 = 直径 × 0.58。
- 直径 / 字号通过 `--mm-badge-size` / `--mm-badge-font` 两个变量下发，
  **形状与配色只在全局这一处定义**，令牌全部取自 `telegram.css` 的 `--tg-*`。
- `main.ts` 在 `telegram.css` **之后**导入，保证令牌已就绪。

### 3.3 渲染：`pros/web/src/components/common/IconGlyph.vue`

- `<IconGlyph :char="node.icon" :size="17" />`：徽标 → 带色徽标；非徽标 → 原字符。
- 尺寸按展示位给定（目录树 17、文档标题 22、项目头 30、选择器 24、行内 14~15）。

### 3.4 展示位接入（按图标语义分三类）

- **磁贴型**（目录树节点、文档标题、画布面板、项目头、文件夹头、附件头、新建项目预览）：徽标 17~30px。
- **行内型**（知识库首页列表 / 看板卡片、级联菜单）：徽标 14~15px，与标题基线对齐。
- **选择器**：改用全局 `.mm-icon-badge`，底栏「当前图标」用 20px 小一号。

## 四、验证

### 4.1 浏览器实测（Playwright + 系统 Chrome，headless）

- 目录树节点选「字母 A」→ `.kn-tree__node-icon .mm-icon-badge`：
  `text=A`、`background=rgb(139, 92, 246)`、`border-radius=50%`、`17×17px`、`font-size=10.8px`。
- 文档标题（标准流程 SOP）选「A」→ `.doc-view__icon .mm-icon-badge`：
  `text=A`、`rgb(139, 92, 246)`、`50%`、`22×22px`。
- 项目图标选「42」→ `.pg-hero-emoji .mm-icon-badge`：
  `text=42`、`rgb(51, 144, 236)`、`border-radius=9.9px`、`33×30px`。
- 选择器内：数字 42 → `rgb(51, 144, 236)`、`border-radius=7.92px`、`27×24px`；
  字母 A → `rgb(139, 92, 246)`、`50%`、`24×24px`。
- 页面 `pageerror` = 0（不删引导浮层 DOM 的干净流程下）。
- 测试期间改动的数据已全部还原：节点图标 → `📌`、文档图标 → `🎛️`、项目 emoji → `♝`。

截图：`/tmp/badge-tree.png`、`/tmp/badge-docview.png`、`/tmp/badge-project.png`、`/tmp/badge-picker.png`。

### 4.2 门禁

    cd pros/api && go build ./... && go test ./internal/service/...   → ok
    cd pros/web && npx vitest run                                   → 317 files / 2268 passed / 1 failed
       （唯一失败：src/utils/rteRevisions.test.ts 时区用例，基线噪声）
    cd pros/web && npx vue-tsc -b --pretty false                    → 52 errors（= 基线）
       新增 / 改动的文件 0 错误

新增测试 `pros/web/src/utils/iconBadge.test.ts`（4 条）：数字 / 字母 / 非徽标 / 126 个字符全覆盖。

## 五、遗留 / 风险

- 未验证 Safari / Firefox（徽标是纯 CSS + `border-radius`，跨浏览器风险低）。
- 「最近使用」与徽标判定无关；但**已存库的老数据**（例如早期写入的裸 `"A"`）在本次改动后
  会自动按徽标显示——这正是本次要修的行为，不需要数据迁移。
- 模板中心的模板图标（`tpl.icon`）仍是后端固定 emoji，未接入徽标判定（模板不走图标选择器）。
- 未做「用户自定义图标值恰好是单个大写字母」的歧义消解：任何 `"A"`~`"Z"` 都会按字母徽标渲染，
  这是图标库登记制（`ICON_SEARCH`）的必然结果，与「数字与字母」分组语义一致。
