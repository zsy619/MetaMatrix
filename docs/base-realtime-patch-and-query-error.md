# 多维表格：实时事件局部刷新 + 查询失败归因

> 范围：`pros/web/src/modules/base/realtimePatch.ts`、`queryError.ts`、
> `api.ts`（`getRecord`）、`BaseEngineView.vue`、`panels/BaseQueryPanel.vue`、`base.css`。
> 目标：① 实时事件不再一律整表重查；② 查询失败要能定位到具体哪条筛选条件。

## 一、结论

- **实时事件分级处理**：`ignore` / `patch` / `refresh` 三档。
  记录级事件在「就地替换这一行不会改变结果」时走 **patch**：只拉这一条记录
  （`GET /base/records/:recordId`，走正常鉴权与字段策略），不重拉整页。
- **patch 的安全边界**：改动字段与筛选 / 排序 / 分组字段**无交集**且**无关键字搜索**时才 patch；
  其余情况（可能改变匹配结果或顺序）仍整表重查。
- **查询失败可归因**：服务端 `detail`（如 `invalid query: unknown field <uuid>`）
  被归因到具体的筛选条件行，面板内红条提示 + 出错行高亮；工具栏也有可点击的错误入口。

## 二、问题

- 此前**任何**实时事件都触发一次全表重查：大表上每来一个事件就重拉整页，
  表现为周期性闪烁与重复拉取。
- 查询失败只弹一句「查询失败」，用户不知道是哪条筛选条件写错了
  （真实报错是 `invalid query: unknown field <uuid>`，字段名还是 UUID）。

## 三、变更

### 3.1 `modules/base/realtimePatch.ts`

- `decideRealtimeAction(event, { activeTableId, queryFieldIds, hasKeyword })`：
  - 非当前表 → `ignore`；
  - `permission.changed` → `refresh`（权限变更必须重查）；
  - `record.updated` 且事件 payload 的 `fieldIds`（**只带字段 ID，不带字段值**，权限安全）
    与筛选 / 排序 / 分组字段无交集、且当前无关键字 → `patch`；
  - 其余 → `refresh`。
- `changedFieldIds(event)`：从事件 payload 里取改动字段集合。

### 3.2 `modules/base/queryError.ts`

- `attributeQueryError(detail, conditions, fields)`：
  把报错里的字段 UUID 映射回具体条件行，返回 `{ reason, fieldId? }`。

### 3.3 `modules/base/api.ts`

- 新增 `getRecord(projectId, recordId)`：`GET /base/records/:recordId`，
  走服务端鉴权与字段可见性策略，不在前端裸拼字段。

### 3.4 `BaseEngineView.vue` / `BaseQueryPanel.vue` / `base.css`

- 工具栏新增可点击的 `be-toolbar__error`（显示「查询失败：<原因>」）。
- 筛选面板新增 `error` prop：面板内红条 + 出错条件行 `is-error` 高亮。
- 行内 patch：200ms 内的同记录事件合并成一次拉取；记录被删 / 不可见（404）时本地移除该行；
  其它错误不猜测，交给下一次事件或手动刷新。

## 四、验证

- 单测：`realtimePatch.test.ts`（9 条）、`queryError.test.ts`（5 条）全过。
- 活体（本地）：改「备注」字段（与筛选无关）→ 网络只见 `GET /base/records/<id>`，无整表 query，网格实时更新；
  删掉被筛选字段 → 工具栏显示「查询失败：invalid query: unknown field <uuid>」，
  点开面板显示同文案并高亮 **1 行**。
- 门禁：

      cd pros/api && go build ./... && go test ./internal/service/...   → ok
      cd pros/web && npx vitest run                                   → 316 passed / 1 failed（基线 rteRevisions 时区）
      cd pros/web && npx vue-tsc -b --pretty false                    → 52 errors（= 基线）

## 五、遗留 / 风险

- patch 快路径只在「改动字段与筛选 / 排序 / 分组无关」时启用；
  改到相关字段仍走整表重查（正确但慢），未做「服务端增量重算筛选结果」。
- 关键字搜索存在时一律整表重查（命中与否取决于所有字段）。
- 事件 payload 只带 `fieldIds` 不带字段值：**权限安全**（不下发用户无权看的字段值），
  但也意味着无法在本地判断「这一行是否还满足筛选」——所以命中关键字或有筛选相关字段时必须重查。
- 未做「重连 / 断线期间的事件补偿」，断线后仍需手动刷新。
