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
