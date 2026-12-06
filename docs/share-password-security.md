# 分享口令加固：口令不进 URL + 最小长度

> 清单 v5「安全纵深」批次的又一条：分享口令此前以查询串传递
> （`GET /knowledge/shares/:token?password=…`），浏览器历史、Referer、
> 代理日志与截图都会留下明文；同时后端对口令长度没有任何约束，
> 「123」「111111」这类口令在按 IP 限流下仍可被爆破。

## 一、结论

- 口令改为走请求体：`POST /knowledge/shares/:token/unlock`（body `{password}`）。
- 创建分享时口令长度必须在 **6 ~ 64** 个字符之间，否则返回 `validation_error`。
- 前端创建弹窗同步做同样的校验，口令输入框上限 64，提示「访问口令（至少 6 位）」。
- `GET /knowledge/shares/:token?password=…` 保留兼容（旧链接、第三方嵌入），
  但分享页自身一律走 POST，URL 里不再出现口令。

## 二、改动清单

### 后端

- `pros/api/internal/service/knowledge_v4.go`
  - 新增常量 `minSharePasswordRunes = 6` / `maxSharePasswordRunes = 64`；
  - `CreateShareWith` 在计算摘要前做长度校验，越界返回 `ErrValidation`。
- `pros/api/internal/handler/knowledge_v4.go`
  - 新增 `ShareUnlock`：解析 body 的 `password`，调用
    `ResolveShareWithPassword(token, password, viewer)`。
- `pros/api/cmd/server/main.go`
  - 新增路由 `h.POST("/knowledge/shares/:token/unlock", shareLimit, shareNoStore, knH.ShareUnlock)`，
    与其它分享接口同样挂限流与 `no-store`。

### 前端

- `pros/web/src/api/knowledge.ts`
  - `fetchSharedDoc(token, password)`：有口令时改为 POST `/unlock` 并把口令放进 body，
    无口令仍走原 GET。
- `pros/web/src/utils/sharePassword.ts`（新）
  - `MIN_SHARE_PASSWORD_LENGTH` / `MAX_SHARE_PASSWORD_LENGTH` / `validateSharePassword`，
    与后端常量一一对应。
- `pros/web/src/components/knowledge/ShareDialog.vue`
  - `create()` 提交前用 `validateSharePassword` 拦截，过短/过长直接提示并中止；
  - 输入框 `maxlength=64`，placeholder 改为「访问口令（至少 6 位）」。

### 测试

- `pros/api/internal/service/knowledge_share_password_test.go`（新，2 例）
  - 1 位 / 5 位 / 65 位口令创建被拒（`ErrValidation`）；
  - 无口令 → 只返回 `requiresPassword` 且不泄露正文；错误口令 → `ErrValidation`；
    正确口令 → 返回正文且 `requiresPassword` 变 false。
- `pros/web/src/utils/sharePassword.test.ts`（新，4 例）：空口令放行 / 短口令拒 /
  边界放行 / 超长拒。

## 三、活体验证（本地 5173 + 3000）

- 创建 5 位口令分享 → `400 {"code":"validation_error"}`；创建 6 位口令分享 → `200`，
  响应 `hasPassword: true`。
- `GET /knowledge/shares/:token`（不带口令）→ `200`，`requiresPassword: true`，`html` 为空。
- `POST /knowledge/shares/:token/unlock` 错误口令 → `400`；正确口令 → `200` 且返回完整 `html`。
- `GET /knowledge/shares/:token?password=s3cret`（旧写法）→ 仍 `200`（兼容）。
- 浏览器分享页 `/share/:token`：输入口令点「解锁」→ 正文渲染，
  **解锁后 URL 仍为 `http://localhost:5173/share/<token>`，不含 `password` 参数**；
  `.share-view__doc` boundingBox `{x:290, y:32, width:860, height:27585.69}`；
  页面错误 0 条。截图 `/tmp/share-password-unlock.png`。
- 创建弹窗输入 5 位口令点「创建链接」→ 提示「访问口令至少 6 位字符」，未发出创建请求。
  截图 `/tmp/share-dialog-password-min.png`。

## 四、门禁

- `cd pros/api && go build ./... && go vet ./internal/... && go test ./internal/... -count=1` → 13 包全 ok。
- `cd pros/web && npx vitest run` → 415 文件 / 3014 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 五、跳过了什么 / 没检查什么 / 风险

- **跳过**：口令复杂度（大小写 / 符号）要求、口令过期时间、口令错误次数独立计数
  （目前只有按 IP 的全局限流 `shareLimit`）。
- **没检查**：多端（Safari / Firefox）与移动端分享页的解锁交互未做实机验证；
  `GET ?password=` 兼容路径仍在服务端留有明文口令的入口（分享页自身不再使用）。
- **风险**：历史分享口令若原本短于 6 位，仍能正常访问（校验只在新建时生效）；
  已创建的短口令分享需由创建者主动撤销重建。旧日志里可能已存在含明文口令的
  访问记录（见 `docs/kb-rte-security-p0-batch.md` 的历史泄漏处理项）。
