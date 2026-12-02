# 富文本编辑器性能与可观测性（083 / 084 / 085 / 087 / 088 / 089 / 097）

- 范围：`pros/web`（Vue3 + TipTap 3 + ProseMirror）
- 交付形态：**5 个纯工具模块 + 5 个单测**，不含任何组件改动；
  接线由主线完成（本文件第 4 节给出调用点清单）。
- 设计前提：
  - 判定逻辑与驱动逻辑分离，判定部分可在 node 环境单测；
  - 所有时钟、调度器、存储都可注入，测试不依赖真实计时与 DOM；
  - 只从 Pinia `useUserStore().token` 取令牌（实际由 `apiRequest` 内部统一注入），
    本模块不直接读 `window.*` / `localStorage` 里的令牌；
  - localStorage 只用于「开关状态」「未保存草稿」这类非鉴权数据。

---

## 1. 交付文件

| 文件 | 职责 | 对应条目 |
| --- | --- | --- |
| `pros/web/src/utils/rtePerfMetrics.ts` | 帧率预算 / 打开耗时 / 保存指标 | 083 / 084 / 085 |
| `pros/web/src/utils/rteAutoFlush.ts` | 长时编辑强制落盘 | 087 |
| `pros/web/src/utils/rteCrashRecovery.ts` | 未保存正文本地暂存与恢复 | 088 |
| `pros/web/src/utils/rteFeatureFlags.ts` | 灰度开关 | 089 |
| `pros/web/src/utils/rteErrorReporter.ts` | 前端错误自动上报 | 097 |

每个模块都有同名 `*.test.ts`，共 **57 条用例**。

## 2. 各条实现到什么程度

### 083 帧率预算 —— 已实现（纯工具）

- `createFrameBudgetDetector({ budgetMs, consecutiveLimit, onExceed })`：
  喂入帧耗时，连续 N 帧超预算（默认 16ms / 3 帧）即回调一次 `FrameExceedEvent`
  （帧数、平均、最大、累计耗时）。一帧回到预算内即**中断**连续区间，不补发事件。
- `createFrameMonitor(options)`：rAF 驱动，rAF / caf / now 均可注入；
  无 rAF 环境（node 单测、后台标签页）自动退化为不采集，不抛错。
- 统计：`frames / exceedFrames / avgFrameMs / maxFrameMs / exceedEvents`。

### 084 打开耗时看板 —— 已实现（纯工具）

- `measureOpen({ now })` 返回计时器，起点是**创建时刻**。
- 三段打点：`markFirstPaint()` / `markEditable()` / `markCollabReady()`，重复打点以首次为准。
- `snapshot()` 返回 `{ firstPaintMs, editableMs, collabReadyMs, totalMs }`，未到达的阶段为 `null`。
- `formatOpenTiming(timing)` 输出一行可读文本（如 `首屏 50ms · 可编辑 200ms`）。

### 085 保存耗时与冲突率 —— 已实现（纯工具）

- `createSaveMetrics({ maxSamples, now })`：`record(result, ms)` 归一化结果并计数。
- 结果归一化 `normalizeSaveOutcome`：支持 `'success' | 'failure' | 'conflict'`、
  HTTP 状态码（**409 → conflict**，2xx → success）、带 `status` 的错误对象，其余按 failure。
- 聚合：`count / successCount / failureCount / conflictCount / failureRate / conflictRate /
  totalMs / avgMs / p50Ms / p95Ms / maxMs / minMs / lastMs / lastAt`。
- 分位数只统计最近 `maxSamples`（默认 200）次，长时间编辑不会让内存无限增长。
- 模块级默认实例：`recordSave(result, ms)` / `getSaveMetrics()` / `resetSaveMetrics()`。

### 087 长时编辑强制落盘 —— 已实现（纯工具）

- `createAutoFlush({ intervalMs, hasUnsaved, flush, schedule, now, onError, onFlushed })`，
  默认间隔 5 分钟。语义：**到点 → `hasUnsaved()` 为真 → 执行 `flush()`**。
- `start / stop / pause / resume / flushNow / isRunning / isPaused / lastFlushAt / flushCount`。
- **不与既有防抖保存打架的三条保证**：
  1. 落盘回调应调用与防抖保存**同一个** save 入口（该入口自身会清掉待触发的防抖定时器）；
  2. 模块内部有重入锁：落盘进行中再次触发直接跳过，不会并发写；
  3. 落盘失败走 `onError`，不影响下一轮调度。
- `pause()` 期间不排期；`resume()` 后**重新计满一个间隔**，不会把暂停期间的编辑一次性写出去。

### 088 崩溃自动恢复 —— 已实现（纯工具）

- `stashUnsaved(docId, html)`：暂存未保存正文（localStorage `mm.rte.unsaved-drafts`）。
- `takeUnsaved(docId)`：读取**不删除**，用于「检测到残留 → 提示恢复」。
- `consumeUnsaved(docId)`：取出并删除（恢复成功后调用）。
- `clearUnsaved(docId)`：丢弃（用户点「放弃」）。
- `listUnsaved()`：列出全部未过期草稿（可做「恢复中心」）。
- 默认保留 24 小时（`maxAgeMs`，传 0 = 不过期），过期残留读取时自动清理；
  单条正文超长按 `maxLength` 截断；存储损坏 / 配额满 / 无存储环境一律降级为「没有残留」，绝不抛错。

### 089 灰度开关 —— 已实现（纯工具）

- `isEnabled(flag, ctx, options)`，判定优先级：
  **人工覆盖 → 显式放行的用户 / 项目 → 百分比放量（按 userId 稳定散列） → 关闭**。
- `setOverride(flag, true | false | null)`：写 localStorage `mm.rte.feature-flags`；
  `null` = 清除覆盖；`resetOverrides()` 清全部；`readOverrides()` 读覆盖表。
- `listFlags(ctx)`：开关清单 + 当前判定 + 覆盖状态，供调试面板展示。
- **安全默认**：`RTE_FEATURE_FLAGS` 里 14 个新增能力的 `users / projects / percent` 全为空，
  因此默认全部关闭；灰度时在定义里填名单或百分比即可，调用处代码不用改。

### 097 前端错误自动上报 —— 已实现（纯工具，接口复用既有）

- `createRteErrorReporter({ send, getContext, maxBatch, flushMs, schedule, location, ignore })`：
  同指纹合并计数 → 定时批量发送 → 发送失败静默丢弃（不制造新错误）。
- `installRteErrorReporter({ getContext, send, ignore, flushMs })`：
  监听 `window` 的 `error` / `unhandledrejection`，`pagehide` 时强制冲刷队列；返回卸载函数。
- 每条错误带：`message / stack / url / source / count` + **`docId` / `path` / `summary`**。
- `summarizeError(error)`：生成「用户可见摘要」（如 `TypeError: x is not a function`），长度受限。
- 发送器复用既有接口 **`POST /client-errors`**（`pros/api/cmd/server/main.go:660`），
  令牌由 `apiRequest` 内部统一注入。

**TODO（需要后端补，本模块不改后端）**

`pros/api/internal/handler/client_errors.go` 的 `ClientError` 结构体目前只有
`message / stack / url / source / count` 五个字段，`doc_id` / `path` / `summary`
虽然随请求发出，但服务端解析时会被丢弃，只能落到日志文本里。
要真正按文档维度聚合错误，需要后端：

1. 给 `ClientError` 补 `DocID string \`json:"docId"\``、`Path string \`json:"path"\``、
   `Summary string \`json:"summary"\`` 三个字段；
2. 在 `Report` 的日志行里打印这三个字段（并考虑写入审计表）；
3. 若要长期留存，建议单独落一张 `kb_client_errors` 表（按 AGENTS 第 9 节命名规范）。

在后端补齐之前，本模块上报的文档上下文仅体现在 `url`（`?doc=<id>`）与日志里。

---

## 3. 与既有能力的关系

- `errorReport.ts` / `errorReportInstall.ts` 是**全站级**通用上报（登录页也会装）；
  本模块是**编辑器级**，额外带 `docId / path / summary`。两者队列独立，互不抢批次。
- `DocView.vue` 的防抖保存是 1200ms：每次按键都会重置定时器，**持续打字时永远不落盘**，
  这正是 087 要兜的洞；087 是并行通道，不替换防抖通道。
- `DocView.vue` 的 409 冲突已有 `resolveConflict()` 处置流程；
  085 只做**统计**，不改变冲突处置行为。

## 4. 主线接线清单（按文件）

### A. `pros/web/src/components/RichTextEditor.vue`

```ts
import { createFrameMonitor, measureOpen } from '../utils/rtePerfMetrics'
import { isEnabled } from '../utils/rteFeatureFlags'

// 1) 帧率采集：编辑器创建后启动，卸载时停止
const frameMonitor = createFrameMonitor({
  budgetMs: 16,
  consecutiveLimit: 3,
  onExceed: (event) => {
    // TODO(主线)：接到埋点/告警通道
    console.warn('[rte] 连续帧超预算', event)
  },
})
// onCreate 里：frameMonitor.start()
// onBeforeUnmount 里：frameMonitor.stop()

// 2) 打开耗时：组件创建时开表
const openTimer = measureOpen()
// 首屏渲染完成后：openTimer.markFirstPaint()
// setEditable / editor 挂载后：openTimer.markEditable()
// 协同连接就绪后：openTimer.markCollabReady()
```

### B. `pros/web/src/components/knowledge/DocView.vue`（保存与落盘）

```ts
import { recordSave } from '../../utils/rtePerfMetrics'
import { createAutoFlush } from '../../utils/rteAutoFlush'
import { stashUnsaved, takeUnsaved, clearUnsaved } from '../../utils/rteCrashRecovery'

// 1) 保存埋点：在现有 save() 的 try/catch 里补一行
const startedAt = performance.now()
try {
  const updated = await updateDocument(...)
  recordSave('success', performance.now() - startedAt)
} catch (err) {
  const status = (err as { status?: number }).status
  recordSave(status === 409 ? 'conflict' : 'failure', performance.now() - startedAt)
}

// 2) 强制落盘：与防抖保存并行
const autoFlush = createAutoFlush({
  intervalMs: 5 * 60 * 1000,
  hasUnsaved: () => dirty.value,
  flush: () => save(),   // 复用同一个 save 入口：它自己会清掉防抖定时器
})
// 挂载后 autoFlush.start()；onBeforeUnmount 里 autoFlush.stop()

// 3) 崩溃恢复：dirty 变 true 时暂存，保存成功后清掉
watch(dirty, (value) => {
  if (value) stashUnsaved(props.documentId, html.value)
  else clearUnsaved(props.documentId)
})
// 打开文档时：const draft = takeUnsaved(props.documentId)
// 有 draft → 弹「检测到上次未保存的内容，是否恢复」；恢复用 consumeUnsaved，放弃用 clearUnsaved
```

### C. `pros/web/src/components/rte/composables/useRteExtensions.ts`

```ts
import { installRteErrorReporter } from '../../../utils/rteErrorReporter'

// 装一次即可，返回卸载函数
const uninstall = installRteErrorReporter({
  getContext: () => ({ docId: currentDocumentId.value, path: location.pathname }),
  ignore: (error) => error instanceof ApiError,   // 接口错误已有提示，不重复上报
})
// 组件卸载时 uninstall()
```

### D. `pros/web/src/main.ts`（可选，全局兜底）

若希望全站都带上文档上下文，可在 `main.ts` 装一次 `installRteErrorReporter()`，
但要避免与 `errorReportInstall.ts` 的全站上报重复安装（两者是不同队列，可共存）。

### E. 开关面板（可选）

```ts
import { listFlags, setOverride } from '../utils/rteFeatureFlags'
// listFlags({ userId, projectId }) 渲染调试面板
// setOverride('rte.lazyRender', true) 临时开；setOverride('rte.lazyRender', null) 清除
```

## 5. 验证

```bash
cd pros/web && npx vitest run \
  src/utils/rtePerfMetrics.test.ts src/utils/rteAutoFlush.test.ts \
  src/utils/rteCrashRecovery.test.ts src/utils/rteFeatureFlags.test.ts \
  src/utils/rteErrorReporter.test.ts
# 5 files / 57 tests passed

npx vue-tsc -b --pretty false   # 0 error
```

`vue-tsc` 基线取证：在 `HEAD`（76faaec2）的干净 worktree 里跑为 0 error；
把本模块 10 个文件拷进同一 worktree 再跑，仍为 **0 error**。

## 6. 未做与风险

- **未做任何组件接线**：本模块只交付工具，接线在主线；因此线上行为目前**没有变化**。
- **未做浏览器实体验证**：本模块无 UI，不涉及视觉；帧率采集的真实数值需要在主线接线后
  用 Chrome DevTools / Performance 面板复核。
- **未落库**：上报仍在后端日志里，没有按文档聚合的表（需后端补 `ClientError` 字段，
  见第 2 节 TODO）。
- **风险 1**：`rteAutoFlush` 若接的 `flush` 不是与防抖保存同一个入口，会出现两次并发写；
  接线时务必复用 `save()`。
- **风险 2**：`rteCrashRecovery` 把正文存进 localStorage，属于**明文本地留存**；
  敏感文档（项目里已有敏感内容检测 `plainSensitiveKinds`）建议直接跳过暂存。
- **风险 3**：localStorage 配额有限（通常 5MB），正文超长会截断；
  当前上限 150 万字符，截断后的草稿**不完整**，恢复时需要提示用户。
- **风险 4**：`rteErrorReporter` 与既有 `errorReport.ts` 都在监听 window 错误，
  同一错误会被上报两次（两个队列、两次请求）；若后端要合并统计需自行去重。
- **风险 5**：`rteFeatureFlags` 的百分比放量依赖**稳定的 userId**；
  用户 id 变化会改变桶位（灰度人群会漂移）。
