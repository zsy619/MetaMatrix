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

## 遗留（第二批）

- 筛选状态只存浏览器本地，未跨设备同步（对应 v6 #43）。
- Worker 结果异步回来，面板上的「行数 / 汉字 / 英文词」比打开面板晚一个事件循环；
  首屏用同步值兜底，不出现空白。
- 段落 / 标题计数仍在主线程遍历文档树（开销小），真正的大头（正则分词）已移出。
- #82 超长文档分片挂载已接到编辑器（见清单 v6）。#83 图片压缩 Worker 已落地。

---

## 第三批：#86 关键路径指标看板

### 改动

- 新增 `pros/web/src/utils/rtePerfSession.ts`：
  `startPerfSession()`（一次文档打开 = 一个会话）、`markPerfStage(stage)`（首屏 / 可编辑 /
  协同就绪，重复打点以首次为准）、`perfSessionSnapshot()`、`subscribePerfSession(fn)`。
  计时与保存计数仍复用 `rtePerfMetrics.ts`，不重复造采集层。
- 新增 `pros/web/src/components/knowledge/DocPerfPanel.vue`：
  右下角悬浮 chip「指标」，展开为 12px 圆角浮层，六行：
  首屏可见 / 可编辑 / 协同就绪 / 保存次数 / 保存失败 / 版本冲突。
  令牌全部取 `--tg-*`；右偏移由宿主给 `--doc-perf-right`，
  `DocView.vue` 的 `.doc-view__body` 设为 `316px`（让开 300px 大纲侧栏），
  聚焦模式（`.is-focus`）回落 `18px`；`bottom: 130px` 让开正文底部常驻的页面设置条。
- `pros/web/src/components/RichTextEditor.vue`：`defineEmits` 增加 `ready`，
  在 `editorReady` 变为 true 时广播（编辑器实例已可编辑）。
- `pros/web/src/components/knowledge/DocView.vue`：
  `load()` 开头 `startPerfSession()` + `resetSaveMetrics()`（切文档不串数据），
  `finally` 里 `await nextTick()` 后打 `firstPaint`；模板 `@ready` 打 `editable`；
  协同 `onHello` 回调打 `collabReady`；面板挂在 `.doc-view__body` 内。

### 测试

- `pros/web/src/utils/rtePerfSession.test.ts`（4 例）：打点可见、重复打点以首次为准、
  订阅 / 退订、保存计数。
- `pros/web/src/components/knowledge/DocPerfPanel.test.ts`（1 例）：默认收起，
  展开后三段耗时与保存计数可见，未打点阶段显示占位符。

### 活体验证（Playwright + 系统 Chrome，项目 `dc81685b-…` 文档 `0ba9737b-…`）

- 指标 chip 文案「指标」，展开面板 `box {x:916, y:573, w:208, h:198}`；
- 面板行实测：`首屏可见 77 ms` / `可编辑 427 ms` / `协同就绪 —`（未开协同）/
  `保存次数 0` / `保存失败 0` / `版本冲突 0`；
- 面板落在正文纸张与右侧大纲之间的空档（x 916~1124），不遮挡大纲条目与底部设置条；
- 页面控制台错误 0 条。截图：`/tmp/v6-perf-panel.png`。

### 门禁

- `cd pros/web && npx vitest run` → 423 文件 / 3049 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- `cd pros/api && go build ./... && go test ./internal/service/...` → ok（本轮后端无改动）。

## 遗留（第三批）

- 指标只在本地内存，刷新即清零；要跨会话留存需落库或写 localStorage（下一批 #84 / #98）。
- 「协同就绪」只有开启协同编辑才有值，单人编辑时恒为占位符。
- 面板当前面向开发排障，未做「谁可见」的控制（生产对所有用户可见），
  后续应接到权限或环境开关（对应 #97 特性开关审计）。

---

## 第四批：#42 目录树 typeahead 定位

### 改动

- 新增 `pros/web/src/utils/knowledgeTreeTypeahead.ts`：
  `matchTypeaheadNodes`（标题 / 别名 / 拼音匹配，回收站节点排除，限 50 条）、
  `ancestorIdsOf`（自根到父的祖先链）、`moveTypeaheadIndex`（↑↓ 循环）。
- `pros/web/src/components/knowledge/KnowledgeTree.vue`：
  - `typeaheadMatches` 由**当前已加载的树** + 搜索词实时算出，与服务端全文检索结果互补；
  - 搜索框 ↑↓ 切换命中、回车定位（复用既有 `revealInTree`：展开祖先 → 选中 → 滚动到可视区）；
  - 关键词变化时自动定位第一条命中；
  - 命中行加 `.is-typeahead-hit`（淡黄描边），当前项加 `.is-typeahead-active`（品牌蓝底 + 描边）；
  - 搜索框下方提示「树内命中 N 个 · ↑↓ 切换 · 回车定位」；
  - 树内无命中但服务端检索有结果时，回车打开第一条检索结果。

### 测试

- `pros/web/src/utils/knowledgeTreeTypeahead.test.ts`（5 例）：标题匹配（忽略大小写）、
  别名 / 拼音匹配、回收站排除与空查询、祖先链自根到父、上下键循环下标。

### 活体验证（Playwright + 系统 Chrome，知识库首页，项目 `dc81685b-…`）

- 输入「纪要」→ 提示条「树内命中 2 个 · ↑↓ 切换 · 回车定位」，
  树内 `.kn-tree__node.is-typeahead-hit` 命中 **2** 个；
- 按 ↓ → 激活项从 `18fc9eef-…` 切到 `dd30e901-…`（标题均为「会议纪要」）；
- 按回车 → 目标节点滚入视口，`getBoundingClientRect().top = 662`，`inViewport = true`；
- 页面控制台错误 0 条。截图：`/tmp/v6-tree-typeahead.png`。

### 门禁

- `cd pros/web && npx vitest run` → 424 文件 / 3054 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- 后端本轮无改动。

### 遗留

- typeahead 只匹配**当前已加载**的树节点，未加载的兄弟空间不会命中
  （服务端检索结果仍在下方列表，两者并存）。
- 定位会展开并**持久化**祖先折叠状态（与「折叠状态记忆」一致），
  用户只想临时查看时无法避免折叠状态变化。


---

## 第五批：#1 命令注册表模块化

### 改动

- 新增 `pros/web/src/utils/rteCommandRegistry.ts`：
  - `RteCommandDefinition` 声明式定义（id / 标题 / 分组 / 键位 / 关键词 / 作用域 / 是否可绑键）；
  - `EDITOR_COMMAND_DEFS`（17 条编辑与插入命令）与 `TABLE_COMMAND_DEFS`（12 条表格命令：
    插入表格、上下插入行、删除行、左右插入列、删除列、删除表格、合并 / 拆分单元格、切换表头行 / 列）；
  - `definitionsForScope(scope)`：按 `document` / `canvas` / `sheet` 筛宿主能用的命令；
  - `findDuplicateIds` / `findShortcutConflicts`：注册表自检（id 唯一、默认键位不冲突）；
  - `runChainCommand`：统一走 `editor.chain().X().run()`（TipTap v3 语义），命令缺失或抛错返回 false。
- `pros/web/src/utils/rteCommandBus.ts`：分组新增「表格」，`RteCommand` 增加 `bindable`。
- `pros/web/src/components/rte/composables/useRteCommandLayer.ts`：
  命令表改为「本地命令（命令面板 / 快捷键 / 多段选择）+ 注册表命令」，
  `useRteCommandLayer(editor, scope)` 支持作用域；快捷键面板纳入「可绑但无默认键位」的命令。
- `pros/web/src/components/rte/RteCommandPalette.vue`：分组顺序加「表格」。
- `pros/web/src/components/RichTextEditor.vue`：新增 `commandScope` 属性并透传给命令层。

### 测试

- 新增 `pros/web/src/utils/rteCommandRegistry.test.ts`（7 例）：id 不重复、默认键位不冲突、
  按宿主筛选、表格命令覆盖度、chain 执行路径、命令缺失 / 抛错兜底、元数据保留。

### 活体验证（Playwright + 系统 Chrome，临时文档，已删除）

- 命令面板共 **33** 条，分组顺序「编辑 / 插入 / **表格** / 工具」，
  表格组 12 条（含「合并单元格」「在下方插入行」）；
- 命令面板执行「插入表格」→ 表格 1 个、行 4、单元格 12；
- 「在下方插入行」→ 行 8→9、单元格 24→27；
- 「在右侧插入列」→ 行 9、单元格 27→32；
- 「删除当前行」→ 行 9→7、单元格 32→24；
- 快捷键面板可打开且列出「合并单元格」等可自绑键位的表格命令；
- 页面控制台错误 0 条。截图：`/tmp/v6-reg-palette.png`、`/tmp/v6-reg-shortcuts.png`、`/tmp/v6-reg-tables.png`。

### 门禁

- `cd pros/web && npx vitest run` → 425 文件 / 3061 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- 后端本轮无改动。

### 遗留（第五批）

- 画布 / 多维表格宿主目前只是**具备**作用域接线（`commandScope` 属性），
  画布侧还没有自己的命令面板入口，暂未接入。
- 表格命令默认键位只有「插入表格 ⌘⌥T」，其余留给用户在快捷键面板自绑。
- 注册表自检目前是单测，尚未接入 CI 独立任务。

---

## 第六批：#91 黄金回归用例 + #92 视觉回归截图

### 改动（#91 黄金回归）

- 新增 `pros/web/scripts/golden/runner.mjs`：
  - 用例是 JSON（`scripts/golden/scenarios/*.json`），**步骤与断言分离**；
  - 动作：`click` / `clickText` / `type` / `fill` / `press` / `hover` / `wait` / `waitFor` / `scroll`；
  - 断言：`exists` / `notExists` / `count` / `textContains` / `textEquals` / `attr` / `css` / `inViewport`；
  - 临时文档：setup 里写 `createTempDoc` 时自动建临时文档、跑完自动删（不污染真实文档）；
  - 失败时打印 `FAIL 用例 · 断言 · 详情`，并对页面异常（pageerror）单独判失败；
  - 依赖零新增：复用既有 `playwright-core`。
- 新增 `pros/web/scripts/golden/recorder.mjs`：在真实页面上操作一遍，
  把点击 / 输入 / 按键记成场景 JSON 骨架（控制台输出，可直接重定向成用例文件）。
- 用例：`scripts/golden/scenarios/rte-basic.json`（临时文档里输入 + 全选加粗 + 断言 strong）、
  `scripts/golden/scenarios/kb-tree-typeahead.json`（目录树 typeahead 命中数与激活项）。
- npm：`npm run test:golden` / `npm run test:golden:record`。

### 改动（#92 视觉回归）

- 新增 `pros/web/scripts/visual/visual-regression.mjs`：
  - 页面清单在 `scripts/visual/pages.json`（登录页 / 知识库首页 / 项目列表，固定 1440×900 断点）；
  - 截图取 SHA-256 与 `scripts/visual/baselines/*.jpg` 比对：
    基线缺失 → 记 `NEW` 并写入基线；哈希不同 → 记 `DIFF`、保存新图并以非 0 退出；
    `--update` 刷新基线；
  - 用 JPEG（质量 82）而不是 PNG：页面以渐变为主，PNG 单张 500KB，JPEG 体积约为其 1/3。
- npm：`npm run test:visual` / `npm run test:visual:update`。

### 验证

- 黄金用例：`node scripts/golden/runner.mjs` → 通过 5、失败 0
  （`文档加粗与撤销` 3 条断言全过；`目录树 typeahead 定位` 3 条断言全过）。
- 视觉回归：首次 `NEW 3`（建立基线），第二次 `SAME 3`，
  基线体积 24KB / 49KB / 168KB，产物在 `/tmp/visual/`。
- 临时文档已自动删除（脚本收尾清理）。

### 门禁

- 本批只新增 e2e 脚本与文档，**未改动运行时代码**：
  `cd pros/web && npx vitest run` → 425 文件 / 3061 通过 / 1 跳过 / 0 失败（与上一批一致）；
  `npx vue-tsc -b --pretty false` → 0 error。

### 遗留（第六批）

- 黄金用例目前只有 2 条，且需要本地 dev server + 令牌才能跑，**未接入 CI**；
  CI 里跑要额外起 Vite 与后端，暂按「本地/CI 手动触发」定位。
- 视觉回归基线与渲染环境强相关（字体、缩放、GPU），换机器会全量 DIFF；
  当前只适合「同一台机器上防回归」，跨环境稳定性未验证。
- 录制器只录点击 / 输入 / 按键，不录拖拽、菜单选择与滚动；断言需人工补。

---

## 第七批：#93 覆盖率门禁

### 改动

- 新增依赖 `@vitest/coverage-v8@3.2.7`（devDependencies）。
- 新增 `pros/web/vitest.coverage.config.ts`：
  - 独立配置，**不影响主门禁** `npm test`（主门禁关心「有没有挂」，覆盖率门禁关心「有没有测试盲区」）；
  - 盯 10 个有单测的纯逻辑模块（命令注册表 / 命令总线 / 键位表 / 多段选择 / PM 安全取值 /
    外部内容守门员 / 块剪贴板 / 性能指标 / 性能会话 / 目录树 typeahead）；
  - 按文件设阈值：行 80%、语句 80%、函数 80%、分支 70%（`perFile: true`）；
  - 新增模块的流程写在配置注释里：先写测试 → 加进 `COVERED_FILES` → 按实际覆盖率定阈值。
- npm：`npm run test:coverage`；`coverage/` 已加入 `pros/web/.gitignore`。
- 补测试（把两处低于阈值的模块拉过线）：
  - `rteCommandRegistry.test.ts` 4→11 例：作用域过滤（含自定义 scopes）、重复 id、键位冲突、无 run 的定义；
  - `rteBlockClipboard.test.ts` 13→15 例：写剪贴板失败返回 false、从选区收集顶层块、非 HTML 文本包段落。

### 验证

- `npm run test:coverage` → 425 文件 / 3068 通过 / 1 跳过 / 0 失败；
  覆盖率：**行 96.01%、语句 96.01%、分支 88.26%、函数 94.17%**，阈值全过。
- 反向验证：把阈值临时提到 99% 立即报错
  （`ERROR: Coverage for lines (7.09%) does not meet global threshold (99%)`），门禁确实生效。

### 门禁

- `cd pros/web && npx vitest run` → 425 文件 / 3068 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- 后端本轮无改动。

### 遗留（第七批）

- 覆盖率只覆盖 10 个纯逻辑模块，组件与页面层（`src/components/**`）没有纳入，
  因为组件测试需要 happy-dom 且大部分依赖真实浏览器环境。
- 门禁目前是**手动执行**（`npm run test:coverage`），CI 里尚未加独立 job。
- `@vitest/coverage-v8` 由 npm 安装（registry 直连可用），离线环境需预置缓存。

---

## 第八批：#82 超长文档分片挂载

### 改动

- 新增 `pros/web/src/utils/rteLongDoc.ts`（纯逻辑，7 条单测）
  - `LONG_DOC_BLOCK_THRESHOLD = 1500`：顶层块超过这个数才启用分片，普通文档完全不受影响；
  - `LONG_DOC_CHUNK_BLOCKS = 120`：单片最多 120 个顶层块；
  - `splitTopLevelHtml(html)`：只切**顶层块**，段落 / 标题 / 表格 / 列表各成一片，
    列表内部的 `<li>` 不会被切开（否则 HTML 结构会坏）；顶层注释直接跳过；
  - `chunkTopLevelHtml(html, chunkSize)` / `countTopLevelBlocks(html)` / `needsChunkedHydration(html)`。
- `pros/web/src/components/RichTextEditor.vue`
  - `initialEditorContent()`：首片随初始内容交给编辑器，其余片进待挂载队列；
    **协同文档（`props.collabDocument`）不参与分片**，全文由 Y.Doc 持有；
  - `appendHydrationChunk()`：用 ProseMirror `parseSlice` + `tr.insert(doc.content.size, …)` 追加，
    事务带 `setMeta('addToHistory', false)` —— 追加内容不进撤销历史，
    用户按 ⌘Z 不会把正文撤没；
  - `scheduleHydrationStep()`：优先 `requestIdleCallback`（超时 200ms），不可用时回落 `setTimeout`；
  - 挂载期间：**不可编辑**（`setEditable(false)`）、**不向外发 HTML**（`scheduleHtmlEmit.flush` 直接 return）、
    **不接受外部 `setContent`**（`props.modelValue` watch 在 `hydrating` 期间直接 return）；
  - 挂完补尾段、把完整正文一次性交回宿主（`emit('update:modelValue')`）、恢复可编辑；
  - 追加失败（结构不兼容等）时**回退整篇 `setContent`** —— 宁可慢，也不能丢正文；
  - 模板新增 `.rte-boot` 进度提示：「正在载入长文档 2/14」。

### 验证

浏览器实测（Playwright + 系统 Chrome headless，临时文档 1600 段，测完已删除）：

- 挂载过程：133ms 时编辑器 0 块 → 772ms 时 240 块（提示「正在载入长文档 2/14」，`contenteditable=false`）
  → 894ms 时 1080 块（9/14）→ 1016ms 时 1600 块（`contenteditable=true`）；
- 撤销安全：挂载完成后按 ⌘Z，块数保持 1600（追加内容不在撤销历史里）；
  打字 `ZZTEST` 后按 ⌘Z 只撤销这一次输入，块数仍是 1600；
- 服务端内容完整：挂载完成后自动保存的正文 1600 段（`<p` 计数 1600，`saveVersion=5`），
  **没有出现半截正文被写进库**；
- 控制台无 pageerror。

### 门禁

- `cd pros/web && npx vitest run` → 426 文件 / 3075 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。
- `cd pros/api && go build ./... && go test ./internal/...` → 全绿（本批前端改动，后端无改动）。

### 遗留（第八批）

- 分片只在**顶层块**维度切，块内超长内容（一张大图、一个巨型表格）仍会在首片里一次性解析；
  要彻底解决需要块内再分片（块级懒加载），本批未做。
- 阈值 1500 / 单片 120 是经验值，未做线上数据驱动的调优。
- 挂载期间的进度只在编辑器内部提示，宿主（`DocView`）没有接 `hydration` 事件做全局进度条。
- 未在真实「十万字」文档（>10 万段）上压测，只在 1600 段规模验证。
