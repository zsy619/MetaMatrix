# MET-16 P0 落地报告（多维表格 Base）

> 依据：`/Volumes/D/grokbot/元矩阵MetaMatrix/MET-16-20261130/report.md`（MET-16 深度分析，基准 SHA `8281cfb`）
> 落地范围：报告建议优先级里的 **P0 全部 5 条** + P1 第 6 条中「看板/画廊单击编辑」与「画廊点击冒泡」
> 验收方式：API 级活体验证 + Playwright 真实浏览器验证（DOM 数值 + 截图）

---

## 一、P0 五项落地状态

### P0-1 查询分页追加接到 UI（报告第 42、68 条）

**问题**：`runQuery(append=true)` 与 keyset 游标后端都已实现，但前端所有调用都不传 `true`，
`PAGE_SIZE=200`，超过 200 行只能看到第一页。

**改动**

- `pros/web/src/modules/base/BaseEngineView.vue`
  - `runQuery` 抽出 `fetchPage(cursor)`，游标从 `result.page?.nextCursor` 取；
  - 新增 `loadingMore` / `canLoadMore` / `loadMore()`；
  - 工具栏显示「共 N 条」+「已加载 M / N」，并给出「加载更多」按钮；
  - 右侧记录面板同步显示「记录（M / N）」。
- `pros/web/src/modules/base/grid/BaseGrid.vue`
  - 新增 `emit('reach-bottom')`，vxe-grid 滚动距底部 240px 时触发，`@reach-bottom="loadMore"`。
- `pros/web/src/modules/base/pagination.ts`（新增）
  - `collectAllRows()` / `EXPORT_MAX_ROWS`，游标翻页逻辑抽成可单测的公共函数。

**活体验证**（临时表 250 行，真实浏览器）

- 切表后工具栏 DOM 读数：`共 250 条` + `已加载 200 / 250`，「加载更多」按钮存在且可点。
- 点击「加载更多」后抓到的第二次请求体：`{"pageSize":200,"cursor":"azoxOTk6OTQ2NTZjMjMtOTBkYy00MmExLTgxYjktYmY2MD"}`，返回 50 条。
- 加载完成后工具栏只剩 `共 250 条`（`已加载` 徽标在 `rows.length === total` 时按设计隐藏）。

### P0-2 导出不得静默只出已加载行（报告第 49 条）

**问题**：导出直接用已加载的行（最多 200 行），用户以为导出了全表，其实少了 50 行。

**改动**

- `BaseEngineView.vue` 导出前调用 `collectAllRows()` 拉全量（上限 `EXPORT_MAX_ROWS = 20000`）；
- 导出对话框显示实际行数；触达上限时提示「本次导出取到 N 行（上限 20000 行），其余请用服务端导出」。

**活体验证**：250 行临时表 → 导出对话框文本 `本次导出 250 行`，无截断提示。

### P0-3 表单字段默认进入可填写状态（报告第 7 条）

**问题**：表单视图复用网格的「先聚焦再编辑」模型，要双击每格才能输入。

**改动**

- `pros/web/src/modules/base/views/BaseFormView.vue` 给 `BaseFieldCell` 传 `always-edit`；
- `BaseFieldCell.vue` 新增 `alwaysEdit` prop：可写且非计算字段时挂载即 `editing = true`。

**活体验证**：表单视图「标题 / 名称 / 负责人 / 所属分组」4 个字段 DOM 全部 `data-editing="1"`，
6 个可编辑控件（2 textarea + 2 el-select），无需双击。

### P0-4 人员字段通讯录选择器 + 补齐前端 `user_group`（报告第 4、11 条）

**问题**：人员字段只能往 textarea 粘 UUID；后端有 `user_group` 类型，前端 `FieldType` 联合类型与插件表都不认。

**改动**

- 新增 `pros/web/src/modules/base/fields/userDirectory.ts`
  - `searchUsers()` 通讯录远程搜索（带缓存，接口失败静默降级为空列表）；
  - `ensureUserGroups()` / `resolveGroupName(s)` 通讯录分组缓存与名称解析。
- `BaseFieldCell.vue`
  - `user` 字段编辑态换成 `el-select`（`remote` + `filterable` + 远程搜索 + 人员远程搜索）；
  - `user_group` 字段编辑态换成 `el-select`（通讯录分组下拉）；
  - 展示态 `user_group` 按组名显示。
- `pros/web/src/modules/base/types.ts`：`FieldType` 补 `user_group`；
- `pros/web/src/modules/base/fields/registry.ts`：新增 `user_group` 插件；
- `pros/web/src/modules/base/fields/icons.ts`：新增 `user_group` → `Avatar` 图标映射
  （`ICONS` 是 `Record<FieldType, Component>`，漏一个键 `vue-tsc` 直接报 TS2741）。

**额外修掉的一个真缺陷**：编辑态的 `el-select` 只认远程搜索结果里的 option，
当前值不在结果里时 `el-select` 会把裸 UUID 当标签显示 —— 同一格里展示态是「张三」、编辑态是
`8271bb9f-…`。修法是把「当前已选但不在结果里的人/组」按姓名补进 options
（`userFieldOptions` / `userGroupFieldOptions`）。

**活体验证**

- 人员格编辑态文本 = `老朱言记`，不含 UUID；
- 下拉远程搜索发出 `GET /directory/users?q=%E8%80%81&limit=50`，结果命中「老朱言记」；
- 浏览器实测截图：`/tmp/met16_05b_user_search.png`。

### P0-5 补齐 OpenAPI RouteTable 的 summary / transfer（报告第 78、79、80 条）

**问题**：`RouteTable` 比 `main.go` 少 `POST /tables/{tableId}/summary` 与
`POST /tables/{tableId}/records/transfer` 两条，`TestRouteTableMatchesRegisteredRoutes` 会失败，挡住 API CI。

**改动**

- `pros/api/internal/api/openapi.go`
  - `RouteTable` 补这两条路由（含 `summary`）；
  - `Schemas` 补 `SummaryRequest` / `SummaryResult` / `TransferRequest` / `TransferResult`。
- 新增 `pros/api/cmd/openapidump/main.go`：一键导出 OpenAPI 快照（不再手改 JSON）。
- `docs/openapi/base-openapi.json`：重新生成（46 → 48 paths）。
- `pros/web/src/modules/base/types.gen.ts`：重新生成（新增 Summary / Transfer 类型）。
- `pros/web/scripts/gen-api-types.mjs`：修 `repoRoot` 少回退一级的 bug ——
  「离线用快照生成」此前一直静默失效。

**验证**：`go test ./internal/api/...` 通过（守卫测试 `TestRouteTableMatchesRegisteredRoutes` 绿）。

### P1-6（部分）看板/画廊单击编辑与画廊点击冒泡（报告第 6 条）

- `BaseBoardViews.vue`：看板卡片 / 画廊磁贴的 `BaseFieldCell` 传 `:row-id` + `single-click-edit`，
  字段单击即进入编辑并 `stopPropagation`，不再顺带打开记录详情；
- `BaseFieldCell.vue` 新增 `singleClickEdit` prop 与 `onSingleClick`。

---

## 二、门禁结果

| 门禁 | 结果 | 基线对比 |
| --- | --- | --- |
| `cd pros/api && go build ./...` | 通过 | 一致 |
| `go test ./internal/service/...` | 通过 | 一致 |
| `go test ./internal/model/... ./internal/db/... ./internal/api/... ./internal/base/...` | 全绿 | 一致（含表命名守卫测试） |
| `cd pros/web && npx vitest run` | 2231 passed / 1 failed（312 文件） | 失败项 = `rteRevisions` 时区用例，基线噪声，与 base 无关 |
| `npx vue-tsc -b --pretty false` | 52 errors | **基线 52**（干净 worktree `HEAD` 实测对比），`src/modules/base/**` **0 错误** |
| `npx vitest run src/modules/base` | 16 文件 / 98 用例全过 | 新增 `BaseFieldCell.user.test.ts` 5 例 |

**vue-tsc 基线取证方式**：在 `/tmp/mm-base-baseline-1130` 建 `HEAD` 干净 worktree（symlink `node_modules`），
同命令跑出 **52 errors**，与改动后完全一致 —— 本轮没有新增类型错误。

**新增回归测试**

- `pros/web/src/modules/base/pagination.test.ts`（4 例）：游标翻页 / 提前结束 / 上限截断。
- `pros/web/src/modules/base/fields/userDirectory.test.ts`（4 例）：通讯录搜索缓存 / 分组缓存 / 名称解析。
- `pros/web/src/modules/base/fields/BaseFieldCell.user.test.ts`（5 例）：
  人员字段编辑态显示姓名而非 UUID、展示态同、已存在项不重复注入、表单打开即可填写、分组可编辑。
  **负向验证**：把模板改回 `v-for="item in userOptions"` 后该文件立即红（1 failed），修复后恢复全绿。

---

## 三、临时数据清理

验证过程在 `base_apps.dd96077a`（客户管理）下建了 3 张临时表、共 250 行 + 12 字段 + 1 视图。
验收后已从库里**硬删除**（不是软删）：

```
base_tables 3 / base_fields 12 / base_views 1 / base_operation_logs 750
```

复查：`select count(*) from base_tables where name like 'codex%'` → 0。

---

## 四、本轮没做的事（留给后续）

- **MET-16 的 P1 其余项 / P2 全部**：看板甘特拖拽改期、事件增量下发字段值、自定义排序 keyset 游标、
  409 冲突合并保存、填充柄、撤销重做、查找替换、公开表单链接、回收站、自动化、移动端与打印等。
- **vue-tsc 门禁债**：52 个错误全部在 `src/components/rte/**`、`src/utils/rte*.ts` 等历史文件，
  与多维表格无关，按报告第 81 条建议单独立项清，不要在 base 功能 PR 里顺带改。
- **后端 OpenAPI JSON 的 schema `$ref` 规范**：报告第 79 条指出部分 schema 仍写成
  `"type": "BaseInfo"` 这种非标准字符串，本次只补齐了 paths 与 summary/transfer schema，未做全量 `$ref` 修正。
- **导出改服务端任务**：本次仍是前端拉全量 + 2 万行上限，超大表仍建议走服务端导出。

## 五、用户需要承担的风险

- 导出上限 2 万行：超过这个量级前端会截断并提示，不是全量导出。
- 通讯录搜索单次取 50 人、姓名表取 200 人；超过 200 人的空间里，未出现在通讯录里的人
  在人员字段里仍会退化成显示 ID（这是既有 `userNames.ts` 的老限制，本轮未改）。
- `user_group` 的分组下拉只在**空间内**的通讯录分组存在时可选项；分组被删除后历史值退化成显示 ID。
- 看板/画廊改成单击即编辑后，用户在卡片上想「点字段看详情」需要改点非字段区域或标题。

---

## 六、部署状态（2026-11-30 16:20）

- **代码**：已提交并推送 `eadae33`（`8281cfb..eadae33` → `origin/main`），本地与远端 HEAD 一致。
- **产物**：已构建并落到本地产物目录
  - `pros/output/web/`（含本次 P0 全部改动；旧产物备份在 `pros/output/web.bak.20261130-161641/`）
  - `pros/output/api/linux-amd64/metamatrix-api`
  - 构建源为干净 worktree `/tmp/mm-deploy-1130`（`eadae33`），不掺入工作区里并行的 RTE 未提交改动。
- **生产**：**尚未更新**。`https://metamatrix.yy24365.com` 与 `https://metamatrix.api.yy24365.com/health`
  都是 200，但跑的是旧 bundle —— 实测生产 `KnowledgeView-C7mQypyP.js` 里 **没有** `本次导出`、
  **没有** `选择通讯录分组`，即 P0-2 与 P0-4 未上线。

### 阻塞原因：服务器 SSH 不可达

证据（全部来自本机实测）：

| 路径 | 结果 |
| --- | --- |
| 直连 `101.132.237.173:22`（Clash TUN 走 `GeoIP cn → DIRECT`） | TCP 握手成功，但服务端 **0 字节** 后直接关闭；`ssh-keyscan` 拿不到主机密钥 |
| 关闭 Clash TUN 直连 | `Operation timed out`（本地网络封 22） |
| `global` 模式 + 美国洛杉矶节点 / 新加坡节点 | `Operation timed out`（境外节点到该 IP 的 22 端口不通） |
| 密码认证（expect） | `TIMEOUT`，连密码提示都没到 |
| 同 IP 的 443 / HTTP | 正常（站点与 API 都是 200） |

结论：**不是本机问题，也不是 Clash 配置问题**（Clash 已恢复 `mode=rule`、GLOBAL 复位 `DIRECT`），
是生产机 SSH 服务侧不响应外部连接（sshd 未出 banner，或前置安全网关拦 22）。
`119.45.44.126` 同样 kex 被 reset / 认证失败。

### SSH 恢复后的部署命令

```bash
# 1) 前端：整目录原子替换（Caddy 直接托管 /home/metamatrix/web，无需 reload）
cd /Volumes/E/JYW/创意项目/元矩阵/pros
rsync -az --delete output/web/ root@101.132.237.173:/home/metamatrix/web.new/
ssh root@101.132.237.173 'mv /home/metamatrix/web /home/metamatrix/web.bak.$(date +%Y%m%d-%H%M%S) \
  && mv /home/metamatrix/web.new /home/metamatrix/web'

# 2) 后端（本轮后端改动只影响 OpenAPI 快照工具，运行期无行为变化，可按需）
scp output/api/linux-amd64/metamatrix-api root@101.132.237.173:/home/metamatrix/api/linux-amd64/metamatrix-api.new
ssh root@101.132.237.173 'cd /home/metamatrix/api && cp linux-amd64/metamatrix-api linux-amd64/metamatrix-api.bak.$(date +%Y%m%d-%H%M%S) \
  && mv linux-amd64/metamatrix-api.new linux-amd64/metamatrix-api && ./api.sh restart'

# 3) 验证
curl -s https://metamatrix.api.yy24365.com/health
curl -s https://metamatrix.yy24365.com/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'
```

### 若 SSH 短期修不好的替代方案

1. **给仓库加 GitHub Actions 部署 job**：用 GitHub Runner 的出口 IP（与本机不同，可能不被拦），
   需要把服务器 SSH Key 配成仓库 Secret；仓库当前没有 deploy job，`gh` 也未登录，需要用户提供 token。
2. **服务器侧自查**：登录腾讯云控制台看安全组 22 端口规则、`journalctl -u sshd` 与 fail2ban 黑名单
   （`fail2ban-client status sshd`），必要时 `fail2ban-client unban --ip <本机出口 IP>`。
   注意本机出口 IP 在 Clash TUN 下会随节点变化，先用 `curl https://api.ipify.org` 确认。
