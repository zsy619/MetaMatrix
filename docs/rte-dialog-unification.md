# 富文本编辑器弹窗统一（对齐全局设计规范）

> 目标：把富文本编辑器里 **全部自绘弹窗**（19 类）收敛到 `AGENTS.md §2` 的
> 「Telegram Web K」全局规范 —— 纯白底、12px 圆角、中性投影、暗化模糊遮罩、
> 16px/600 左对齐标题 + 28×28 关闭按钮、12px 圆角输入、36px/88px 按钮、
> 底部动作区右对齐。

## 一、结论

- 新增**唯一**弹窗皮肤层 `pros/web/src/components/rte/styles/telegram.dialogs.css`，
  在 `RichTextEditor.vue` 里排在 `editor.scoped.css → editor.global.css → telegram.ui.css`
  **之后**加载，统一压住此前分散在 5 个文件里的 20+ 套写法。
- 19 类 RTE 弹窗全部命中同一套外壳规则；Element Plus 弹窗（`el-dialog` /
  `el-message-box`）本来就由 `telegram.css` 统一，**不需要改**。
- 补齐了此前缺失的标题栏与关闭按钮：插入图片、选择附件、插入/播放视频音频
  三个弹窗原本**连标题都没有**；其余 16 个弹窗统一成「标题 + ✕」结构。
- 实测（Playwright + 系统 Chrome，文档 `标准流程 SOP`）：
  外壳 `border-radius: 12px`、`box-shadow: 0 24px 64px rgba(15,23,42,.18)`、
  `background: rgb(255,255,255)`；遮罩 `rgba(0,0,0,.45) + blur(3px)`；
  标题 `16px/600` 左对齐；关闭按钮 `28×28 / 8px`；动作区 `display:flex` +
  `justify-content: flex-end`；动作按钮 `36px` 高、`min-width: 88px`、圆角 `12px`。

## 二、改之前的问题（逐条实测）

1. **圆角不统一**：`.rte-link-dialog` / `.rte-table-dialog` / `.rte-formula-dialog` /
   `.rte-note-dialog` / `.rte-link-import-dialog` / `.rte-print-preview-dialog` /
   `.rte-image-dialog` 都是 `10px`，规范是 `12px`。
2. **投影不统一**：多数是 `0 16px 48px rgba(15,23,42,.16)`，打印预览是
   `0 12px 40px rgba(0,0,0,.18)`，规范是 `0 24px 64px rgba(15,23,42,.18)`。
3. **遮罩超标**：`telegram.ui.css` 把 `.rte-modal-overlay` 覆盖成
   `rgba(15,23,42,.32) + blur(6px)`，与全局 `telegram.css` 的
   `rgba(0,0,0,.45) + blur(3px)` 冲突（RTE 层反而压过了全局层）。
4. **主按钮不是品牌色**：`.rte-modal-confirm` / `.rte-btn.is-primary` / `.rte-note-insert`
   用的是浅靛 `#8da5ff`，规范是实心品牌蓝。
5. **按钮圆角被写死**：`.rte-modal-actions button { border-radius: 6px !important }`，
   与规范 12px 冲突（治理弹窗上一轮已经为此单独打过补丁）。
6. **底部动作区左右等分**：`.rte-modal-actions` 是 `grid-template-columns: 1fr 1fr`，
   规范要求右对齐紧凑按钮；三个按钮时还会溢出成两行。
7. **标题不统一**：`.rte-table-title` / `.rte-note-title` 是居中 18px/700，
   规范是左对齐 16px/600。
8. **三个弹窗没有标题**：插入图片、选择附件、插入视频/音频——用户只能靠猜。
   插入图片弹窗顶部直接是页签，看起来像面板不像弹窗。
9. **输入框圆角不统一**：`.rte-link-field input` / `.rte-image-url-textarea` /
   `.rte-table-field` 分别是 6px / 6px / 6px，规范是 12px + 聚焦柔光环。

## 三、变更清单

### 3.1 新增统一皮肤层

`pros/web/src/components/rte/styles/telegram.dialogs.css`（9 节）：

1. **外壳**：`--rte-dlg-radius: 12px` + `--rte-dlg-shadow: 0 24px 64px rgba(15,23,42,.18)`
   + 白底 + 1px 发丝线，命中
   `.rte-modal` / `.rte-link-dialog` / `.rte-table-dialog` / `.rte-table-ops-sheet` /
   `.rte-link-import-dialog` / `.rte-note-dialog` / `.rte-formula-dialog` / `.rte-image-dialog` /
   `.rte-attach-dialog` / `.rte-print-preview-dialog` / `.rte-md-import-dialog` /
   `.rte-snippet-dialog` / `.rte-qr-card` / `.rte-cp-panel` / `.rte-find-dialog` /
   `.rte-pagesetup-modal` / `.rte-mention-perm-modal` / `.rte-crossdoc-modal` /
   `.rte-optimize-dialog` / `.rte-echarts-dialog`。
2. **遮罩**：`rgba(0,0,0,.45) + blur(3px)`，覆盖 `.rte-modal-overlay` /
   `.rte-note-overlay` / `.rte-print-preview-overlay` / `.rte-qr-mask`。
3. **标题栏**：新增 `.rte-dlg-head` / `.rte-dlg-title` / `.rte-dlg-close`
   （标题 16px/600 左对齐 + 底部发丝线 + 28×28/8px 关闭按钮）。
   旧的裸标题（`.rte-modal-title` / `.rte-table-title` / `.rte-note-title` /
   `.rte-formula-title` / `.rte-attach-title` / `.rte-cp-title` / `.rte-qr-card h3`）
   也一并左对齐化，作为兜底。
4. **输入**：`.rte-note-field` / `.rte-table-field` / `.rte-link-field input` /
   `.rte-image-url-textarea` / `.rte-cp-input` / `.rte-cp-textarea` /
   `.rte-qr-card input` / `.rte-find-input` → 12px 圆角 + 发丝线，
   聚焦 `border-color: var(--rte-tg-accent)` + `0 0 0 3px rgba(51,112,255,.14)`。
5. **按钮**：`.rte-modal-actions button` / `.rte-note-actions button` / `.rte-btn` /
   `.rte-print-preview-actions button` → `height/min-height: 36px`、`min-width: 88px`、
   圆角 12px；主按钮实心 `--rte-tg-accent`（hover 加深 + 上浮 1px），
   次按钮白底 + 发丝线 + 浅灰 hover。
6. **动作区**：`.rte-modal-actions` / `.rte-note-actions` 改 `display: flex` +
   `justify-content: flex-end` + `gap: 8px`；
   **保留**两类例外：`.rte-modal-actions.is-row`（提及权限三按钮等分）与
   `.rte-snippet-dialog .rte-modal-actions`（3/4 列等分）仍是 grid。
7. **分段控件**：插入图片 / 附件 / 音视频弹窗的页签由「下划线 Tab」改成
   §2 的「灰底容器 + 白色药丸选中块」，与治理弹窗的分段控件一致。
8. **打印预览**：标题栏与正文同一套表面，边框 / 投影对齐。
9. `prefers-reduced-motion` 下关掉弹窗内按钮的位移与过渡。

### 3.2 补齐标题栏与关闭按钮（`RtePortals.vue` / `RteAvPickDialog.vue`）

| 弹窗 | 改动 | 关闭动作 |
| --- | --- | --- |
| 插入注释 | 居中标题 → 标题栏 + ✕ | `closeNoteDialog` |
| 页面设置 | 标题栏 + ✕ | `closePageSetup()` |
| 跨文档 | 标题栏 + ✕ | `closeCrossDoc()` |
| @ 提及权限 | 标题栏 + ✕ | `mentionPermOpen = false` |
| 公式编辑器 | 标题移到头部最左，✕ 移到最右 | `closeFormulaDialog` |
| 表格操作 / 插入表格 | 标题栏 + ✕ | `closeTableOpsSheet` / `closeTableDialog` |
| 导入链接 | 标题栏 + ✕ | `closeImportLinkDialog` |
| 打印预览 | 标题 + ✕（✕ 放到工具条最右） | `closePrintPreview` |
| 文档书签 / 脚注 | 标题栏 + ✕ | 对应面板开关 |
| 检查报告 / 交叉引用 | 标题栏 + ✕ | 对应面板开关 |
| 阅读时长 / 文本片段 | 标题栏 + ✕ | 对应面板开关 |
| 统一询问 / 插入网页卡片 | 标题栏 + ✕ | `closeAskDialog('cancel')` / `closeLinkCardDialog` |
| 一键生成图表 | 头部右侧补 ✕ | `echartsDialogOpen = false` |
| **插入图片** | **新增标题「插入图片」+ ✕**（原本无标题） | `closeImageDialog` |
| **选择附件** | 标题栏 + ✕（原本只有纯标题） | `closeAttachDialog` |
| **插入视频 / 音频** | **新增标题 + ✕**（原本无标题） | `picker.close()` |

已有标题栏、未改结构的弹窗：查找与替换（拖拽条，自带 ✕）、文档治理（水印 / 外链，
上一轮已改版）、Markdown 导入（自带标题栏 + ✕）、二维码（`RteQrDialog.vue`）。

## 四、验证

### 4.1 浏览器实测（Playwright + 系统 Chrome，1600×1000）

文档 `标准流程 SOP`（`0ba9737b-9e35-46f1-ae98-bed385dd20d1`），逐个弹窗读取
`getComputedStyle`：

| 弹窗 | 圆角 | 投影 | 遮罩 | 标题 | 关闭钮 | 动作区 | 动作按钮 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 公式编辑器 | 12px | `0 24px 64px rgba(15,23,42,.18)` | `rgba(0,0,0,.45)` + `blur(3px)` | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 插入图片 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 选择附件 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 插入二维码 | 12px | 同上 | `rgba(0,0,0,.45)` | 16px/600 左 | — | — | — |
| 插入注释 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 文档书签 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 插入交叉引用 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| @ 提及权限 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | grid（is-row 例外） | 36px / 88px / 12px |
| 文档治理 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 打印预览 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |
| 查找与替换 | 12px | 同上 | 无遮罩（浮条，不遮正文） | 16px/600 左 | 28×28/8px | — | — |
| 插入视频 / 音频 | 12px | 同上 | 同上 | 16px/600 左 | 28×28/8px | flex / end | 36px / 88px / 12px |

截图（绝对路径）：

- `/tmp/rte_dlg/02-formula.png`（公式编辑器）
- `/tmp/rte_dlg/04-print.png`（打印预览）
- `/tmp/rte_dlg/05-image.png`（插入图片，含分段控件 + 新标题栏）
- `/tmp/rte_dlg/07-qr.png`（插入二维码）
- `/tmp/rte_dlg/08-note.png`（插入注释）
- `/tmp/rte_dlg/12-govern.png`（文档治理，确认未回退）
- `/tmp/rte_dlg/16-video.png`（插入视频）

运行期无 `pageerror`。

### 4.2 门禁

```bash
cd pros/api && go build ./... && go test ./internal/service/...   # 通过
cd pros/web && npx vitest run                                   # 320 passed / 1 failed
cd pros/web && npx vue-tsc -b --pretty false                     # 52 errors（= 基线）
```

- vitest 唯一失败是 `src/utils/rteRevisions.test.ts` 的时区用例，改动前后一致（基线噪声）。
- vue-tsc 的 52 个错误全部落在 `src/components/rte/**` 与 `src/utils/rte*.ts` 的历史噪声，
  本轮新增文件（`telegram.dialogs.css` / `RteAvPickDialog.vue` / `RtePortals.vue`）
  **没有新增报错**。

## 五、遗留与取舍

1. **RTE 层仍用自己的品牌色 `#3370ff`**（`--rte-tg-accent`），与全局
   `--tg-blue #3390ec` 有细微色差。RTE 工具栏、选中态、聚焦环一直用前者，
   弹窗保持同一主色才不会在编辑器内部出现两种蓝；改主色属于另一件事。
2. **查找与替换是浮条不是模态弹窗**，刻意不带遮罩（避免遮住正文），
   外壳仍按浮层规格（12px 圆角 + 发丝线 + 中等投影）。
3. **二维码弹窗**保留了「分组卡片」信息架构（内容 / 配置 / 预览），
   只是把外壳从浅灰页面底改成白底并给内层分组卡补了发丝线。
4. **表格 / 图表两类弹窗**本轮没能在自动化脚本里点开（入口是 hover 展开的
   下拉菜单），但它们的外壳类名都在统一选择器里，与已实测的弹窗走同一条规则。
5. 未做 Safari / Firefox 兼容验证；未验证深色模式下的弹窗。

## 六、按钮图标与危险语义

### 6.1 为什么底部动作区不全面图标化

规范 `docs/design/telegram-design-system.md:59` 只对**消息框提示区**要求
「图标 + 标题 + 说明」；底部动作区规定的是几何（右对齐 / 主蓝次白 / 12px / 最小 88px）。
给「取消 / 保存 / 关闭」这类高频按钮都加图标，会在大弹窗底部形成一片噪点，
反而稀释「删除」这类真正需要被看见的动作。因此只在两类位置加图标：

- **危险动作**：必须一眼可辨（红字 + 红描边 + 垃圾桶图标）；
- **面板内的功能性按钮**（打印预览的「打印」、素材库 / 图片库工具条的「删除」）。

### 6.2 改动清单

- 新增 `pros/web/src/components/common/dialogIcons.ts`：6 个线稿图标
  （Delete / Print / Download / Copy / Plus / Link），24×24 viewBox、
  `width/height: 1em`、`stroke: currentColor`，不引入 `@element-plus/icons-vue`
  （它不是本项目依赖，避免幽灵依赖）。
- `telegram.dialogs.css`：`.rte-modal-danger`（红字 + 红描边 + hover 浅红底）、
  `.rte-btn-ico`（inline-flex / gap 6px / svg 15px）。
- `telegram.css`：`.el-message-box.rte-confirm-danger` 把 Element Plus 的
  warning 状态图标与确定按钮都染成 `--tg-red`。
  **注意**：Element Plus 2.x 的状态图标类名是 `.el-message-box__status`
  （旧版本才是 `.el-message-box__icon`），两个选择器都要写，否则图标仍是橙色。
- 片段弹窗「删除」：`.rte-modal-cancel` → `.rte-modal-danger` + Delete 图标。
- 素材库 / 图片库工具条「删除」、打印预览「打印」：补图标。
- 15 处删除类 `ElMessageBox.confirm` 补 `customClass: 'rte-confirm-danger'`
  （素材库 / 标签页 / 流程图 / 表格 / 图表 / 页面设置 ×2 / 节点画布 /
  思维导图 / 空间成员 / 知识库 ×4 / 文档覆盖）。
  刻意不加：`useFindReplace.ts` 的「全部替换」——可撤销，保留 warning 橙。

### 6.3 实测数值

- 片段弹窗「删除」：`color rgb(245,63,63)`、`border-color rgb(245,63,63)`、
  `background #fff`、按钮 `142×36`、图标 `15×15`。
- 打印预览「打印」：按钮 `88×36`、图标 `15×15`、图标容器 `inline-flex`、`gap 6px`。
- 危险确认框「移入回收站」：状态图标 `rgb(229,57,53)`、
  确定按钮 `background rgb(229,57,53)` / 白字、取消按钮白底。

截图：

- `/tmp/rte_dlg2/17-danger-btn.png`
- `/tmp/rte_dlg2/19-print-icon.png`
- `/tmp/rte_dlg2/18-confirm-danger.png`

### 6.4 门禁

```bash
cd pros/api && go build ./... && go test ./internal/service/...   # 通过
cd pros/web && npx vitest run                                   # 322 files / 2309 passed / 1 skipped
cd pros/web && npx vue-tsc -b --pretty false                     # 9 errors（全部在 RtePortals 历史代码，本轮 0 新增）
```
