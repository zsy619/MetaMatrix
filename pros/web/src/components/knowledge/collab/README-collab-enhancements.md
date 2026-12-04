# 协同与版本能力增强（清单 61 / 62 / 65 / 69）

> 本目录新增的四个能力的实现说明、接入方式与后端契约建议。
> 全部实现都在 `components/knowledge/collab/` 内，宿主（DocView / useRteExtensions）
> 只需要按下面的片段接一行即可。

## 1. 块级编辑锁（清单 61）

**文件**：`collabBlockLock.ts`（+ `collabBlockLock.css`）

### awareness 字段设计

复用协同 awareness，不新增 WebSocket 消息类型：

```json
{
  "user": { "name": "张三", "color": "#2563eb", "id": "…" },
  "blockLock": { "blockId": "b-uuid", "name": "张三", "color": "#2563eb", "at": 1730000000000 }
}
```

- `blockId` 用正文块稳定 id（`data-block-id`），不是位置 → 别人插删段落不会让锁错位。
- `at` 是占用开始时间戳 → 用来裁决冲突。
- 释放锁 = 把字段置 `null`（不是 delete）。

### 冲突策略

- `first-wins`（默认）：先到先得，`at` 早的一方持锁，晚的一方被拦下。
- `local-priority`：本地正在编辑的块不因远端加锁而中断（远端需要让位）。

### 只读拦截

插件的 `filterTransaction` 比较「锁定的块在事务前后是否变了」：
变了就整笔拒绝（返回 `false`），用户输入不会落到别人的块里。
判断用的是**块 id** 而不是位置区间，别人插删段落不会误伤。

### UI 表现

`buildLockDecorations()` 给被占用的块加 node 装饰：

```html
<p class="collab-block-locked" data-collab-lock-owner="张三">…</p>
```

CSS（`collabBlockLock.css`）给它画品牌蓝描边 + 右上角「张三 正在编辑」气泡。

### 接入片段

```ts
// useRteExtensions.ts（编辑器扩展列表里）
import { collabBlockLockPlugin, publishBlockLockFor } from '../../knowledge/collab/collabBlockLock'

...(collabYDoc && collabProvider
  ? [
      collabBlockLockPlugin({
        awareness: (collabProvider as { awareness: Awareness }).awareness,
        policy: 'first-wins',
        onBlocked: (hit) => ElMessage.warning(hit.message),
      }),
    ]
  : []),
```

```ts
// DocView.vue：光标所在块变化时广播锁，离开文档时释放
watch(
  () => editor?.state.selection.from,
  (pos) => {
    const session = liveSession.value
    if (!session) return
    const blockId = editor ? blockIdAt(editor.state.doc, pos) : null
    publishBlockLockFor(session.awareness, blockId, collabUser.value)
  },
)
// 退出协同 / 组件卸载时
publishBlockLock(session.awareness, null)
```

## 2. 他人选区实时可见（清单 62）

**文件**：`collabRemoteSelection.ts`

### 定位方式

裸位置在协同里会随别人插删段落整体漂移，所以这里用「块 id + 块内偏移」：

```json
{
  "remoteSelection": {
    "anchor": { "blockId": "b-uuid", "offset": 3 },
    "head": { "blockId": "b-uuid", "offset": 12 },
    "name": "王五", "color": "#dc2626", "at": 1730000000000
  }
}
```

还原位置时先按块 id 找到块，再把块内偏移按块内容长度裁剪；
块被删掉时返回 `null`，该端的选区自动消失。

### 渲染

`buildRemoteSelectionDecorations()` 生成 inline 装饰：

```html
<span class="collab-remote-selection" style="background-color:rgba(37,99,235,.16)"
      data-collab-selection-name="王五">选中的文字</span>
```

### 接入片段

```ts
// useRteExtensions.ts
import { collabRemoteSelectionPlugin } from '../../knowledge/collab/collabRemoteSelection'

...(collabYDoc && collabProvider
  ? [collabRemoteSelectionPlugin({ awareness: (collabProvider as { awareness: Awareness }).awareness })]
  : []),
```

```ts
// DocView.vue：选区变化时广播（节流 120ms 即可）
let timer: ReturnType<typeof setTimeout> | null = null
editor?.on('selectionUpdate', () => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    const session = liveSession.value
    if (!session || !editor) return
    const anchor = anchorFromSelection(editor.state.doc, editor.state.selection)
    publishRemoteSelection(session.awareness, { anchor, head: anchor, user: collabUser.value })
  }, 120)
})
```

## 3. 版本标签与检索（清单 65）

**文件**：`collabVersionTags.ts`（UI 在 `DocVersions.vue`）

- 一个版本可以有多个标签；预设标签：评审稿 / 终稿 / 发布版 / 草稿 / 里程碑 / 待复核 / 已归档。
- 顶部有搜索框（命中标签 / 备注 / 标题 / 作者 / 版本号 `v3`）和标签筛选条（带使用次数）。
- 条目上的标签胶囊点一下即移除；`PriceTag` 按钮打开标签编辑器（预设 + 自定义）。
- **当前存储在 localStorage**（`mm-kb-version-tags-v1:<documentId>`，只存标签不存凭证），
  因为后端 `kb_doc_versions` 目前只有单个 `label` 字段，撑不起多标签 + 筛选。

## 4. 变更集视图（清单 69）

**文件**：`collabChangeSet.ts`（UI 在 `DocHistory.vue`）

- 主数据源：`GET /documents/:id/audit`（表 `kb_doc_audit_events`）。
- `buildChangeSet()` 把同一操作者、5 分钟窗口内的连续事件合并成一批。
- `blockIdsFromEvent()` 同时扫 `blockId` 与 `detail`（后端把完整块 id 列表塞在 detail 里）。
- `groupChangeSetByActor()` 按人分组，`summarizeChangeSet()` 给总览。
- 审计没数据时退回 `changeSetFromVersions()`：用相邻版本 HTML 的 `data-block-id`
  集合差异估算「这一版动了哪些块」（第一版只作基线）。

---

## 后端契约建议（供后端同学参考，本轮未改任何 model / 迁移）

### A. 版本多标签：新增 `kb_version_labels`

表名遵循仓库规范（域前缀 `kb_` + 实体名复数）：

```sql
CREATE TABLE kb_version_labels (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid        NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
  version_id  uuid        NOT NULL REFERENCES kb_doc_versions(id) ON DELETE CASCADE,
  tag         varchar(32) NOT NULL,
  created_by  uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, tag)
);
CREATE INDEX idx_kb_version_labels_document ON kb_version_labels (document_id);
```

接口：

- `GET /documents/:id/versions/:versionId/labels` → `["评审稿","终稿"]`
- `POST /documents/:id/versions/:versionId/labels` body `{ "tag": "评审稿" }` → 201
- `DELETE /documents/:id/versions/:versionId/labels/:tag` → 204
- `GET /documents/:id/version-labels` → `{ "评审稿": 12, "终稿": 3 }`（筛选条计数）

### B. 块级锁（若要跨设备强一致）

纯前端 awareness 已可用；要服务端仲裁时建议：

- 表 `kb_block_locks`：`document_id / block_id / user_id / client_id / acquired_at / expires_at`
- `POST /documents/:id/block-locks` body `{ "blockId": "…", "clientId": 123 }`
  → 200 或 409（409 返回占用者昵称与颜色）
- `DELETE /documents/:id/block-locks/:blockId`
- `GET /documents/:id/block-locks` → 当前占用列表
- 建议 TTL 30s + 心跳续约，避免异常退出留下死锁

### C. 审计结构化（变更集精度）

现有 `kb_doc_audit_events` 只有 `block_id`（首个块）+ `detail`（逗号分隔 uuid 列表），
建议二选一：

1. 给 `kb_doc_audit_events` 加一列 `block_ids text`（逗号分隔），接口返回 `blockIds: string[]`；
2. 或新增 `kb_doc_audit_blocks (audit_event_id uuid, block_id varchar(128))` 关联表。

另外建议补 `GET /documents/:id/change-set?from=&to=`：直接返回按人聚合的批次，
省掉前端二次聚合（前端已按此结构实现，字段名对齐即可）。

---

## 5. 协同 WebSocket 背压与降级（清单 40）

**文件**：`collabBackpressure.ts`（+ `collabBackpressure.test.ts`）、
`CollabDegradeNotice.vue`；会话接线在 `yDocCollab.ts` 的 `LiveCollabSession`。

### 现状与问题

协同通道是自研的「Yjs over WebSocket」：客户端每产生一条增量就发一条
`{type:'update'}`，服务端落一条操作日志后**不回显给发送方**
（`collabHub.broadcast` 会跳过发送者）。原来没有「未确认」计数、没有超时判定、
没有降级动作，弱网下会出现「本地队列越积越多 + 请求频率越来越高」的正反馈。

### 度量

`CollabBackpressureMonitor` 只做计数与判定，不碰 socket / DOM：

- `pendingMessages`：**待发送**条数（还在本地离线队列里）；
- `pendingAcks`：**待确认事务数**（自上次服务端回音以来发出的增量条数）；
- `link`：`online / connecting / offline`；
- `lastSyncAt` / `lastHeartbeatAt`：最近一次成功同步 / 心跳回包时间；
- `sinceLastInboundMs`、`timeoutStreak`、`unstableMs`：静默时长、连续超时、连接不稳定时长。

「确认」只能用回音推断：WebSocket 有序，服务端能回包就说明我们此前发出的增量
已被它按序消费；`noteInbound()` 因此把 `pendingAcks` 清零。

### 阈值（`DEFAULT_BACKPRESSURE_THRESHOLDS`）

| 项 | 默认值 | 含义 |
| --- | --- | --- |
| `pendingQueueLimit` | 30 | 本地离线队列积压条数 |
| `pendingAckLimit` | 30 | 未确认增量条数（且同时满足静默超时） |
| `timeoutStreakLimit` | 3 | 连续同步超时次数 |
| `sendTimeoutMs` | 30 000 | 发出后多久没回音算一次超时（必须大于心跳间隔 20s） |
| `unstableLimitMs` | 15 000 | 断开/重连持续多久算不稳定 |
| `batchIntervalMs` | 3 000 | 降级后批量推送间隔 |
| `batchMaxSize` | 20 | 单条批量消息最多合并多少条增量 |
| `heartbeatStaleMs` | 45 000 | 心跳多久没回来算心跳异常 |

### 降级 / 恢复

- **降级条件**（任一命中）：本地队列积压超限；未确认条数超限且超过 `sendTimeoutMs`
  没有回音；连续超时达上限；连接不稳定超限；心跳过期。
  其中后三类只在**应用层心跳开启**（`heartbeatIntervalMs > 0`）时才参与判定——
  没发 ping 就没有 pong，拿心跳判超时必然误判。
- **降级动作**：切换为「低频批量推送」——增量先进缓冲区，按 `batchIntervalMs`
  用 `Y.mergeUpdates` 合并成一条 update 发出（合并后仍是合法 Yjs 更新，
  **服务端不需要任何改动**），单条最多合并 `batchMaxSize` 条。
- **恢复条件**：积压清空（待发送与待确认都为 0）+ 没有连续超时 + 心跳正常；
  恢复时立刻冲掉缓冲并回到逐条实时发送。
- **提示文案**（非阻塞，状态条 / toast 用）：
  - 降级：`协同连接降级中：正在低频批量推送，编辑内容不会丢失（<原因>）`
  - 恢复：`协同连接已恢复实时同步`
  - 原因文案：本地队列积压 / 服务端长时间未确认 / 连续 N 次同步超时 /
    连接不稳定已持续 N 秒 / 协同心跳超时，连接可能已断开
- **埋点**：降级与恢复各打一条结构化事件（`collab.backpressure`），
  默认写 `console.info`（JSON 单行），宿主可用 `onTelemetry` 换成自己的上报通道。

### 接入片段

```ts
// DocView.vue：构造会话时接线
const session = new LiveCollabSession({
  // ...
  onBackpressure: (notice) => {
    collabDegraded.value = notice.degraded
    collabReason.value = notice.reason
  },
})
```

```vue
<!-- DocView.vue：状态条同一行挂提示组件（不遮挡正文） -->
<CollabDegradeNotice
  :degraded="collabDegraded"
  :reason="collabReason"
  :metrics="collabMetrics"
/>
```

> `DocView.vue` 的接线在本次改动范围之外（只读），需要宿主接一行：
> 1) 把 `session.onBackpressure` 的状态存进 `ref`；2) 在状态条渲染 `CollabDegradeNotice`。

---

## 6. 协同会话录制与回放（清单 32，前端部分）

**文件**：`collabSessionRecorder.ts`（+ `collabSessionRecorder.test.ts`）

只做**纯逻辑骨架 + 埋点**，不做后端存储，也不做回放 UI。

### 数据结构

```ts
interface SessionRecordEntry {
  type: string          // update / batch / flush / degrade / recover
  blockId: string       // 关联块 id（data-block-id），取不到为空串
  actorId: string       // 操作者 user id
  ts: number            // 时间戳
  payload: {
    keys: string[]      // 参与字段名（只是 key，不是值）
    length: number      // 内容总长度
    shape: 'text' | 'object' | 'binary' | 'empty'
  }
}
```

- `createSessionRecorder({ limit, now })`：`record()` / `list()` / `export()` /
  `exportJSON()` / `clear()` / `size()` / `limit()`；
- 超过 `limit`（默认 500）时**环形淘汰最旧记录**；
- `export()` 返回可回放的 JSON 数组（按写入顺序）。

### 隐私边界

- **不落正文原文**：字符串载荷只取长度，对象载荷只取 key 名，字节数组只取字节数；
- 类型 / 块 id / 操作者都会被裁剪长度（32 / 128 / 64），避免被当成正文通道；
- 记录只活在内存里，不写 localStorage / IndexedDB，也不随文档上传。

### 接入片段

```ts
const recorder = createSessionRecorder({ limit: 500 })
const session = new LiveCollabSession({
  // ...
  recorder,
  recorderContext: () => ({ actorId: collabUser.value.id, blockId: currentBlockId.value }),
})
```

会话在写入路径（`sendUpdate` / 批量缓冲 / 冲刷 / 降级 / 恢复）上自动记录元数据。


