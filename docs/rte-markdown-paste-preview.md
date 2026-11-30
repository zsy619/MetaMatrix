# 富文本编辑器：Markdown 粘贴解析 + 实时预览

## 目标

1. 纯文本 Markdown 粘进编辑器时，直接按 Markdown 语法落成结构化内容（标题 / 列表 / 任务项 / 表格 / 引用 / 代码块）。
2. 提供 Markdown 实时预览：左边改源码，右边即时渲染，确认后可整篇写回正文。

## 实现位置

| 能力 | 文件 |
| --- | --- |
| Markdown → HTML 解析器（导入与粘贴共用） | `pros/web/src/utils/rteMarkdown.ts` |
| HTML → Markdown 导出（预览回写用） | `pros/web/src/utils/rteExportMd.ts` |
| 粘贴拦截与解析反馈 | `pros/web/src/components/rte/composables/useRteExtensions.ts` |
| 导入 / 实时预览弹窗状态 | `pros/web/src/components/rte/composables/useImport.ts` |
| 弹窗与底部条入口 | `pros/web/src/components/RichTextEditor.vue`、`pros/web/src/components/rte/RteDocumentBody.vue`、`pros/web/src/components/rte/RteToolbar.vue` |

## 粘贴判定（`utils/rtePasteMarkdown.ts`）

| 剪贴板 | 判定 | 结果 |
| --- | --- | --- |
| 只有纯文本 | 命中 Markdown 特征 → 解析 | 标题 / 列表 / 任务项 / 表格全部还原 |
| 纯文本 + HTML（网页、飞书、Notion 复制都会带） | 强 Markdown 特征（标题、引用、表格分隔行、代码围栏、任务项）→ 解析 | **这是此前"粘贴没解析"的根因**：旧逻辑只要看到 HTML 就走富文本 |
| 纯文本 + HTML，特征弱（只有 1~2 个列表项） | HTML 带图片 / 表格 / 媒体 → 保留富文本 | 避免富结构在 Markdown 解析里丢失 |
| 纯文本 + HTML，特征弱，HTML 只是文本包装 | 解析 | 渲染文本与纯文本一致时按 Markdown 走 |
| 纯文本没有 Markdown 特征 | 不解析 | 普通富文本粘贴行为不变 |

打分规则见 `markdownHits`：标题 +2、引用 +1、任务项 +2、代码围栏 +2、表格分隔行 +3、普通列表项 +1；总分 ≥ 2 视为像 Markdown，≥ 3 视为强 Markdown。

## 三种粘贴姿势

1. **直接粘贴**：剪贴板里是 Markdown 源码 → 自动解析（带 HTML 包装也能解析）。
2. **⌘/Ctrl + ⇧ + M**：下一次粘贴强制按 Markdown 解析（无视剪贴板 HTML），编辑器会提示"下一次粘贴将按 Markdown 解析"。
3. **工具栏「更多 → 粘贴·MD源」**：读取剪贴板纯文本，按 Markdown 解析后插入光标处（浏览器不授权读剪贴板时改用第 2 种）。

另有「更多 → 粘贴格式 → 粘贴·MD」开关：打开后**之后每次粘贴**都按 Markdown 解析。

## 行为

- **粘贴即解析**：`useRteExtensions` 的 `handlePaste` 在「粘贴·MD」强制模式与智能识别模式下走 `markdownToHtml`；
  解析完成后弹出结构反馈（标题 / 列表 / 任务项 / 表格 / 引用 / 代码块数量），用户能确认「确实被当成 Markdown 解析」。
- **实时预览**：`openMarkdownPreview(html)` 把当前正文反向导出为 Markdown 源码，打开同一个弹窗；
  源码改为可编辑 textarea，`watch(markdownSource)` 每改一个字就重新解析并刷新右侧预览。
- **写回正文**：`confirmMarkdownImport()` 在落库前以源码重新解析一次，避免「改完源码立刻点确认」时读到旧预览。

## 清单层级还原（本次修订点）

真实清单体笔记常用 **1 个空格** 做子项缩进：

```md
- [x] 父项
 - 子项
```

- 解析侧（`rteMarkdown.ts`）：列表项正文收集中，比当前列表更深缩进的列表行按子列表处理，不再拍平成同级条目。
- 导出侧（`rteExportMd.ts`）：`listItemsToMd` 递归输出嵌套列表，嵌套任务项保留勾选框，子项按 4 空格缩进。

往返实测（504 行清单笔记样本）：`li` 332 → 332，任务项 293 → 293，标题 5/42、强调 87 全部保留。

## 验证

```bash
cd pros/web
npx vitest run src/utils/rteMarkdownNesting.test.ts src/utils/rteMarkdown.roundtrip.test.ts \
  src/components/rte/composables/useImport.test.ts
npx vitest run          # 全量：仅 rteRevisions（时区相关）为既有失败
npx vue-tsc -b --pretty false   # 52 处既有错误，全部在 rte/** 与既有测试文件，本次未新增
```
