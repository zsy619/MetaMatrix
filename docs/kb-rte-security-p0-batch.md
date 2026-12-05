# 知识库 / 富文本 安全与健壮性 P0 批次落地记录

本批落地 4 条 P0，全部在 `pros/api`（后端），无前端改动、无数据库改动。

## 一、#85 访问日志脱敏（分享 token 明文进日志）

**问题**

`middleware.AccessLog` 只省略 query string，路径段原样记录。而两个公开凭证都在**路径段**里：

- `/knowledge/shares/:token` —— 分享 token 是 `uuid + 8 位`（`service/knowledge_v3.go:140`）
- `/public/base-forms/:token` —— 公开收集表单 token 是 32 位 hex（`base/formlink.go:50`）

拿到日志文件（或日志采集系统）就等于拿到可直接打开的分享链接。

**改动**

- 新增 `pros/api/internal/middleware/redact.go`：`RedactPath` / `looksLikeSecret` / `maskSecret`。
  - 登记前缀 `/knowledge/shares/`、`/public/base-forms/`，命中即打码；
  - 兜底：任何 ≥40 位、纯十六进制 + 横线的路径段都打码（覆盖以后新增的公开 token 路由）；
  - 保留前 6 位便于把日志与库里的记录对上，剩余熵仍在 130 bit 以上。
- `access.go:47` 与 `activity.go:56` 改为记录 `RedactPath(...)`。
- **不脱敏** `/projects/:pid/knowledge/nodes/:nodeId/shares/:shareId`：那里的 `shareId` 是分享记录 UUID，
  审计要能看出「撤销了哪条分享」。

**验证**：`internal/middleware/redact_test.go` 5 例（分享 token / 公开表单 token / 子路径 / 记录 ID 保留 / 长随机串兜底），`go test ./internal/middleware/` 通过。

**补：第二条泄漏通道（GORM SQL 日志）**

把访问日志脱敏后实测发现凭证仍会从另一条路出去：GORM 默认日志器在 `Warn` 级别下会打印
「错误与慢查询」的完整 SQL，而**按 token 查不到记录就是 error 级**：

```
SELECT * FROM "kb_shares" WHERE token = '798ee1d9-e7d4-48fb-875f-d0c0038015c03259e376' ...
```

- 新增 `pros/api/internal/db/logger.go`：`RedactSQL` + `NewLogger`，包一层 `logger.Interface`，只在 `Trace` 里改写要写出去的 SQL 文本；
  - 列名含 `token` / `secret` / `hash` / `password` / `code` 且值 ≥16 位的字面量 → `'***'`；
  - 兜底：≥40 位、纯十六进制 + 横线的字面量 → `'***'`（UUID 只有 36 位，不会被误伤，排查仍能按 ID 对上）；
  - `db.go:37` 改用 `NewLogger(logger.Warn)`。
- **活体验证**（重启本地 API 后打一次不存在的分享链接）：
  - 访问日志：`path=/knowledge/shares/aaaaaa*** status=404`
  - SQL 日志：`SELECT * FROM "kb_shares" WHERE token = '***'`
- **历史日志已泄漏**：`pros/api/logs/dev-api.log` 与 `pros/logs/dev-all.log` 里 12/04 有 25 行含明文 token
  `798ee1d9-e7d4-48fb-875f-d0c0038015c03259e376`（本地库该记录已不存在）。**需要人工处理**：
  生产日志若含同类记录，应撤销对应分享并清理 / 轮转日志。

## 二、#82 上传 magic bytes + 读取侧内联白名单

**问题（真实漏洞链）**

1. `media.Save` 只做扩展名黑名单（`blockedExtensions` 里**没有** html / svg / js），且 `MimeType` 直接取 multipart 头（攻击者可控）。
2. `handler.read`（`internal/handler/media.go:237`）用存储的 `MimeType` **内联**返回，只带 `nosniff`。

于是「上传一个 `Content-Type: text/html` 的假图片」→ 按 HTML 内联渲染 → 同源部署下就是存储型 XSS。
改扩展名的可执行文件同样能上传。

**改动**

- 新增 `pros/api/internal/media/sniff.go`
  - `SniffHead` 读 512 字节并返回**不丢字节**的 reader（写盘哈希不变）；
  - `hasExecutableSignature`：ELF / Mach-O 四种 magic + fat、`MZ` + `PE\0\0`（要求 e_lfanew 确认，避免误伤以 MZ 开头的文本）；
  - `hasScriptSignature`：`#!`、`<?php`、`<script`、`<html`、`<!doctype html`、`<svg`；
  - `VerifyContent`：可执行 / 脚本一律拒（`ErrContentBlocked`）；内容家族与「扩展名 + 显式 mediaType」冲突则拒（`ErrContentMismatch`）；
  - `CorrectMime`：声明 MIME 属于危险内联类型且与内容不符时，改存嗅探结果。
- 新增 `pros/api/internal/media/serve.go`
  - `InlineSafe`：只有图片（png/jpeg/gif/webp/bmp/avif/ico）、`audio/*`、`video/*`、`application/pdf` 允许内联；
  - `NeedsSandbox` + `SandboxCSP`：`image/svg+xml` 保持内联但加 `sandbox`（去掉 allow-scripts / allow-same-origin）；
  - 其余一律 `application/octet-stream` + `Content-Disposition: attachment`。
- `service.go` 的 `Save` 接入 `SniffHead` + `VerifyContent` + `CorrectMime`；`FinishChunk` 走 `Save`，分片上传同样被覆盖。
- `handler.read` 按白名单分流；`ReadResult` 增加 `Name` 供 `Content-Disposition` 使用。
- 错误映射：`ErrContentBlocked` / `ErrContentMismatch` → 400 中文提示。

**设计取舍**

- multipart 的 Content-Type **不参与**家族约束（可控且经常乱报），只做纠正；
- 家族判定只到 image/audio/video/pdf/archive/text 这一层，`.jpg` 存成真 PNG 不拦；
- 未登记扩展名（heic / flac / mkv / legacy doc）不做家族约束，避免误拒 `DetectContentType` 认不出来的格式；
- 纯文本扩展名（txt/md/csv/json…）里出现 `<script>` 字面量不拦（读取侧本来就不内联）；
- 读取侧白名单覆盖校验上线**之前**就已入库的历史数据。

**验证**

- 新增 `internal/media/sniff_test.go`（危险签名、类型冲突、合法上传不误伤、标记内脚本、嗅探不丢字节、内联白名单）。
- 既有 4 个 media 测试 + 1 个飞书导入测试的夹具由「纯文本假装成 png/mp3/pdf/xlsx」改为真文件头
  （`service_test.go` 的 `pngBody/mp3Body/pdfBody`、`knowledge_import_feishu_test.go` 的 `PK\x03\x04`）——
  旧夹具等于把被堵掉的漏洞写进了测试。

## 三、#81 SSRF 守卫

**现状核实**：后端目前**没有**用户可控 URL 的抓取点——`feishu` / `ai` / `s3` 的 baseURL 都来自配置或环境变量
（`cmd/server/main.go:62` 的 `ConfigureFeishu` 只读 `FEISHU_WEBHOOK_URL` / `FEISHU_BASE_URL`）。
所以本条交付的是**守卫 + 测试**，作为清单 #78「导入图片外链转存」等抓取类功能的前置能力。

**改动**：新增 `pros/api/internal/netguard/ssrf.go`

- `IsBlockedIP`：RFC1918、回环、链路本地与云元数据（169.254/16、fd00:ec2::254）、CGNAT、多播、保留段、`0.0.0.0` / `::`；
  IPv4-mapped IPv6 先 `To4()` 再判，否则 `::ffff:10.0.0.1` 能绕过。
- `ValidateURL`：只允许 http / https，主机必填，IP 字面量直接判网段。
- `SafeTransport`：**自己解析再逐个拨号**，解析结果与拨号目标一致 → DNS 重绑定骗不过去；
  `Proxy: nil` 忽略 `HTTP_PROXY` / `HTTPS_PROXY`，避免代理把请求转发到内网；TLS SNI 仍由 `http.Transport` 按请求 URL 处理。
- `SafeHTTPClient`：带超时 + `CheckRedirect`（每一跳重新校验，超过 5 跳拒）。

**验证**：`internal/netguard/ssrf_test.go` 6 例，含 httptest 回环被拦、`localhost` 域名被拦、重定向到元数据地址被拒、代理环境变量被忽略。

## 四、#5 载荷嵌套深度上限

**问题**：`validatePayload` 只看字节数（`maxCanvasBytes` = 2MB）。2MB 足够塞下上万层 `[[[[…]]]]`，
`json.Unmarshal` 会整棵展开成 map/slice 树，后续遍历 `current_data` 的递归代码（导出 Markdown、抽块、算引用、备份）全部被放大。

**改动**：`service/documents.go` 新增 `maxPayloadDepth = 64`、`ErrPayloadTooDeep` 与 `checkJSONDepth`
（字节扫描，不分配树；正确跳过字符串内的括号与转义引号）；`handler/documents.go` 映射为 400 `payload_too_deep`。

**验证**：`documents_validate_test.go` 新增 `TestValidatePayloadDepth`（超深 / 临界 / 字符串内括号 / 转义引号 / 数组对象交替）。

## 五、#61 死链检查（内部失效引用）

**问题**：`core_page_references` 在每次保存时按正文里的 mention / canvasEmbed 重建，
但目标文档被删（进回收站或彻底删除）之后，引用行与正文里的 `data-id` 都还在，读者点进去就是 404，
而概览的「健康度检查」此前只看标题 / 正文 / 时效 / 摘要，看不见这类断链。

**改动**

- 新增 `pros/api/internal/service/knowledge_deadlinks.go`
  - `DanglingReferences(projectID, spaceID)`：源文档在作用域内（当前知识库 / 整个项目），
    目标文档用 `Unscoped` 查（要能区分「在回收站」与「彻底没了」），返回 `target_trashed` / `target_missing`；
  - 源文档自己已删的引用行不上报（对用户不可见，属于数据清理而非死链）；
  - `danglingHealthItems` 接入 `SpaceSummary.Health`，kind = `dangling_ref`，条数上限 20，超出只给一条汇总提示。
- 前端 `pros/web/src/components/knowledge/SpaceHome.vue`：`healthLabels` / `healthTones` 增加 `dangling_ref`（失效引用，danger）。

**验证**

- `internal/service/knowledge_deadlinks_test.go` 4 例：回收站 + 彻底删除两种原因、源文档已删不上报、条数上限与文案。
- 活体（本地 API 重建后）：临时文档 A 引用 B → 概览 `dangling_ref = 0`；把 B 置为回收站 → `dangling_ref = 1`，
  文案「@ 提到的「ZZ死链目标文档」已进回收站，链接打不开」。临时节点 / 文档 / 引用行已全部删除（残留 0）。

**未覆盖**：外部 http(s) 链接的可达性检查（需要出站抓取，必须走 `netguard.SafeHTTPClient`）留到下一批。

## 六、已核实「已经存在」，不重复实现

- **#88 登录暴力破解**：`handler/auth.go:203` 已有 `IP + 邮箱` 限流、验证码前置、失败计数与 `login_throttled` 审计。

## 六之二、#84 越权测试用例库（抓到 3 个真实越权漏洞）

- 新增 `pros/api/internal/service/authz_matrix_test.go`：1 项目 + 1 知识库 + 1 文档节点 + owner / editor / viewer / stranger 四身份。
- 覆盖约 55 个读写入口，断言三件事：
  1. 外人（无成员关系）访问任何入口都必须失败；
  2. 失败必须是「不存在类」错误（`ErrProjectMissing` / `ErrDocumentNotFound` / `ErrNodeNotFound`），
     不能是 `ErrSpaceForbidden` —— 否则就成了存在性探测器；
  3. 失败之后数据没有被改动。
- 另有 viewer 只读 / editor 不能管成员 / owner 正向对照 / 跨项目探测四组用例。

**测试抓出的三个真实漏洞（已修）**

- `service/knowledge_v2.go` 的 `BatchNodes`：`op=="type"` 分支是**裸 SQL UPDATE，没有任何鉴权**，
  任何登录用户都能改任意项目节点的 `node_type`。现在该分支先过 `assertSpaceAccess(Editor)`，
  再走 `getWritableNode` 更新。
- `service/knowledge_v2.go` 的 `CreateTemplate`：`scope=="project"` 时没有空间鉴权，
  局外人 / 浏览者可以往任意项目塞模板。现在项目级模板要求 Editor 角色，个人模板不受影响。
- `service/knowledge.go` 的 `getOwnedNode` / `getWritableNode`：**先查节点、再鉴权**，
  外项目成员可以用错误类型差异（`ErrProjectMissing` vs `ErrNodeNotFound`）逐个探测别人的节点 id。
  现在改成**先 `ResolveSpaceAccess` 再查节点**。

## 六之三、#3 序列化往返幂等（抓到「用户编辑被静默丢弃」）

- 根因：`internal/content/diff.go` 的 `CanonicalHashBytes` 用 `json.Unmarshal` → `interface{}`，
  所有数字变成 float64，`9007199254740993` 被四舍五入成 `9007199254740992`，
  规范化后与服务端旧值**完全相同** → 服务端判定 `contentChanged=false` → 不重写 `current_data` →
  用户的真实编辑被静默丢弃，但客户端收到 200 与新的 saveVersion。
- 修复：`CanonicalHashBytes` 改用 `json.Decoder.UseNumber()` 保留数字字面量；
  `JSONPatchRFC6902` 改用 `jsondiff.UnmarshalFunc(unmarshalPreservingNumbers)`，diff 视图也能看出大整数变化。
- 新增测试：`internal/content/canonical_test.go`（4 例）、`internal/service/documents_roundtrip_test.go`（3 例）。
  已做反向验证：还原旧实现后 `TestDocumentBigIntegerChangeIsNotSwallowed` 失败。

## 六之四、#95 客户端时钟（共享数据不再被本机时钟污染）

- 后端：新增 `internal/middleware/servertime.go`，每个响应带 `X-Server-Time`（Unix 毫秒），
  并加入 CORS `ExposeHeaders`。
- 前端：新增 `src/utils/serverClock.ts`（`applyServerTime` / `syncServerClock` / `serverNow`），
  `src/api/http.ts` 收到响应后自动校准。
- `src/utils/rteRevisions.ts`：版本记录不再按 `at` 排序（改为保持写入顺序），兜底时间戳改用 `serverNow()`。
- `src/components/rte/composables/useDocChrome.ts`：写入版本记录的时间戳改用 `serverNow()`。
- 额外缺陷：`src/stores/auth.ts` 原本用本机 `Date.now()` 判令牌过期 →
  **本机时钟偏快的用户会被莫名踢回登录页**（服务端其实还认这个令牌）。
  现在：未校准服务端时钟时不做本地过期判定（交给服务端 401 裁决），校准后用 `serverNow()`。
- 浏览器实测（时钟拨快 2 小时）：修复前被重定向到登录页；修复后正常进入文档页，
  版本面板显示的是服务端口径的时间（`2026-12-06 05:24` 而不是偏移后的 07:24）。

## 六之五、正文版本记录不再污染别的文档（本轮新发现并修复）

- 现象：知识库文档页（`DocView.vue`）**不使用** document store，却和画布共用同一套版本记录读写。
  旧实现直接把版本写进 `documentStore` 的 `current_data` —— 也就是「最后打开的那篇画布文档」的内存状态：
  既**永远不落库**（DocView 的保存通道不承载载荷级字段），又会**跨文档污染**（画布下次被保存时，
  就把知识库文档的版本写进了画布）。
- 修复：
  - 新增 `src/utils/rteRevisionHost.ts`：`resolveRevisionHostMode()` 判定版本写「文档」还是「本次会话」；
    判定规则 = 宿主显式声明 `session`，或「store 托管的文档 id ≠ 编辑器所属文档 id」。
  - `RichTextEditor.vue` 新增 `documentId` / `revisionHostScope` 两个 prop，按判定结果分流读写。
  - `DocView.vue` 传 `revision-host-scope="session"`：版本留在本次会话的内存里，不写别的文档。
  - 面板文案跟真实行为对齐（`revisionHostNote()`）：会话态明说「刷新即失效，也不会写进别的文档」。
- 浏览器实测：先打开画布《故障复盘》（store 托管该画布），再在同一页面打开知识库文档并编辑，
  store 的 `editorRevisionsByPanelId` 键集合始终只有画布自己的 `block:*`，
  **没有出现 `doc:<文档 id>`**；版本面板正常显示 1 条记录。

## 六之六、#91 超大文档：前端先拦，不再反复发必然 413 的请求

- 后端本来就有 `maxCanvasBytes = 2MB` 与 413 映射，但前端毫无感知：
  用户只看到「保存失败」，不知道是文档太大，也不知道刚才的内容有没有存上。
- 新增 `src/utils/docPayloadLimits.ts`：按 UTF-8 字节数估算载荷大小（与后端上限对齐）。
- 知识库文档页（`DocView.vue`）：超限直接拦下，提示「内容超过 2MB 上限，已停止自动保存」，并播报给读屏。
- 画布侧（`stores/document.ts`）：超限则不发请求、保持 dirty，并置 `payloadTooLarge` 标志；
  `RichTextEditor.vue` 的同步状态条显示「内容过大，未保存」。

## 六之七、#78 导入 HTML 的外链图片转存

- 新增 `pros/api/internal/service/knowledge_import_images.go`：
  导入 HTML 时把 `<img src="https://...">` 抓到个人附件库，再把 src 改写成 `/media/{id}`
  （前端 `mediaHydrate` 会把 `/media/{id}` 解析成带令牌的 blob，渲染路径与编辑器上传的图片一致）。
- 抓取走 `netguard.SafeHTTPClient`：内网 / 链路本地 / 云元数据地址在**发起请求前**就被拦掉，
  DNS 重绑定由「自解析再拨号」的 Transport 挡住。
- 边界：单张失败（地址非法、抓不到、不是图片、超过 8MB、附件库未就绪）都不影响导入，保留原外链；
  一次导入最多转存 30 张，总预算 60 秒，避免一串慢图把导入拖死。
- 新增测试 `knowledge_import_images_test.go`（5 例）：外链被替换、本地 / data URI 不抓取、
  内网地址一次都不抓、失败保留外链、文件名补扩展名。

## 六之八、#1 未知节点降级（未来组件不再被静默压平）

- 现象（先实测）：文档里出现当前版本不认识的组件（`data-type="zzFutureWidget"`）时，
  ProseMirror **静默压平成普通段落** —— 结构、`data-type`、`data-block-id` 全部丢失，
  保存后**不可恢复**。这是「别人发来的文档在我这里打不开」类问题的根因之一。
- 新增 `pros/web/src/utils/rteUnknownBlocks.ts`：
  - `RTE_UNKNOWN_BLOCK_TYPE = 'rteUnknownBlock'`（登记为**已知**节点类型，避免再次被压平）；
  - `collectUnknownTypes` / `knownDataTypesFromSchema` / `rewriteUnknownBlocks` /
    `rewriteUnknownBlocksForSchema` / `unknownBlockRaw` / `escapeAttrValue`；
  - 改写结果保留 `data-origin-type`（原组件名）与 `data-rte-raw`（原 HTML，属性转义后存放）。
- 新增 `pros/web/src/extensions/rteUnknownBlock.ts` + `pros/web/src/components/rte/RteUnknownBlockView.vue`：
  渲染成占位卡片（显示原组件名 + 提示 + 「查看原始内容」折叠区），**原文不注入 DOM**。
- 接线（`useRteExtensions.ts`）：扩展数组抽成 `editorExtensions`，用 `getSchema(editorExtensions)`
  在**创建编辑器时**预建 schema，初始内容改写放在创建阶段（不放 `onCreate`，避免与加载竞态）；
  `RichTextEditor.vue` 对外部 `setContent` 的路径同样按 `ed.schema` 改写。
- **关键坑（已修）**：DOM 里的 `data-type` 可能是 kebab-case（`echarts-block`），而节点名是 `echartsBlock`。
  只比节点名会把图表块误判成未知块。现在 `knownDataTypesFromSchema` 同时收集
  「节点名 + parseDOM 里出现的 data-type」，比较时再做「去连字符、忽略大小写」归一化。
- 测试：`pros/web/src/utils/rteUnknownBlocks.test.ts` 9 例（happy-dom）。
- 浏览器实测：
  - 未知块渲染为占位卡片（显示 `zzFutureWidget`，原文保留在折叠区）；
  - 打字触发自动保存后，服务端 HTML 变成
    `<div data-origin-type="zzFutureWidget" data-rte-raw="..." data-type="rteUnknownBlock" ...>`，
    **原文与新输入都在**，往返不丢；
  - 普通文档（《剑拆解情况：多维清单笔记》106KB）加载无回归、无 pageerror。

## 六之九、#38 关联表结构变更对内嵌多维表格块的影响

- 背景：正文内嵌的数据库块保存的是一份**快照**。树上的表改了字段之后：
  - 字段被删 → 内嵌块的行里仍留着指向不存在字段的**孤儿单元格**；
  - 字段改类型 → 旧值与新类型不兼容（number 字段里存着 `"abc"`），渲染出 NaN / 空串。
- 新增 `pros/web/src/extensions/databaseBlockSchema.ts`：
  - `detectSheetSchemaChange(prev, next)` → 新增 / 删除 / 改名 / 改类型四类变更；
  - `coerceSheetCellValue(field, value)` → 按字段当前类型归一（null 保留，空值语义不变）；
  - `reconcileSheetCells(sheet)` → 丢弃孤儿单元格、按新类型改写存量值，返回丢弃 / 改写数量；
  - `describeSheetSchemaChange(change)` → 人读文案。
- 接线（`databaseBlockSync.ts`）：拉取 / 合并 / 写回三条路径都先做 `reconcileSheetCells`，
  对照时把结构变更写进同步状态（`DatabaseBlockSyncStatus.schema`，**粘住**，
  不会被后续「已一致」的轮询抹掉）；写回时另外报告「这次写回让树上的表少了哪些字段」。
- 视图（`databaseBlockView.ts`）：同步区新增紫色徽标「表结构已变更：删除字段 1 个」，
  `title` 里带本次修复的单元格数量（丢弃 / 改写各多少）。
- 测试：`databaseBlockSchema.test.ts`（11 例）+ `databaseBlockSchema.sync.test.ts`（2 例，
  端到端跑拉取 → 断言块内字段集合、孤儿单元格、状态里的结构变更、DOM 徽标）。
- 浏览器实测（真实知识库文档 + 关联表「客户管理」）：
  - 内嵌块初始带一个树上报废的字段「旧字段」（含单元格值「旧值」）；
  - 同步后徽标显示「表结构已变更：删除字段 1 个」，
    badge box `{x:683.9, y:523, w:141.1, h:58}`，旧字段与旧值不再出现在块里；
  - 控制台 0 报错；截图 `/tmp/rte-database-schema-badge.png`。

## 六之十、分享访问顺序修复：白名单先于一次性分享「消费」

- 问题：`ResolveShareWithPassword` 先调 `ResolveShare`（内部会消费一次性分享），
  再校验白名单。**未授权访问者**拿到一次性分享链接就能把这次访问「用掉」，
  白名单里的正主再来打开只会得到「已访问」——一个可被利用的拒绝服务。
- 修复：
  - `internal/service/knowledge_v3.go`：新增 `ResolveShareForViewer(token, viewer)`，
    顺序固定为「取分享 → 校验白名单 → 取正文 → 消费一次性」；`ResolveShare` 退化为它的无登录态版本。
  - `internal/service/knowledge_v4.go`：`ResolveShareWithPassword` 不再走「先解析再鉴权」，
    改为先 `findShareByToken` + `shareAllowed`，口令通过后才消费一次性分享。
- 回归：`internal/service/knowledge_share_access_test.go`（2 例）
  ——白名单外访问返回 `ErrShareForbidden` 且**没有**消费掉一次性分享，
  白名单内用户仍能打开且消费由他完成；公开分享行为不变。

## 六之十一、分享与公开表单响应禁止缓存（no-store）

- 问题：分享接口的正文是**凭 URL 里的 token** 授权返回的。响应一旦被浏览器缓存
  或被中间代理缓存，链接失效 / 撤销分享之后，缓存副本仍然能读到正文——撤销撤不干净。
- 修复：新增 `middleware.NoStore()`（`Cache-Control: no-store, no-cache, must-revalidate, private`
  + `Pragma: no-cache`），接到分享的 4 条路由与公开表单的 2 条路由上。
- 回归：`internal/middleware/security_test.go` 新增 1 例，断言两个响应头。

## 七、活体验证（本地 API 重启后实测）

| 场景 | 结果 |
| --- | --- |
| 上传「文本内容 + .png + image/png」 | 400 `文件内容与声明的类型不一致` |
| 上传真 PNG | 201，存储 `mimeType=image/png` |
| 上传 HTML 伪装成 PNG | 400 `文件内容是可执行程序或脚本` |
| 上传真 PNG 但声明 `text/html` | 通过，存储 MIME 被纠正为 `image/png` |
| 读取 `.txt` 素材 | `Content-Type: application/octet-stream` + `Content-Disposition: attachment; filename="note.txt"` |
| 读取 `.png` 素材 | `Content-Type: image/png`，无 disposition（内联） |
| 访问不存在的分享链接 | 访问日志 `path=/knowledge/shares/aaaaaa***`，SQL 日志 `token = '***'` |
| 概览死链检查 | 目标存活 → `dangling_ref = 0`；目标进回收站 → 1 条「@ 提到的「…」已进回收站，链接打不开」 |
| 越权矩阵 | 外人访问约 55 个入口全部被拒且错误为「不存在类」；viewer 21 个写入口全部 `ErrSpaceForbidden`；owner 正向通过 |
| 大整数编辑 | `9007199254740993` 的修改能被服务端识别并落库（修复前会被静默吞掉） |
| 时钟拨快 2 小时 | 不再被踢回登录页；版本面板时间为服务端口径 |
| 知识库文档版本记录 | store 里画布的 `editorRevisionsByPanelId` 无 `doc:*` 新键；版本面板文案为会话态说明 |
| 未知节点 | 渲染为占位卡片（`rte-unknown-block`），原文在 `data-rte-raw` 中往返不丢；普通文档无回归 |
| 表结构变更 | 关联表删除字段后，内嵌块丢弃孤儿单元格并显示「表结构已变更：删除字段 1 个」徽标 |
| 分享响应头 | `Cache-Control: no-store, no-cache, must-revalidate, private` + `Pragma: no-cache` |
| 分享白名单顺序 | 白名单外访问返回 `ErrShareForbidden` 且**没有**消费掉一次性分享；白名单内用户仍能打开 |

## 八、门禁

- `cd pros/api && go build ./... && go test ./internal/...` → 13 个包全 ok（含 `internal/model`、`internal/db` 表命名守卫）。
- `cd pros/web && npx vitest run` → 413 文件 / 3005 passed / 1 skipped / 0 failed（与基线一致）。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 九、遗留与风险

- **#81 已接线**：#78（导入外链图片转存）已经用上 `netguard.SafeHTTPClient`；
  链接卡片抓 og:image、远程缩略图仍未接线，落地时同样必须走它。
- **#82 的历史数据**：读取侧白名单已覆盖存量记录；但存量里若有「真 PNG 却存成 text/html」的记录，
  现在会以下载方式返回（不再内联），依赖内联渲染这些素材的页面会变成下载——这是预期内的收敛。
- **上传策略收紧可能误伤**：把扩展名与内容不一致的文件（改名的图片、被编辑器改坏的 docx）直接拒掉。
  若线上出现误报，优先在 `extFamilies` 补登记，而不是放宽 `hasScriptSignature`。
- **历史日志里的明文 token 需要人工清理**（见第一节补记），代码侧只能保证此后不再写入。
- **知识库文档页的版本记录不落库**：本轮只做到「不污染别的文档 + 文案诚实」。
  真正持久化需要让 DocView 的保存通道承载载荷级字段（当前只有块级补丁与整篇保存两条路，
  整篇保存会放大成本），属于后续任务。
- **时钟校准的空窗期**：未拿到 `X-Server-Time` 前不做本地过期判定（宁可放行、让服务端 401 裁决），
  代价是这段时间里「真过期」的令牌也会先进页面再被弹回。
- **#34 已做 Stage 1**：分享链路在「禁止复制」时剥离内嵌表格行数据，
  详见 `docs/knowledge-embedded-row-permission.md`；Stage 2（行级权限模型 + 渲染时实时取数）未做。
- **#21（画布服务层）未做**：130+ 前端画布组件仍无服务端模型，需单独立项。
