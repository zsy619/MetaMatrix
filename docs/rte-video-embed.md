# 视频链接直接嵌入播放器

## 结论

在「插入链接」弹窗里粘贴视频播放页地址（哔哩哔哩 / YouTube / Vimeo / 腾讯视频 /
爱奇艺 / 优酷），编辑器会**当场识别**，并给出一条「嵌入播放器」的操作：
确认后插入的是可播放的视频组件，而不是一条只可点的文字链接。

- 识别与换算是**纯前端逻辑**，不联网、不改文档模型：`pros/web/src/utils/rteVideoEmbed.ts`。
- 播放器 iframe 复用既有的 `linkCard` 节点（`data-mode="iframe"`），
  新增 `data-embed-src` 区分「播放页地址」与「播放器地址」。

## 为什么不能直接嵌播放页

播放页地址（`https://www.bilibili.com/video/BVxxx`）带 `X-Frame-Options` /
`frame-ancestors`，浏览器会拒绝被 iframe 收录。必须换算成站点官方播放器地址：

| 站点 | 播放页 | 播放器地址 |
| --- | --- | --- |
| 哔哩哔哩 | `bilibili.com/video/BVxxx?p=2` | `player.bilibili.com/player.html?bvid=BVxxx&page=2` |
| YouTube | `youtube.com/watch?v=ID` / `youtu.be/ID` / `youtube.com/shorts/ID` | `www.youtube-nocookie.com/embed/ID` |
| Vimeo | `vimeo.com/123456` | `player.vimeo.com/video/123456` |
| 腾讯视频 | `v.qq.com/x/cover/.../vid.html` | `v.qq.com/txp/iframe/player.html?vid=…` |
| 爱奇艺 | `iqiyi.com/v_xxx.html` | `iqiyi.com/embed_xxx.html` |
| 优酷 | `v.youku.com/v_show/id_Xxxx.html` | `player.youku.com/embed/xxx` |

识别不到就按普通链接处理（`b23.tv` 这类短链拿不到 BV 号，不做嵌入）。

## 交互

1. ⌘K（或工具栏「插入链接」）打开链接弹层，粘贴播放页地址；
2. 地址框下方出现识别条：站点徽标 + 「检测到视频页面，可直接嵌入播放器」+ 「嵌入播放器」按钮；
3. 点「嵌入播放器」→ 识别条高亮，按钮变「普通链接」，主按钮变「插入播放器」；
4. 确认后正文里出现视频卡片：顶栏是播放页链接（可「打开」），下方是播放器 iframe。

地址不是视频页时识别条自动消失，嵌入模式退回普通链接。

## 安全

- iframe 只放行白名单主机（`pros/web/src/utils/rteRound6.ts` 的 `EMBED_HOSTS`），
  非白名单地址 `insertLinkCard` 命令直接拒绝（返回 false），前端再退回普通链接；
- iframe 带 `sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"`、
  `allowfullscreen` 与 `allow="…; fullscreen"`；
- `referrerpolicy="no-referrer"`，播放器拿不到文档地址；
- 站点识别只做 URL 解析，不请求第三方（避免 SSRF 与跟踪）。

## 落点

- `pros/web/src/utils/rteVideoEmbed.ts`：`detectVideoEmbed(href)` / `videoEmbedHint(info)`
- `pros/web/src/extensions/linkCard.ts`：新增 `embedSrc` 属性；iframe 模式用 `embedSrc` 作为 `src`；
  `refreshLinkCard` 重新抓标题时保留 `embedSrc`
- `pros/web/src/components/RichTextEditor.vue`：`linkEmbedMode` / `linkVideoInfo` /
  `toggleLinkEmbedMode` / `confirmInsertLink` 的嵌入分支
- `pros/web/src/components/rte/RtePortals.vue`：链接弹层的识别条与「插入播放器」主按钮
- `pros/web/src/components/rte/styles/editor.global.css`：`.rte-link-embed-*` 样式

## 验证

浏览器实测（Playwright + 系统 Chrome headless，临时文档 `ZZ-视频嵌入验证`，测完已删除）：

- 粘贴 `https://www.bilibili.com/video/BV1xx411c7mD` → 识别条出现，徽标「哔哩哔哩」，
  提示「检测到视频页面，可直接嵌入播放器」；
- 点「嵌入播放器」→ 识别条进入 `is-on`，主按钮文案变「插入播放器」；
- 确认后 DOM：`.rte-link-card.rte-link-card--iframe`，
  `data-embed-src` 与 `iframe[src]` 均为 `player.bilibili.com/player.html?bvid=BV1xx411c7mD&page=1&autoplay=0&high_quality=1`，
  `data-href` 仍是播放页地址，卡片 box `{x:441, y:438, w:698, h:372}`；
- 服务端回写：`current_data` 里 `data-type="link-card" data-mode="iframe" data-embed-src` 完整保留；
- 刷新后重新解析，iframe 仍在（`data-embed-src` 与 `src` 一致）；
- 控制台 pageerror 0。

单测：`pros/web/src/utils/rteVideoEmbed.test.ts`（7 例）、`pros/web/src/extensions/linkCard.test.ts`
（新增 3 例：embedSrc 渲染与全屏权限、非白名单拒绝、白名单放行）。

## 遗留

- 播放页需要登录 / 有地区限制时，播放器会显示站点自己的提示，编辑器不做代理；
- 站点改播放器地址规则时需要同步更新 `rteVideoEmbed.ts`（有单测兜底）；
- 分享页的 HTML 消毒会剥掉 iframe，分享出去的是链接卡片而不是播放器；
- 未做「插入时自动抓封面」与「批量识别文档里的视频链接」。
