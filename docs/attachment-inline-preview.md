# 附件面板：右侧区域内嵌预览（取消打开即最大化）

> 结论：知识库目录树里点开文件节点后，**不再自动弹全屏预览层**。
> 预览在右侧面板区域内完成；「最大化预览」降级为**用户显式点击**才触发的操作。

## 1. 问题

改前 `AttachmentPanel.vue` 有一个 `immediate: true` 的 watch：

```ts
watch(
  () => props.node.id,
  () => {
    // 换节点时重新最大化预览：文件节点的默认交互就是「点开即全屏预览」。
    previewOpen.value = true
  },
  { immediate: true },
)
```

后果：

- 左侧目录树点一下文件节点 → 右侧立刻被全屏层盖住，**左侧目录树被遮住**，无法继续浏览别的节点；
- 全屏层是 `position: fixed; inset: 0`，属于**页面级**浮层，语义上等于「跳出右侧面板」，
  与「在右侧看看这个文件」的意图不符；
- 右侧面板内其实**已经有**内嵌预览区（`.kn-att__thumb`），但它只覆盖了
  图片 / Office / Markdown 三类，PDF 与纯文本会掉进 fallback，用户看到的
  只有「点击『最大化预览』查看内容」——于是「必须最大化」反而成了唯一出路。

## 2. 改动

文件：`pros/web/src/components/knowledge/AttachmentPanel.vue`

1. **删掉自动最大化的 watch**，并在换节点时显式 `previewOpen = false`（收回全屏层，回到内嵌预览）。
2. **补齐内嵌预览的类型覆盖**，右侧区域内直接可看：
   - `pdf` → `<iframe class="kn-att__frame kn-att__frame--thumb">`（复用已取到的 blob 地址）
   - `text`（非 Markdown）→ `<pre class="kn-att__text kn-att__text--thumb">`
   - `image` → 补 `loading` / `error` 两个中间态文案，不再只有「ready」才出图
3. **撑满逻辑**：`officeKind` 的硬编码判断换成 `thumbFill` 计算属性
   （Office / PDF / 文本三类都算），统一走 `.kn-att__thumb--fill`。
4. **fallback 文案**：`点击「最大化预览」查看内容` → `该格式暂不支持在线预览，可下载后查看。`，
   并补一个「下载文件」按钮——内嵌区自己就是完整出口，不再把用户往全屏层赶。
5. 头部「最大化预览」按钮保留，作为**显式**的放大操作（缩放、适应窗口等能力都在那一层）。

测试：`pros/web/src/components/knowledge/AttachmentPanel.test.ts`

- 改：图片用例断言 `.kn-att__overlay` **不存在**，内嵌区有 `img`；
- 改：Markdown 用例改断言内嵌区 `.kn-att__thumb-md-body`；源码视图切换挪到「点最大化后」的独立用例；
- 新增：「点『最大化预览』按钮才弹出全屏预览层」；
- 新增：PDF 在右侧区域内用 `iframe` 内嵌预览；
- 新增：纯文本文件在右侧区域内 `<pre>` 内嵌显示。

## 3. 验证

浏览器活体（Playwright + 系统 Chrome headless，项目 `dc81685b…`，知识库 `f91e7a4c…`）：

- 图片节点 `01.png`：`overlay = false`；`.kn-att__thumb` box `{x:280, y:220, w:1160, h:680}`，
  内嵌 `img` box `{x:647, y:236, w:426, h:648}`，`src = blob:http://localhost:5173/…`；
- Office 节点 `…真千金回府…docx`：`overlay = false`；`.kn-att__thumb` 带 `kn-att__thumb--fill`
  （撑满右侧高度，`bodyScroll = {scrollHeight:680, clientHeight:680}`），内嵌 `iframe` 存在；
- 点「最大化预览」后：`overlay = true`，box `{x:280, y:49, w:1160, h:851}`。

截图：`/tmp/att-inline-image.png`、`/tmp/att-inline-office.png`、`/tmp/att-maximized.png`

门禁：

- `cd pros/web && npx vitest run` → 401 文件 / 2936 通过 / 1 跳过 / 0 失败
  （输出末尾的 `Errors 1 error` 是 `rteImageDrag` 定时器在测试环境销毁后的既有噪声，与本次改动无关）；
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error；
- 后端本轮未改动，未重跑后端门禁。

## 4. 遗留 / 风险

- 视频 / 音频附件仍走 fallback（下载），没有做内联播放器；
- 内嵌 PDF 用的是浏览器内置阅读器，**不支持翻页控件**，需要翻页请点「最大化预览」；
- 内嵌 Office 的 `iframe` 同样是浏览器 PDF 阅读器，缩放 / 翻页在最大化层更顺手；
- 移动端窄屏下右侧区域本身很窄，内嵌 PDF 体验会明显下降（未做移动端专项适配）。
