# 项目列表：拖拽排序 + 固定到顶部

## 结论

项目列表页（`/projects`）现在支持两件事：

1. **拖拽排序**——卡片右侧有抓手，拖到目标卡片左/右侧即可插到它前后，顺序立即落库。
2. **固定到顶部**——卡片 ⋯ 菜单里「固定到顶部 / 取消固定」，固定项单独归到「已固定」分组并打星标。

排序口径：**固定优先 → 手工顺序位升序 → 最近更新倒序 → id 升序**。
固定项之间、以及普通项之间，各自按手工顺序位排；拖拽不能把普通项拖到固定组里，
固定项始终压在普通项之上。

## 数据模型

`core_projects` 新增两列（`pros/api/internal/model/models.go`）：

- `sort_order integer not null default 0`——手工顺序位，越小越靠前。
- `pinned boolean not null default false`——是否固定。

迁移在 `pros/api/internal/db/db.go` 的 `ensureProjectOrderingSchema`：

- `ADD COLUMN IF NOT EXISTS` 两列（可重复执行）。
- 建索引 `idx_projects_owner_pinned_sort (owner_user_id, pinned DESC, sort_order ASC, updated_at DESC)`，
  与列表排序完全一致，列表查询走索引。
- 按 `updated_at DESC` 给存量项目回填 `sort_order`：**只处理仍为 0 的行**，
  避免第二次迁移把已经排好的项目打乱。

## 接口

- `PUT /projects/:id`（已有）新增 `pinned` 字段 → 固定 / 取消固定。
- `PUT /projects/reorder`（新增）body `{ ids: string[] }` → 按给定顺序整体重排。
  - 路由注册在 `pros/api/cmd/server/main.go`，**必须排在 `projects.PUT("/:id")` 之前**，
    否则 `/reorder` 会被当成 id 解析。
  - 服务端按位置写 `sort_order`，**只接受当前用户自己的项目**；
    别人的 id 直接跳过不报错（`Reorder` 的 `WHERE id = ? AND owner_user_id = ?`）。
  - 纯固定操作写审计 action `pin` / `unpin`，其余仍是 `rename`。

新建项目时 `nextProjectSortOrder` 取「本人最大顺序位 + 1」，
所以**新建的项目排在已有项目之后**，不会插进别人中间。

## 前端

- 纯逻辑抽到 `pros/web/src/utils/projectOrder.ts`（可单测）：
  `reorderIds` / `splitByPinned` / `buildOrderedList` / `dropBefore`。
  - `dropBefore` 的落点判断：**同一行看左右，跨行看上下**——
    指针在目标卡片垂直中线同一侧且未跨出卡片高度时按 X 判断，否则按 Y 判断。
- `pros/web/src/views/ProjectListView.vue`：
  - 分组渲染「已固定 / 其它项目」，有固定项时才显示第二段标题。
  - 抓手 `draggable="true"`，`dragstart` 用 `setDragImage` 把拖影换成整张卡片。
  - 落点提示：卡片上方 / 下方一条蓝色发光线（`::before` / `::after`）。
  - **乐观更新**：先改本地顺序再发请求；失败弹提示并 `load()` 回滚。
  - **键盘可达**：把手聚焦后 `ArrowUp` / `ArrowDown` 移动一位（拖拽之外的路径）。
  - 固定项在标题旁显示星标徽标。
- `pros/web/src/api/projects.ts` 新增 `reorderProjects(ids)`。

## 验证

### 门禁

```
cd pros/api && go build ./... && go test ./internal/service/...   # 通过
cd pros/web && npx vitest run                                    # 325 文件 / 2320 用例通过
cd pros/web && npx vue-tsc -b --pretty false                       # 0 error
```

新增用例：

- `pros/api/internal/service/projects_test.go::TestProjectsServicePinAndReorder`
  ——新建顺序位 0/1/2、置顶后仍排最前、重排生效、他人 id 被忽略、取消固定。
- `pros/web/src/utils/projectOrder.test.ts`（5 条）——重排 / 分组 / 落点判定。

### 浏览器实测（本地栈）

- 置顶：`PUT /projects/<id>` 200 → 出现「已固定」分组 + 星标徽标。
- 拖拽：`PUT /projects/reorder` 200 → 顺序变化并持久化（刷新后一致，DB `sort_order` 同步）。
- 键盘 `ArrowUp` 同样生效。
- DOM 数值：抓手 `24×28`、`cursor: grab`、常态 `opacity .55`；
  固定徽标 `13×13`、`color rgb(240,160,32)`；分组头高 `20px`。

截图：`/tmp/pg/10-final.png`、`/tmp/pg/03-after-drag.png`、`/tmp/pg/04-after-keyboard.png`。

## 遗留

- 排序**按用户**存，多端同时拖拽以最后一次 `PUT /projects/reorder` 为准（last-write-wins）。
- 固定项与普通项之间**不能互相拖拽**（两组独立排序）。这是刻意设计：
  固定语义是「压在上面」，跨组拖拽会让「固定」失去意义。
- 没有做「置顶后自动滚到顶部」的动画；固定是分组渲染，位置会跳变。
