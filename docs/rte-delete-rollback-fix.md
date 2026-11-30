# 富文本「全选删除后内容立刻回来」的根因与修复

- 范围：`pros/web`（Vue3 + Tiptap 3 + ProseMirror）
- 对象：知识库文档编辑器（`DocView.vue` → `RichTextEditor.vue`）正文区
- 现象：编辑器里「全选 + 删除」后，正文被清空约 10ms，随即**原样恢复**成删除前的内容；
  继续操作、保存、重新加载，旧内容都还在。

---

## 1. 复现（Playwright headless + 系统 Chrome）

    文档：临时文档（标题「ZZ-RTE验收临时文档」）
    动作：点击正文 → Meta+A → Backspace
    修订前：t=664ms 正文清空（innerText 长度 22 → 1）
            t=675ms 正文完全恢复（长度 1 → 30），恢复内容与删除前逐字一致
    pageerror：RangeError: Position 14 outside of fragment (<paragraph>)

浏览器控制台在删除瞬间抛出两条 `RangeError`，栈顶同为
`applyBlockIdentities (src/extensions/blockIdentity.ts)` → `Plugin.appendTransaction`。

## 2. 根因

1. 用户删除 → ProseMirror 生成「整篇删空」的事务。
2. `blockIdentity` 插件的 `appendTransaction` 调 `applyBlockIdentities(tr, oldState.doc)`，
   其中用 `tr.mapping.map(pos)` 把旧文档的块位置映射到新文档，再 `tr.doc.nodeAt(mapped)` 取节点。
3. 删空后新文档只剩一个空段落（`content.size = 2`），映射后的旧位置（如 14）**越界**，
   `nodeAt` 抛 `RangeError: Position 14 outside of fragment`。
4. ProseMirror 的 `applyTransaction` 不会吞掉插件异常——异常直接冒泡，
   **整笔用户事务被丢弃**，编辑器状态保持删除前的样子。
5. 浏览器原生 contenteditable 先把 DOM 清空，DOM 观察器随后读回 DOM，
   ProseMirror 按旧状态重绘 → 用户看到「内容立刻回来了」。

一句话：**插件越界取节点抛错 → 用户事务被整笔回滚**，而不是保存/协同把它写回来的。
（协同 `collabDocument` 在该场景为 null，与协同无关；也没有任何网络请求参与回填。）

## 3. 修复

### 3.1 越界取节点不再抛异常

新增 `pros/web/src/utils/rtePmSafe.ts`：

- `nodeAtSafe(doc, pos)`：位置非整数 / 越界 / `nodeAt` 抛错，一律返回 `null`。
- `resolveSafe(doc, pos)`：同上，返回 `null`。

改造点：

- `src/extensions/blockIdentity.ts`：`collectIdentityNodes` 用 `resolveSafe`；
  `applyBlockIdentities` 里两处 `tr.doc.nodeAt(...)`（映射后位置、待改节点位置）改用 `nodeAtSafe`。
- `src/extensions/columns.ts`：分栏比例回写的 `tr.doc.nodeAt(mapped)` → `nodeAtSafe`。
- `src/extensions/rteImage.ts`：图片尺寸回写的两处 `tr.doc.nodeAt(mapped)` → `nodeAtSafe`。

### 3.2 插件异常不再吞掉用户编辑

- `blockIdentity` 的 `appendTransaction` / `view` / `ensureBlockIdentities` 全部包 try/catch：
  出错只放弃「补 ID」这一轮派生维护，用户事务照常落地。
- 新增 `installTransactionFallback()`（`src/utils/rtePmSafe.ts`）：
  给 `EditorState.prototype.applyTransaction` 包一层，任何插件再抛错时
  退化为「只应用根事务」，**保证用户的输入 / 删除永不丢失**，同时 `console.error` 留痕。
  在 `useRteExtensions.ts` 的 `onCreate` 里安装一次。

## 4. 验证

### 4.1 单元测试

- `src/extensions/blockIdentity.test.ts`：新增「删除正文不能被回滚」2 例
  （整篇删空后 `doc.textContent === ''`；删中间一段后剩余块 ID 不变）。
- `src/utils/rtePmSafe.test.ts`（新增）：越界取节点返回 `null`；
  装一个「必抛异常」的插件后删除正文，事务仍然落地。
  反向验证：临时禁用 `installTransactionFallback` → 该用例立即失败。

    npx vitest run src/utils/rtePmSafe.test.ts src/extensions/blockIdentity.test.ts
    ✓ src/utils/rtePmSafe.test.ts (3 tests)
    ✓ src/extensions/blockIdentity.test.ts (14 tests)

### 4.2 浏览器实测（Playwright headless）

    修订后：删除前 innerText 有效长度 29 / 5 个子块
            Meta+A + Backspace 后 → 长度 0 / 1 个子块（<p class="is-empty">）
            1.5s 后仍为 0，未回弹；pageerrors 为空
            继续输入「删除后重新输入」→ 正常，data-block-id 自动补齐
            刷新页面 → 内容保持（已落库）

    截图：/tmp/rte_accept_before.png、/tmp/rte_accept_after.png

### 4.3 门禁

    cd pros/api && go build ./... && go test ./internal/service/...   → ok
    cd pros/web && npx vitest run        → 302 passed / 1 failed（rteRevisions 时区用例，改动前后一致）
    cd pros/web && npx vue-tsc -b --pretty false → 52 errors（与基线逐条一致，无新增）

## 5. 遗留与建议

- `rteRevisions.test.ts` 的失败是时区相关（期望 UTC 07:05、实际按本地 +08 得 15:05），与本次改动无关。
- 其余 `mapping.map` + `nodeAt` 组合（`tabsBlock` / `imageGroupOps` / `rteImageDrag`）只在
  拖拽 / 分页命令里触发，暂未发现删空场景的复现路径，但建议后续统一改用 `nodeAtSafe`。

---

## 6. 第二轮：把「删了立刻恢复」做成类级根治

用户反馈「删除块中内容，立即又给恢复了」。排查结论：第 1 节那个根因覆盖**所有宿主**
（知识库文档、画布的每个可编辑块），修好后逐个画布实测均不再回弹；
但**还有第二条通道**，且上一轮的修复**从未进入构建产物**，两边叠加导致「看起来没修好」。

### 6.1 第二条通道：外部内容把旧快照写回编辑器

`RichTextEditor` / `RichTextItem` 都监听 `props.modelValue`，
收到与当前内容不同的 HTML 就整篇 `setContent`。
只要父级 / 服务端 / 协同把**更早的一份快照**送回来（例如服务端保存有延迟、
协同增量落后、画布状态被整篇替换），用户刚删掉的内容就会被旧快照覆盖 ——
表现同样是「删了立刻回来」，但与插件抛错无关。

修复：新增 `src/utils/rteExternalContent.ts`（外部内容守门员）

- 记住最近若干份**已经落地**的外部内容；
- 收到父级回声（刚 emit 出去的内容）→ 不动编辑器；
- 收到**已经落地过的旧快照** → 一律不写回（既防服务端落后，也防用户改过之后被覆盖）；
- 收到全新的外部内容 → 正常写回（版本恢复等合法路径不受影响，版本恢复走
  `useDocChrome` 的显式 `setContent`，不经过本守门员）。

### 6.2 剩下的 `mapping.map` + `nodeAt` 隐患收口

`tabsBlock` / `imageGroupOps` / `rteImageDrag` 里「映射旧位置后再取节点」的写法
统一改走 `nodeAtSafe`，避免同类越界抛错在别的命令路径复现。

### 6.3 兜底覆盖所有编辑器实例

事务兜底原先只在主编辑器 `onCreate` 里安装；`RichTextItem`（画布条目编辑器）
是独立实例，现在也装上：任何插件抛错都退化为「只应用根事务」，用户编辑永不丢失。

### 6.4 关键教训：修复必须进入构建产物

第一轮修复只落在工作区源码，**没有重建 `pros/output/web`**：

    修复提交时间   2026-11-30 10:40
    旧构建产物     2026-11-30 10:00   ← 不含修复

用旧产物（或服务器上更旧的产物）跑，症状与修复前一模一样。
本次已用干净 worktree（HEAD + 本次改动）重新执行 `pros/build.sh web`，
并确认产物里含 `shouldApply`（守门员）与事务兜底日志串。

### 6.5 验证

    画布块（STAR 四象限）：输入「QAZ」→ 删除 → 连续 6s 观察为空，未回弹
    文档编辑器：输入「ZZTEST」→ 自动保存 → 刷新页面 → 内容仍在（守门员没挡住正常回写）
    单测：rteExternalContent.test.ts（8）、rtePmSafe.test.ts（3）、blockIdentity.test.ts（14）全过
    门禁：npx vitest run → 305 passed / 1 failed（rteRevisions 时区用例，基线）
           npx vue-tsc -b --pretty false → 54 errors（全部在 rte 既有用例文件，本次改动文件 0 错）
