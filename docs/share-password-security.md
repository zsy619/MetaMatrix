# 分享口令加固：不进 URL + 最小长度 + 强度提示 + 原地轮换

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
- 口令可**原地轮换**：`PATCH /documents/:id/shares/:shareId/password`（节点分享同形），
  token 不变、旧口令立刻失效、空串 = 清除口令；已撤销的分享不可再改。
- 创建弹窗带**强度条**（很弱 / 弱 / 中 / 强）与可执行建议；分享行有「改口令 / 设口令」。

## 二、改动清单

### 2.1 口令轮换与强度提示（清单 v3 #62）

口令此前只能创建时给一次：只存摘要、创建后不可再看，怀疑外泄只能「撤销 + 重建」，
而重建会换 token，已经发出去的链接全部作废。本节补上原地轮换与强度提示。

**后端**

- `pros/api/internal/service/knowledge_share_password.go`（新）
  - `UpdateSharePassword(ownerID, shareID, password)`：
    - 只有创建者能改，非创建者按 `ErrDocumentNotFound` 处理（不泄露分享是否存在）；
    - 已撤销（`revoked_at` 非空）的分享是终态，同样按「不存在」处理；
    - 长度沿用 6~64，避免「改口令」成为绕过下限的后门；空串 = 清除口令；
    - **不换 token**：链接继续可用，旧口令立刻失效；
    - 写 `kb_events`：`share.password.set` / `share.password.cleared`，payload 只记脱敏 token。
  - `SharePasswordStrength(password) int`：0~3 档（长度 + 字符种类），纯提示用。
- `pros/api/internal/handler/knowledge_v4.go`：新增 `UpdateSharePassword`（解析 `shareId` + body `password`）。
- `pros/api/cmd/server/main.go`：新增两条路由
  - `PATCH /documents/:id/shares/:shareId/password`
  - `PATCH /projects/:projectId/knowledge/nodes/:nodeId/shares/:shareId/password`

**前端**

- `pros/web/src/utils/sharePassword.ts`：新增 `scoreSharePassword` / `sharePasswordHint` /
  `SHARE_PASSWORD_STRENGTH_LABELS`，与后端 `SharePasswordStrength` 同一套规则。
- `pros/web/src/api/knowledge.ts`：新增 `updateSharePassword` / `updateNodeSharePassword`。
- `pros/web/src/components/knowledge/ShareDialog.vue`
  - 创建口令框下方加三段强度条（`--tg-red` / `--tg-yellow` / `--tg-green`）+ 档位文案 + 建议；
  - 分享行操作区加「改口令 / 设口令」：`ElMessageBox.prompt`（`inputType=password`，
    `inputValidator` 复用 `validateSharePassword`），清除口令前再 `confirm` 一次；
    成功后 `load()` 刷新，行内「有口令」标签即时变化。

**测试**

- `pros/api/internal/service/knowledge_share_password_test.go`（+3 例）
  - 轮换：token 不变、旧口令 `ErrValidation`、新口令可解锁、过短被拒、非创建者被拒、清空后直接返回正文；
  - 已撤销的分享改口令被拒；
  - `SharePasswordStrength` 档位。
- `pros/web/src/utils/sharePassword.test.ts`（+7 例）：强度档位与提示文案。

### 2.2 口令不进 URL + 最小长度（首版）

#### 后端（首版）

- `pros/api/internal/service/knowledge_v4.go`
  - 新增常量 `minSharePasswordRunes = 6` / `maxSharePasswordRunes = 64`；
  - `CreateShareWith` 在计算摘要前做长度校验，越界返回 `ErrValidation`。
- `pros/api/internal/handler/knowledge_v4.go`
  - 新增 `ShareUnlock`：解析 body 的 `password`，调用
    `ResolveShareWithPassword(token, password, viewer)`。
- `pros/api/cmd/server/main.go`
  - 新增路由 `h.POST("/knowledge/shares/:token/unlock", shareLimit, shareNoStore, knH.ShareUnlock)`，
    与其它分享接口同样挂限流与 `no-store`。

#### 前端（首版）

- `pros/web/src/api/knowledge.ts`
  - `fetchSharedDoc(token, password)`：有口令时改为 POST `/unlock` 并把口令放进 body，
    无口令仍走原 GET。
- `pros/web/src/utils/sharePassword.ts`（新）
  - `MIN_SHARE_PASSWORD_LENGTH` / `MAX_SHARE_PASSWORD_LENGTH` / `validateSharePassword`，
    与后端常量一一对应。
- `pros/web/src/components/knowledge/ShareDialog.vue`
  - `create()` 提交前用 `validateSharePassword` 拦截，过短/过长直接提示并中止；
  - 输入框 `maxlength=64`，placeholder 改为「访问口令（至少 6 位）」。

#### 测试（首版）

- `pros/api/internal/service/knowledge_share_password_test.go`（新，2 例）
  - 1 位 / 5 位 / 65 位口令创建被拒（`ErrValidation`）；
  - 无口令 → 只返回 `requiresPassword` 且不泄露正文；错误口令 → `ErrValidation`；
    正确口令 → 返回正文且 `requiresPassword` 变 false。
- `pros/web/src/utils/sharePassword.test.ts`（新，4 例）：空口令放行 / 短口令拒 /
  边界放行 / 超长拒。

## 三、活体验证（本地 5173 + 3000）

### 3.1 口令轮换与强度条（本轮）

- 接口链路（临时分享 `111108ca-…`，验证后已撤销并删行）：
  - 创建带口令分享 → `200`，`hasPassword: true`；
  - `POST /knowledge/shares/:token/unlock` 旧口令 → `200`；
  - `PATCH …/password {"password":"newpass1"}` → `200`，响应 token 与创建时一致；
  - 旧口令解锁 → `400`；新口令解锁 → `200`；
  - `PATCH …/password {"password":"123"}` → `400 validation_error`；
  - `PATCH …/password {"password":""}` → `200`，`GET /knowledge/shares/:token` 直接返回正文
    （`requiresPassword: false`，`html` 75377 字符）；
  - 未带鉴权头改口令 → `401`（创建者校验由单测覆盖）。
- 节点分享路由已注册：`PATCH /projects/:pid/knowledge/nodes/:nodeId/shares/:shareId/password`
  → `400 validation_error`（口令过短），不是 404 路由缺失。
- 审计：`kb_events` 落 `share.password.set` ×2 / `share.password.cleared` ×1，
  payload 为脱敏 token `2d4f98********`。
- 浏览器（Playwright + 系统 Chrome headless，文档 `0ba9737b-…`）：
  - 强度条 `.share__strength` boundingBox `{x:676, y:326, w:150, h:11}`；
    `123456` → level 0（0 段亮，`rgb(236,236,241)` 灰，文案「很弱」）；
    `abcdefghij` → level 1（1 段 `rgb(229,57,53)`，「弱」）；
    `Abcdefghij` → level 2（2 段 `rgb(247,188,47)`，「中」）；
    `Abcdefghij1234` → level 3（3 段 `rgb(79,174,78)`，「强」）；
    清空口令 → 强度条整体消失（`null`）。
  - 分享行点「设口令」→ 弹窗标题「设置访问口令」、说明「设置后访问者需输入口令才能打开分享页。留空表示不设口令。」；
    填 `rotatepw1` 保存 → 行内标签由 `['只读']` 变为 `['只读','有口令']`。
  - 页面错误 0 条。截图 `/tmp/share-pwd-strength.png`、`/tmp/share-pwd-rotate-prompt.png`、
    `/tmp/share-pwd-rotated.png`。

### 3.2 口令不进 URL + 最小长度（首版）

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
- `cd pros/web && npx vitest run` → 417 文件 / 3026 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 五、跳过了什么 / 没检查什么 / 风险

- **跳过**：口令复杂度（大小写 / 符号）要求、口令过期时间、口令错误次数独立计数
  （目前只有按 IP 的全局限流 `shareLimit`）。
- **跳过（轮换）**：没有口令历史（旧口令不可复用）约束，没有按分享维度的失败次数计数，
  也没有口令到期提醒；节点分享的改口令与既有 `allowlist` / `exports` 一致，
  只校验创建者，不额外校验 `nodeId` 归属。
- **没检查**：多端（Safari / Firefox）与移动端分享页的解锁交互未做实机验证；
  `GET ?password=` 兼容路径仍在服务端留有明文口令的入口（分享页自身不再使用）。
- **没检查（轮换）**：节点分享（导图 / 表格）的改口令未做浏览器实机验证，
  只验了路由注册与单测；生产环境未做轮换冒烟（本地验证后已清理临时分享行）。
- **风险**：历史分享口令若原本短于 6 位，仍能正常访问（校验只在新建时生效）；
  现在可由创建者用「改口令」原地替换，不必撤销重建。旧日志里可能已存在含明文口令的
  访问记录（见 `docs/kb-rte-security-p0-batch.md` 的历史泄漏处理项）。
