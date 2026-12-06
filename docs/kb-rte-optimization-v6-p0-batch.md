# 清单 v6 首批落地：#41 目录树筛选器状态持久化、#81 字数统计下沉 Worker

## 结论

- **#41** 目录树的筛选器组合（类型过滤 / 排序 / 无摘要 / 钉住）现在按
  「项目 + 知识库」分桶持久化，刷新或重新进入按上次状态恢复。
- **#81** 字数统计的中英分计从主线程挪到 Worker：主线程只做一次 `getText()`，
  正则与分词在 Worker 里跑；Worker 不可用时自动回落同步计算，口径一致。
- 清单本体落库：`docs/kb-rte-optimization-checklist-v6.md`（100 条，登记在 `docs/README.md`）。

## 变更

### #41 目录树筛选器状态持久化

- 新增 `pros/web/src/components/knowledge/treeFilters.ts`
  - `treeFilterStorageKey(projectId, spaceId?)`：与折叠状态同一分桶口径
    （`mm-kb-tree-filters-{projectId}-{spaceId}`）。
  - `parseTreeFilters` / `serializeTreeFilters`：非法 JSON、非法取值一律回落默认值，
    单项非法只纠正该项，不整体丢弃。
  - 类型过滤复用 `pros/web/src/utils/knowledgeTreeFilter.ts` 的 `KnowledgeTreeTypeFilter`，
    不另起一套枚举。
- `pros/web/src/components/knowledge/KnowledgeTree.vue`
  - 新增 `loadFilterState()` / `persistFilterState()`；
  - `[projectId, spaceId]` 监听里在 `load()` 之前读回筛选状态；
  - `watch([typeFilter, sortMode, onlyMissingSummary, onlyPinned])` 变化即落盘。
- 单测 `pros/web/src/components/knowledge/treeFilters.test.ts`（4 组：分桶 / 脏数据回落 /
  单项纠正 / 往返一致）。

### #81 字数统计下沉 Worker

- 新增 `pros/web/src/utils/rteWordStatsCount.ts`：纯函数 `countTextStats(raw)`
  （行数 / 汉字数 / 西文单词数），Worker 与主线程共用同一份口径。
- 新增 `pros/web/src/utils/wordStats.worker.ts`：接收 `{ text, paragraphs, headings }`，
  回 `{ lines, cjk, asciiWords, paragraphs, headings }`。
- 新增 `pros/web/src/utils/rteWordStatsClient.ts`：
  - Worker 不可用（SSR / 测试 / 老浏览器）时回落主线程同步计算；
  - 序号守卫：只认最后一次请求结果，长文档下旧结果不会覆盖新结果；
  - `dispose()` 终止 Worker。
- `pros/web/src/components/RichTextEditor.vue`
  - `docExtraStats` 由「每次事务同步全量重算」改为「段落 / 标题在主线程数，
    行数 / 汉字 / 西文词交给 Worker」，通过 `ed.on('update')` 触发；
  - 组件卸载时 `wordStatsClient.dispose()`。
- 单测 `pros/web/src/utils/rteWordStatsCount.test.ts`（5 例：纯计算口径 + 无 Worker 回落 + dispose 后可用）。

## 验证

浏览器活体（Playwright + 系统 Chrome headless，项目 `dc81685b-08e1-43a6-babc-04194025c1fd`，
知识库 `f91e7a4c-756d-41d1-bdf0-0c0231527b4a`）：

- 勾选「无摘要」「钉住」并把类型切到「文档」后落盘：
  `mm-kb-tree-filters-dc81685b-…-f91e7a4c-…`
  = `{"typeFilter":"doc","sortMode":"tree","onlyMissingSummary":true,"onlyPinned":true}`。
- 重新进入同一知识库后：类型选中项 `["文档"]`，复选框 `无摘要 ✓ / 钉住 ✓`，与离开前一致。
- 字数统计面板（文档 `0ba9737b-9e35-46f1-ae98-bed385dd20d1`）：
  概览「字数 24425 / 词数 21847 / 阅读 62 分钟」，明细「段落 346 / 行数 1563 / 标题数 47 /
  汉字 18728 / 英文词 3119 / 图片 0」，面板 box `{x:551,y:427,w:318,h:331}`。
- Worker 真实加载：页面捕获到 worker
  `http://localhost:5173/src/utils/wordStats.worker.ts?worker_file&type=module`。
- 控制台错误 0 条。截图：`/tmp/v6-tree-filters.png`、`/tmp/v6-wordstats.png`。

门禁：

- `cd pros/web && npx vitest run` → 418 文件 / 3038 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- 后端本轮无改动，未重新构建。

## 遗留

- 筛选状态只存浏览器本地，未跨设备同步（对应 v6 #43）。
- Worker 结果异步回来，面板上的「行数 / 汉字 / 英文词」比打开面板晚一个事件循环；
  首屏用同步值兜底，不出现空白。
- 段落 / 标题计数仍在主线程遍历文档树（开销小），真正的大头（正则分词）已移出。
- #82 块级流式渲染、#83 图片处理 Worker 尚未做，风险最高的一批仍待落地。

