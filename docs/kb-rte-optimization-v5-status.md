# 清单 v5 · P0 落地状态（本轮汇总）

> 批次文档：[kb-rte-security-p0-batch.md](./kb-rte-security-p0-batch.md)（安全与健壮性）
> [knowledge-embedded-row-permission.md](./knowledge-embedded-row-permission.md)（内嵌表格行数据边界）
> 部署通道：[deploy-ci.md](./deploy-ci.md)（GitHub Actions 手动发布）

## 一、P0 逐条状态

| 编号 | 事项 | 状态 | 落点 |
| --- | --- | --- | --- |
| #1 | 未知节点降级 | ✅ | `pros/web/src/extensions/rteUnknownBlock.ts`、`src/utils/rteUnknownBlocks.ts` |
| #3 | 序列化往返幂等 | ✅ | `pros/api/internal/content/diff.go`（UseNumber，修掉大整数编辑被静默丢弃） |
| #5 | 载荷嵌套深度上限 | ✅ | `internal/service/documents.go`（64 层）、`internal/handler/documents.go` |
| #21 | 画布服务层 | ⬜ | 需单独立项（130+ 前端画布组件无服务端模型） |
| #34 | 嵌入块行权限 | 🟡 Stage 1 | 分享链路剥离内嵌表格行数据（本文档 + 独立文档）；Stage 2 行级权限模型未做 |
| #38 | 表格 schema 变更对嵌入块影响 | ✅ | `pros/web/src/extensions/databaseBlockSchema.ts` + `databaseBlockSyncStatus.ts` |
| #61 | 死链检查 | ✅ | `internal/service/knowledge_deadlinks.go`、概览健康度 `dangling_ref` |
| #78 | 导入图片外链转存 | ✅ | `internal/service/knowledge_import_images.go`（走 `netguard.SafeHTTPClient`） |
| #81 | SSRF 守卫 | ✅ | `internal/netguard/ssrf.go`（库）；#78 导入转存与链接卡片预览（`internal/service/knowledge_link_preview.go`）均已接线，前端不再直连第三方 |
| #82 | 上传 magic bytes | ✅ | `internal/media/sniff.go`、`internal/media/serve.go` |
| #84 | 越权测试用例库 | ✅ | `internal/service/authz_matrix_test.go`（抓到并修了 3 个真实越权） |
| #85 | 日志脱敏 | ✅ | `internal/middleware/redact.go`、`internal/db/logger.go` |
| #88 | 登录暴力破解防护 | ✅ 已有 | `internal/handler/auth.go`（IP + 邮箱限流 + 验证码 + 失败计数） |
| #91 | 超大文档 | ✅ | `pros/web/src/utils/docPayloadLimits.ts`（前端先拦） |
| #95 | 客户端时钟 | ✅ | `internal/middleware/servertime.go`、`pros/web/src/utils/serverClock.ts` |

## 二、本轮追加（不在原 P0 表内，但同属分享/安全纵深）

- 分享白名单**先于**一次性分享「消费」校验：修复「未授权者把一次性分享用掉」的拒绝服务。
  落点：`internal/service/knowledge_v3.go`（`ResolveShareForViewer`）、`knowledge_v4.go`（`ResolveShareWithPassword`）；
  回归：`internal/service/knowledge_share_access_test.go`。
- 分享与公开表单响应**禁止缓存**（`middleware.NoStore()`）：正文凭 URL 里的 token 授权，
  缓存副本会让「撤销分享」失效。落点：`internal/middleware/security.go`、`cmd/server/main.go`。
- 内嵌表格行数据在「禁止复制」时被剥离（#34 Stage 1）：
  `internal/service/knowledge_embed_strip.go`、`share_html.go`、`views/ShareView.vue`。
- 本地开发日志里的历史明文分享 token 已清洗（`pros/logs/dev-all.log` 25 处打码）。
- 分享口令不再进 URL（`POST /knowledge/shares/:token/unlock`），创建时强制 6~64 位长度：
  `internal/service/knowledge_v4.go`、`internal/handler/knowledge_v4.go`、
  `pros/web/src/utils/sharePassword.ts`、`components/knowledge/ShareDialog.vue`。
  详见 `docs/share-password-security.md`。
- 链接卡片预览改由服务端抓取（#81 收口）：`POST /knowledge/link-preview` 走 netguard，
  封面图转存附件库，前端不再用浏览器去访问用户填的地址。
  详见 `docs/kb-rte-link-preview-server-fetch.md`。

## 三、门禁

- `cd pros/api && go build ./... && go vet ./internal/... && go test ./internal/... -count=1` → 13 个包全 ok。
- `cd pros/web && npx vitest run` → 416 文件 / 3017 passed / 1 skipped / 0 failed。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 四、部署状态（本轮未完成）

- 生产机 `101.132.237.173` 的 22 端口在密钥交换前主动断开、443 在 TLS ClientHello 后被重置，
  本机（出口 203.10.98.186）直连、Clash 隧道、多节点出口均失败 → **网络层不可达，不是代码问题**。
- 代码已推送 origin/main（`607892ba`），产物可用 `bash scripts/deploy-prod.sh --skip-build` 一键发布。
- 备用通道：GitHub Actions `deploy-prod`（workflow_dispatch），需要仓库 Secrets：
  `PROD_SSH_PASSWORD` / `PROD_SSH_KNOWN_HOSTS`（或 `PROD_SSH_PRIVATE_KEY`）。

## 五、下一批建议顺序

1. **#34 Stage 2**：行级权限模型（`kb_` 域新表，走 AGENTS §9 登记流程）+
   关联块改为渲染时实时取数 + 存量带快照文档的兼容读取。
2. **#21 画布服务层**：把 130+ 前端画布组件的模板 / 数据 / 版本收敛到服务端模型，单独立项。
3. **分享导出补配额**（见下一条）与远程缩略图（图片附件）抓取接入 `netguard.SafeHTTPClient`。
4. **分享导出补配额**：导出走带登录态的 `/documents/:id/export`，缺分享维度的计量。
5. **清单 v5 的 P1**：按「安全纵深 → 内容质量 → 性能工程化」顺序推进。
