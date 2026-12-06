# 分享页导出：让「导出格式白名单」真正生效

## 结论

- 分享者勾选的导出格式，**在分享页真的能用了**：分享页按白名单展示导出入口，
  访客导出前先向服务端报备，服务端确认策略允许后才在浏览器里生成文件；
  每次导出动作都会留痕（`share.export` / `share.export.blocked`）。
- 白名单为空（分享者没勾任何格式）时，分享页**不提供导出入口**——
  默认不把正文送出去，需要开放时分享者显式勾选。
- 「禁止访客导出（仅在线查看）」的分享仍然：没有导出入口、拦打印 / 另存、正文不进导出。

## 问题（改前）

1. **白名单形同虚设**：服务端下发 `allowedExports`，前端只用来显示一个「可导出 xxx」的标签，
   分享页**根本没有导出按钮**——勾了 Markdown 也导不出来，没勾也拦不住任何人（正文本来就在响应体里）。
2. **导出动作不留痕**：`POST /knowledge/shares/:token/export-attempt` 这条留痕接口
   在前端**从来没有被调用过**；而且 `RecordShareExportAttempt` 只在分享记录带 `project_id` 时写事件，
   文档没挂项目时分享的 `project_id` 为空 → 事件表（`project_id` 非空）写不进去 → **导出没有任何记录**。

## 变更

前端

- 新增 `pros/web/src/utils/shareExportOptions.ts`（纯逻辑，可单测）：
  - `shareExportFormats(policy)`：`exportsBlocked` → 空；`allowedExports` 为空 → 空；
    否则按 PDF / Markdown / HTML / Word / EPUB 的固定顺序取交集；
  - `shareExportAllowed(policy, format)`、`shareExportFileName(title, format)`、`shareExportLabel(format)`。
- 新增 `pros/web/src/utils/shareExportRunner.ts`：在浏览器里生成文件，复用编辑器已有的导出器
  （正文是净化后的 HTML 字符串，不是编辑器实例）：
  - Markdown → `htmlToMarkdown`；单文件 HTML → `buildSingleFileHtml`；
    Word → `buildDocxBlob`；EPUB → `buildEpub`；PDF → `buildPdfFromElement`（需要正文 DOM 元素）。
  - `downloadBlob(blob, filename)` 负责触发下载并回收 object URL。
- `pros/web/src/views/ShareView.vue`：头部按白名单渲染「导出」下拉；
  导出前调用 `reportShareExportAttempt(token, format)`，服务端返回不允许时**阻断并提示**；
  正文容器加 `ref`，供 PDF 导出栅格化使用。
- 新增单测 `pros/web/src/utils/shareExportOptions.test.ts`（4 例）：禁止导出 / 白名单为空 /
  白名单交集与顺序 / 文件名与非法字符。

后端

- `internal/service/knowledge_share_export.go`：
  - 新增 `shareEventProjectID(share)`：分享记录的 `project_id` 为空时，回查文档所属项目；
  - 仍定位不到项目时（文档与分享都不属于任何项目），改写 `core_activity_logs`
    （`action=share.export` / `share.export.blocked`，详情是**遮罩后的** token + 格式），
    保证「谁在什么时候把正文带走了」永远有痕迹。
- 新增单测 `internal/service/knowledge_share_export_audit_test.go`（3 例）：
  无项目 → 写活动日志；有项目 → 写 `kb_events` 且归属正确；禁止导出 → 事件类型可区分。

## 验证

- 单测：`go test ./internal/service/ -run "ShareExportAttemptRecords" -count=1` → 3 例通过；
  `npx vitest run src/utils/shareExportOptions.test.ts` → 4 例通过。
- 活体（本地 API :3000 + 前端 5173）：
  - 分享（`allowedExports=["md","html"]`）的分享页出现「导出」按钮，
    下拉项 = `["Markdown","HTML"]`（白名单外的格式不出现）；
  - 点 Markdown → 浏览器下载 `ZZ-分享导出白名单.md`，内容为
    `# 季度复盘` / `本周完成 **关键路径** 梳理。` / `- 甲` / `- 乙`（HTML→Markdown 正确）；
  - 导出上报后查库：`share.export | success | 95ddcc******** md`（token 已遮罩）；
  - 页面 console 错误 0 条；截图 `/tmp/share-export-menu.png`。
- 门禁：`go build ./... && go vet ./internal/... && go test ./internal/...` 全绿；
  `npx vitest run` 413 文件 / 3006+ 通过 / 0 失败；`npx vue-tsc -b` 0 error。

## 四、补充：导出上报也必须过白名单（策略探针）

- `POST /knowledge/shares/:token/export-attempt` 原来**不校验白名单**：
  不在名单里的访客也能拿到 `allowed=true/false` 的策略反馈，
  等于一个「这份分享允许哪些格式」的探针；虽然正文拿不到，但策略本身不该外泄。
- 修复：
  - 后端 `RecordShareExportAttempt(token, format, viewer)` 先 `shareAllowed`，
    不在名单里直接返回 `ErrShareForbidden`（403）；
  - 前端 `reportShareExportAttempt` 区分「服务端明确拒绝（403/404）」与「上报没送到（网络抖动）」：
    前者**阻断导出**，后者放行（否则一次断网就把导出全禁了）。
- 活体：白名单分享 → 匿名上报导出 = **403**；白名单内访客上报 = `{"allowed":true}`；
  匿名读分享 = 403，白名单内读分享 = 200。
- 回归：`internal/service/knowledge_share_export_audit_test.go` 新增 1 例
  （匿名 / 白名单外登录用户被拒，白名单内放行）。

## 五、分享页评论的作者归属修正

- 分享页评论原来一律记在**分享创建者**名下（`AuthorUserID = share.CreatedBy`）：
  访客的评论在评论列表里显示成作者自己写的，归属失真。
- 修正：登录访客记到**访客本人**，匿名访客仍记到分享创建者（匿名没有身份，保留既有约定）。
- 回归：`internal/service/knowledge_share_comment_author_test.go`（1 例）。

## 六、遗留与风险

- **访客仍是匿名**：导出留痕记在分享创建者名下（无项目时）或项目事件里，
  记不到具体访客身份——分享页没有登录态，这是设计如此。
- **白名单为空 = 不提供导出**：与服务端「空串 = 不额外限制」的语义不同。
  这是有意收紧：分享者不勾选就不给导出入口；真要开放，去分享对话框勾选。
- **PDF 导出依赖正文 DOM**：分享页正文是净化后的静态 HTML，图表等动态块在分享页本来就渲染不出来，
  PDF 里同样没有——不是本次引入的问题。
- **docx / epub / pdf 的体积与耗时**未在超长文档上压测，访客端可能卡顿。
