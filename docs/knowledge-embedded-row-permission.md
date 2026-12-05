# 知识库 · 内嵌多维表格的行数据与分享边界（清单 v5 #34）

## 结论

- 分享链接在「禁止复制」时，正文里**内嵌多维表格块的行数据**不再随响应体下发；
  字段结构（fields）、视图配置（views）、块标题保留，行数据（rows）与行指纹（syncedFp）被剥掉，
  并打上 `data-rows-hidden="1"`，分享页显示明确的占位文案。
- 「允许复制」或「可编辑角色」时行为不变：能编辑的人本来就能改内容，剥数据只会让块级能力失灵。
- 这一条只解决**匿名分享读者**这一条敞口；知识库体系内**没有行级权限模型**
  （只有空间角色 admin/editor/viewer），所以 Stage 2 需要先补行权限模型，再谈渲染时实时取数。

## 问题（改前）

- 内嵌表格块把行数据写在 HTML 属性 `data-sheet` 里：
  `data-sheet="{&quot;sheet&quot;:{&quot;fields&quot;:[...],&quot;rows&quot;:[{&quot;cells&quot;:{...}}]}}"`。
- `data-synced-fp` 是行内容的指纹（`rows[].cells`），同样带出行数据。
- 分享页只渲染字段结构，看起来"没问题"，但**打开分享链接看源码就能拿到全部行数据**。
- 此前 `stripReusableAttrs` 只剥块 ID / 交叉引用 / 书签 / 评论锚点 / 同步块 ID，剥不动行数据。

## 变更

后端

- 新增 `pros/api/internal/service/knowledge_embed_strip.go`：
  - `StripEmbeddedRows(html string) (string, int)`：逐个定位 `data-type="database-block"` 标签，
    解析其 `data-sheet`（HTML 实体反转义 → JSON），**只删 `sheet.rows`**，
    保留 fields / views / activeViewId，再把属性值转义回写；
  - 同时删除 `data-synced-fp`（含行内容），并追加 `data-rows-hidden="1"`；
  - 标签定位用逐字符扫描（属性值里可能有 `>`，不能用 `[^>]*`）；
  - JSON 用 `UseNumber` 解析，保留数字字面量（避免 `1000000` 被写成 `1e+06`）；
  - 解析不了的块原样保留：宁可少剥，也不破坏正文。
- 接线：`pros/api/internal/service/share_html.go:48` 的 `shareHTMLFor`
  在「禁止复制 + 非 edit 角色」分支里，先剥可复用属性，再剥内嵌行数据。
- 测试：`pros/api/internal/service/knowledge_embed_strip_test.go`（6 例）
  覆盖剥行、保留字段与视图、保留标题、去掉指纹、多个块、坏载荷不动、
  以及 `shareHTMLFor` 三种角色/复制策略的分支差异。

前端

- `pros/web/src/views/ShareView.vue:298`：对 `[data-type='database-block'][data-rows-hidden='1']`
  加占位样式（1px 虚线边框、12px 圆角、`12px 16px` 内边距），
  `::after` 文案「内嵌表格数据未随分享提供（该分享已禁止复制）。」。
- `pros/web/src/utils/rteHtmlSanitize.test.ts`：新增 1 例，
  断言净化器保留 `data-rows-hidden` 标记（否则占位失效）。

## 验证

后端单测

```
cd pros/api && go test ./internal/service/ -run "EmbeddedRows|ShareHTMLFor" -count=1   # ok
```

活体（本地 API :3000）

- 建临时文档，正文含内嵌表格块，行内容 `机密行内容-EMB`。
- 分享 `role=view, allowCopy=false` → `GET /knowledge/shares/:token`：
  - 行文本出现 = false；`data-rows-hidden="1"` = true；`views` 保留 = true。
- 分享 `role=view, allowCopy=true` → 行文本出现 = true，无隐藏标记（策略不误伤）。
- 浏览器实测分享页（Playwright + 系统 Chrome headless）：
  - 占位元素 box = `{x:247, y:153, w:786, h:47}`；`border: 1px dashed`、`radius: 12px`、
    `padding: 12px 16px`；`::after` 文案 = 「内嵌表格数据未随分享提供（该分享已禁止复制）。」
  - 截图：`/tmp/knowledge-share-embed-strip.png`；页面 console 错误 0 条。
- 临时数据已清理：2 个分享已撤销、临时文档已删除（`kb_documents` 行已清除，`kb_shares` 残留 0）。

## 遗留（Stage 2 任务单）

- [ ] **行级权限模型**：在 `kb_` 域新增「行可见范围」实体（登记进 `internal/model/table_registry.go`），
      字段权限或行分组决定某用户能看到哪些行。
- [ ] **关联块改为渲染时实时取数**：正文不再落行数据，只落 `baseId` / `tableId`；
      渲染时走 base 查询 API，由服务端按行权限过滤（`internal/base/datascope.go` 已有 `applyRecordScope` 可复用）。
- [ ] **旧文档兼容读取**：已存量的「带行快照」文档仍要能打开，
      读取时按当前用户过滤后再渲染，不得直接把存量快照原样吐给低权限用户。
- [ ] **导出路径对齐**：内嵌表格随文档导出时也要按行权限过滤（当前导出白名单只管格式，不管行）。
- [ ] **导出路径补限流**：分享读接口已按 IP 限流（`main.go:670` 的
      `shareLimit = middleware.RateLimitByIP(shareLimiter)`，覆盖
      `/knowledge/shares/:token` 的读 / 评论 / 回写），但**文档导出**走的是
      带登录态的 `/documents/:id/export`，限流维度是「用户 × 接口类别」，
      分享出去的文档被批量导出时没有按分享 token 单独计量，需要补一条分享维度的配额。
