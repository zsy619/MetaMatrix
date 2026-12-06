# 分享链接的四种状态：撤销 / 过期 / 已用 / 不存在（清单 v3 #61）

> 之前访客打开分享链接打不开时，页面只会显示「分享链接无效或已过期」——
> 撤销、过期、一次性链接已使用、链接根本不存在，四种情况长得一模一样。
> 访客只能猜，客服也只能猜。

## 一、结论

- 撤销分享改为**软撤销**（保留行、写 `revoked_at`），分享页因此能区分四种状态。
- 服务端给四种状态不同的原因码：
  `share_revoked` / `share_expired` / `share_consumed` / 404（不存在），
  失效类统一返回 **410 Gone**。
- 前端按原因码给出中文说明与对应标题：
  「分享已撤销」「分享已过期」「分享已使用」「无法访问」「链接不可用」。
- 已撤销的分享不再出现在创建者的分享列表里（列表接口过滤 `revoked_at IS NULL`）。

## 二、改动清单

### 后端

- `pros/api/internal/model/knowledge_v3.go`：`KnowledgeShare` 新增 `RevokedAt *time.Time`。
- `pros/api/internal/db/db.go`：`ensureShareSchema` 补
  `ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS revoked_at timestamptz`
  与索引 `idx_kb_shares_revoked_at`（既有表加列，走 §9 的 `ensure*Schema` 流程，
  SQLite 影子模型同步：`knowledge_v3_test.go`、`knowledge_more_test.go`）。
- `pros/api/internal/service/knowledge_v5b.go`：新增
  `ErrShareRevoked` / `ErrShareExpired` / `ErrShareConsumed`。
- `pros/api/internal/service/knowledge_v3.go`
  - `RevokeShare` 改为软撤销（`UPDATE ... SET revoked_at`），并对重复撤销返回未找到；
  - `findShareByToken` 依次判定撤销 / 过期 / 已使用；
  - `ListShares` 过滤已撤销行。
- `pros/api/internal/service/knowledge_v7.go`：`ListNodeShares` 过滤已撤销行。
- `pros/api/internal/handler/knowledge.go`：`handleKnowledgeErr` 把三种失效映射为
  `410 Gone` + 原因码。

### 前端

- `pros/web/src/api/knowledge.ts`
  - `SHARE_ERROR_TEXT`：原因码 → 中文说明；
  - `shareErrorText(code, status)`：纯函数，便于单测；
  - `fetchSharedDoc` 在失败时解析响应体，把原因码带进 `Error.message`。
- `pros/web/src/views/ShareView.vue`：失效页拆成「标题 + 说明」两行，
  标题按原因区分（分享已撤销 / 已过期 / 已使用 / 无法访问 / 链接不可用）。

### 测试

- `pros/api/internal/service/knowledge_share_lifecycle_test.go`（新，3 例）
  - 撤销后 `ErrShareRevoked`、列表不再出现、重复撤销返回未找到；
  - 过期 → `ErrShareExpired`；一次性分享用掉 → `ErrShareConsumed`；
  - 不存在的 token 仍然是「未找到」（不与失效混淆）。
- `pros/web/src/api/knowledge.share.test.ts`（新，2 例）：原因码与状态码兜底文案。

## 三、活体验证

- 建分享 → 撤销（`DELETE` 返回 200）→ 访问该链接：
  `410 {"code":"share_revoked"}`。
- 建一个过期时间的分享 → 访问：`410 {"code":"share_expired"}`。
- 分享列表接口：撤销后该条不再返回（实测剩余 0 条）。
- 浏览器分享页：
  - 撤销后 → 标题「分享已撤销」，说明「该分享已被创建者撤销。」，
    状态块 boundingBox `{x:16, y:32, width:1248, height:134}`，
    截图 `/tmp/share-revoked-page.png`，页面错误 0 条；
  - 过期后 → 标题「分享已过期」，说明「该分享已过有效期。」，
    boundingBox `{x:16, y:32, width:1248, height:134}`，
    截图 `/tmp/share-expired-page.png`，页面错误 0 条。
- 验证用的两个分享已撤销，文档分享列表残留 0。

## 四、门禁

- `cd pros/api && go build ./... && go vet ./internal/... && go test ./internal/... -count=1` → 13 包全 ok。
- `cd pros/web && npx vitest run` → 417 文件 / 3019 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 五、跳过了什么 / 没检查什么 / 风险

- **跳过**：没有做「撤销原因」（如「内容已删除」「权限收紧」）的细分；
  撤销行只记时间，不记操作者与原因；一次性分享用掉后也不再区分是谁用的。
- **没检查**：未在生产验证（生产不可达，见下）；未做 Safari / Firefox 与移动端实机验证。
- **风险**：
  - 软撤销意味着 `kb_shares` 会**累积已撤销的行**（不再物理删除）。当前表体量很小，
    但长期需要一条定期清理策略（尚未实现）；
  - 存量已物理删除的分享仍然表现为「不存在」，无法回溯「曾经存在过但被撤销了」；
  - 撤销时间属于业务信息，`kb_shares` 现在会同时存放有效与撤销的分享，
    任何直接查该表的脚本都需要补 `revoked_at IS NULL` 条件。
