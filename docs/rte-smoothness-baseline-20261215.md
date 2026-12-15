# 富文本编辑器的「丝滑」实测基线（2026-12-15）

> 这份文档记的是**可复现的量化基线**，不是主观感受。
> 三个脚本都在 `pros/web/scripts/` 下，对**生产构建**（`vite preview`）跑，
> 用本机真实 Chrome 二进制（headless）。
>
> 复现方式：
>
> ```bash
> cd pros/web
> npx vite build
> npx vite preview --port 4180        # 另一个终端
> node scripts/rte-typing-latency.mjs  # 击键延迟
> node scripts/rte-latency-baseline.mjs # 探针自身开销
> node scripts/rte-frame-jank.mjs      # 掉帧
> node scripts/rte-collab-latency.mjs  # 协同开启 vs 关闭
> ```
>
> 四个脚本都需要 `/tmp/tok-lazy.txt` 里有一枚有效 token，
> 并在 `localhost:3000` 有后端在跑。
>
> > [!IMPORTANT]
> > `mm-kb-collab-default-on=1` **只是预选偏好，不会自动开启协同**。
> > 要真正进协同模式，必须点工具栏上的协同按钮
> > （`button[aria-label="开启协同编辑"]` → 变成「退出协同编辑」才算开上）。
> > 脚本里已经这么做了。

## 一、结论先说

| 指标 | 短文档 | 长文档（10 万字） | 判定 |
| :--- | ---: | ---: | :--- |
| 击键 → 绘制完成 P50 | 21.8 ms | 24.4 ms | 扣掉探针开销后 **+2.8 ms** |
| 击键 → 绘制完成 P95 | 35.1 ms | 36.5 ms | 扣掉探针开销后 **+4.7 ms** |
| 长文档相对短文档放大 | — | **1.04×** | 8 万字与 13 字几乎一样 |
| 打字期间帧间隔 P50 | 16.70 ms | 16.70 ms | 满 60fps |
| 打字期间帧间隔 P95 | 16.70 ms | 16.80 ms | 满 60fps |
| **掉帧（> 33.4 ms）** | **0 帧 / 0.00%** | **0 帧 / 0.00%** | **零掉帧** |
| **开协同后 P95 放大** | — | **1.00×**（P50 32.5 vs 31.9 ms） | 协同几乎零成本 |
| 文档导航 → 正文可编辑 | — | 417 ms（10 万字文档） | 含首屏脚本与接口 |

**「丝滑」在这里的定义**：在 10 万字文档里连续打字，
不出现任何一帧超过 33.4 ms（掉一帧），且按键到绘制的额外开销 ≤ 5 ms。
当前**两个指标都满足**。

## 二、击键延迟（`rte-typing-latency.mjs`）

### 口径

```
keydown → requestAnimationFrame × 2 → setTimeout(0)
```

即「按键到下一次绘制真正完成」。每档 400 个样本（40 次 × 10 字符，字符间隔 60 ms）。

### 数据

| 场景 | 平均 | P50 | P95 | 最大 |
| :--- | ---: | ---: | ---: | ---: |
| 探针基线（普通 `<textarea>`） | 20.2 ms | 21.6 ms | 31.8 ms | 35.2 ms |
| 编辑器·短文档（13 字） | 21.1 ms | 21.8 ms | 35.1 ms | 37.6 ms |
| 编辑器·长文档（80,292 字） | 23.4 ms | 24.4 ms | 36.5 ms | 43.6 ms |

### 为什么要测基线

探针本身要等两帧 + 一个宏任务，天然带 ~21 ms 的固定开销。
**不扣掉它，报告的数字就是自欺欺人。**
基线用同一个探针挂在普通 `<textarea>` 上测，两次跑分别是 P50 21.6 / 20.2 ms
（同一台机器的抖动量级）。

### 扣掉基线后

- 短文档：P50 **+0.2 ms**，P95 **+3.3 ms**
- 长文档：P50 **+2.8 ms**，P95 **+4.7 ms**

### 为什么长文档几乎不放大

这不是运气，是这一系列改造的直接结果：

- `extensions/rteTypingFastPath.ts` 提供了 `transactionsAreInlineOnly()` /
  `structuralAppendBlocked()` / `inlineMaintenanceSkipped()` 三个判定；
- **全部 10 个 `appendTransaction` 插件**都已接入（`blockIdentity` / `columns` /
  `crossRef` / `footnote` / `tocBlock` / `rteTableCells` / `rteCaptionNumber` /
  `rteImage` / `imageGroup` / `echartsBlock`）；
- 所以普通击键不会触发整篇扫描，只平移已有装饰。

## 三、掉帧（`rte-frame-jank.mjs`）

### 口径

打字期间用 rAF 连续采样帧间隔，统计超预算帧占比。
打字时长 12 秒，字符间隔 30 ms（模拟持续输入）。

### 数据

| 场景 | 帧样本 | P50 | P95 | P99 | 最大 | > 16.7 ms | **> 33.4 ms** |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 短文档（4 字） | 774 | 16.70 ms | 16.70 ms | 16.80 ms | 16.80 ms | 34.63% | **0.00%** |
| 长文档（105,492 字） | 768 | 16.70 ms | 16.80 ms | 16.80 ms | 16.80 ms | 32.16% | **0.00%** |

> [!NOTE]
> 「超 16.7 ms」那 30% 不是掉帧 —— 那是 16.70 ms 与 16.7 ms 的浮点边界抖动
> （显示器刷新率正好是 60 Hz，帧间隔理论值就是 16.667 ms）。
> **真正的掉帧阈值是 33.4 ms（丢一帧）**，两个场景都是 **0 帧**。

## 四、协同模式（`rte-collab-latency.mjs`）

### 为什么单独测

协同开启后，正文由 Yjs 接管，撤销也改由 `Collaboration` 负责
（`StarterKit` 的 UndoRedo 同时开会冲突，所以关掉）。
**输入路径完全换了一条**，必须单独量。

### 数据（7.6 万字文档，打字 10 秒）

| 场景 | 击键 P50 | 击键 P95 | 帧间隔 P50 | 帧间隔 P95 | 掉帧 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 协同关闭 | 31.9 ms | 48.5 ms | 16.70 ms | 16.80 ms | 0 (0.00%) |
| 协同开启（已确认按钮切成「退出协同编辑」） | 32.5 ms | 48.6 ms | 16.70 ms | 16.70 ms | 0 (0.00%) |

**P95 放大 1.00×** —— 开协同对本地输入延迟**几乎没有影响**。

### 一个方法论坑

第一次跑这组数据时，两档差异很大（P50 32.0 vs 45.9 ms），
看起来像「协同让输入变慢 43%」。追下去发现是**协同根本没开**：
`mm-kb-collab-default-on=1` 只预选偏好，真正的 `startLiveCollab()` 只在
用户点按钮时才调用。加上点击动作后，两档几乎一样。

**教训**：性能对比必须先确认「被测的那个状态真的生效了」，
否则量的是两次不同的配置。

## 五、文档打开耗时

10 万字文档，`vite preview` 生产包：

```
navigation.domContentLoaded  41 ms
navigation.load             194 ms
导航 → .ProseMirror 出现     417 ms
```

关键资源时序：

```
  40 →  101 ms   397,804 B   KnowledgeView-*.js
  40 →   74 ms     1,654 B   knowledge_v6-*.js
 203 →  286 ms   460,737 B   RichTextEditor-*.js     ← 编辑器脚本
 204 →  227 ms    57,738 B   RichTextEditor-*.css
 202 →  209 ms       572 B   <documentId>             ← 文档正文接口
```

编辑器 chunk 的传输字节 **460,737 B（450 kB）**。
katex 与代码高亮语言包**不在首屏**（用到才下）。

## 六、这些数字的边界

- **headless Chrome**，不是真实用户的显示器。绝对值只能作横向对比。
- 本机 CPU / 内存没有记录为基线，换一台机器数字会变，**可比的是相对关系**
  （长文档 vs 短文档）。
- 打字用 `page.keyboard.type` 带 60 ms / 30 ms 间隔，比真人快，
  意味着**每帧都有输入**，是对编辑器更苛刻的负载。
- **协同只测了单客户端**（开了协同但没有第二个真实客户端连上来）。
  多人同时编辑时的远端更新合并开销**没有测**。
- **没有测**：移动端触控、组字（中文输入法候选词上屏）路径的逐帧延迟。
  组字路径有专门的门控（`RteCompositionGate`），但**没有量化数据**。

## 七、相关文档

- `docs/rte-lazy-load-20261215.md` —— 首屏瘦身（katex / 语言包懒加载）
- `docs/rte-perf-observability.md` —— 帧率预算 / 打开耗时 / 保存指标的采集能力
- `docs/kb-rte-optimization-checklist-v6.md` —— 优化清单 v6
