# 清单 v6 落地记录：#41 筛选器状态持久化、#81 字数统计 Worker、#83 图片压缩 Worker、#94 契约测试、#96 一键回滚

## 结论

- **#41** 目录树的筛选器组合（类型过滤 / 排序 / 无摘要 / 钉住）现在按
  「项目 + 知识库」分桶持久化，刷新或重新进入按上次状态恢复。
- **#81** 字数统计的中英分计从主线程挪到 Worker：主线程只做一次 `getText()`，
  正则与分词在 Worker 里跑；Worker 不可用时自动回落同步计算，口径一致。
- **#83** 素材库上传前的图片压缩挪到 Worker（createImageBitmap + OffscreenCanvas），
  主线程不再做 canvas 编码；不支持的环境回落原主线程实现。
- **#94** 前后端接口契约测试：后端路由注册与前端调用路径逐条比对，路径漂移即红。
- **#96** `scripts/deploy-prod.sh --rollback` 一键回滚到服务器上最近一次备份并自检。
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

### #83 图片压缩 Worker

- 新增 `pros/web/src/utils/rteImageCompress.ts`：`computeScaledSize`（纯函数）+ `compressImageFileFast`
  （Worker 优先，失败或不支持时回落 `rteWave21.compressImageFile`）。
- 新增 `pros/web/src/utils/imageCompress.worker.ts`：createImageBitmap → OffscreenCanvas →
  convertToBlob → base64 dataURL。
- `pros/web/src/components/rte/composables/useMediaLibrary.ts:344` 改用 `compressImageFileFast`。
- 单测 `pros/web/src/utils/rteImageCompress.test.ts`（3 例尺寸换算）。
- 活体（浏览器内动态 import 调真实压缩）：1200×900 PNG → **600×450**，
  dataURL 前缀 `data:image/png;base64,`，耗时 125ms；
  页面捕获到 worker `…/src/utils/imageCompress.worker.ts?worker_file&type=module`，控制台错误 0。

### #94 契约测试

- 新增 `pros/web/src/api/apiContract.test.ts`：
  - 后端：解析 `pros/api/cmd/server/main.go` 的 `h.Group("前缀")` 与 `x.METHOD("路径")`，
    还原 260 条完整路由；
  - 前端：扫描 `src/api/*.ts` 里 `apiRequest / httpGet / httpPost …` 的第一个参数，
    按括号配对解析嵌套模板（`${qs ? `?${qs}` : ''}` 这类查询串变量整体丢弃）；
  - 断言前端用到的 170+ 个路径在后端都有注册。
- 反向验证：把后端 `/knowledge/tree` 改成 `/knowledge/tree-x` 后，测试立即报
  `knowledge.ts: /projects/{}/knowledge/tree`；改回即绿（另加一条合成漂移的反向用例）。

### #96 一键回滚

- `scripts/deploy-prod.sh` 新增 `--rollback`：
  - 取服务器上最新的 `web.bak.*` 与 `metamatrix-api.bak.*`，换回并 `./api.sh restart`；
  - 回滚前的当前版本另存为 `web.failed.<时间戳>` / `metamatrix-api.failed.<时间戳>`，可再切回来；
  - 回滚后同样做 `/health` 与各域名 `/api/health` 自检。
- 实测（服务器 `/tmp/mm-rb-test` 影子目录，未碰生产目录）：
  前端目录成功从 `web` 换回 `web.bak.20260101-000000`，当前版本存为 `web.failed.20261206-222112`。

## 遗留

- 筛选状态只存浏览器本地，未跨设备同步（对应 v6 #43）。
- Worker 结果异步回来，面板上的「行数 / 汉字 / 英文词」比打开面板晚一个事件循环；
  首屏用同步值兜底，不出现空白。
- 段落 / 标题计数仍在主线程遍历文档树（开销小），真正的大头（正则分词）已移出。
- #82 块级流式渲染、#83 图片处理 Worker 尚未做，风险最高的一批仍待落地。

