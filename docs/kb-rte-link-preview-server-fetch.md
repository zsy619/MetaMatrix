# 链接卡片预览改由服务端抓取（清单 v5 #81 收口）

> 清单 v5 #81「SSRF 守卫」原本只落地了库（`internal/netguard/ssrf.go`）与
> 导入外链转存（#78）两处接线，**链接卡片的抓取仍在浏览器里**，是最后一块没接上的。

## 一、结论

- 链接卡片的标题 / 封面图抓取从**浏览器端搬到服务端**：
  `POST /knowledge/link-preview`（需登录）。
- 抓取走 `netguard.SafeHTTPClient`：`127.0.0.1`、`10.0.0.0/8`、`169.254.169.254`
  等内网与云元数据地址**连抓都不发起**，直接 `validation_error`。
- 封面图（`og:image` / `twitter:image`）**转存到个人附件库**再回传本地路径，
  文档里不留第三方外链，读者浏览器也不会去访问第三方站点。
- 前端不再对用户填的地址做 `fetch`，链接卡片新增封面图渲染。

## 二、为什么必须搬

原先 `readLinkCardTitle()` 在浏览器里 `fetch(href)`，带来三个问题：

1. **用阅读者的机器探测内网**：文档里放一个 `http://192.168.1.1/` 的链接卡片，
   打开文档就会向阅读者的内网发请求；
2. **读者 IP 暴露给第三方**；
3. 抓取逻辑散落在前端，将来一旦有人把它搬到服务端就直接变成 SSRF 入口，
   而 netguard 守卫根本不在链路上。

## 三、改动清单

### 后端

- `pros/api/internal/service/knowledge_link_preview.go`（新）
  - `LinkPreview{URL, Title, Image}`；
  - `FetchLinkPreview(ctx, ownerID, rawURL)`：`netguard.ValidateURL` 校验 →
    `SafeHTTPClient` 抓取（8s 超时、512 KB 上限、只接受 `text/html`）→
    解析标题与封面图 → 封面图走 `storeRemoteImage` 转存；
  - `parseLinkPreview(html, base)`（纯函数，可单测）：标题去标签 / 解实体 / 压缩空白 /
    截断 120 字；`og:image`、`og:image:secure_url`、`twitter:image`、
    `twitter:image:src` 四种写法都识别，相对地址按 base 解析成绝对地址。
- `pros/api/internal/handler/knowledge_link_preview.go`（新）：`LinkPreview` handler。
- `pros/api/cmd/server/main.go`：注册
  `h.POST("/knowledge/link-preview", middleware.AuthRequired(cfg.JWTSecret), knH.LinkPreview)`。

### 前端

- `pros/web/src/api/knowledge.ts`：新增 `fetchLinkPreview(url)`。
- `pros/web/src/extensions/linkCard.ts`
  - 新增 `readLinkCardPreview(href)`；`readLinkCardTitle` 改为其兼容包装；
  - `refreshLinkCard` 一并回填 `image` 属性；
  - 节点新增 `image` 属性（`data-image`），卡片渲染 `.rte-link-card-cover`。
- `pros/web/src/components/rte/styles/editor.global.css`：新增 `.rte-link-card-cover`
  （宽度 100%、最大高 200px、`object-fit: cover`）。

### 测试

- `pros/api/internal/service/knowledge_link_preview_test.go`（新，5 例）
  - 标题 + 相对封面图地址解析；`twitter:image` 识别；无 head 时取不到；
  - 内网 / 元数据 / `file:` 地址被拒（`ErrValidation`）；`javascript:` / `data:` 地址被拒。
- `pros/web/src/extensions/linkCard.test.ts`（新，3 例）
  - `safeHref` 过滤 `javascript:`；预览走服务端接口；抓不到标题时返回空。

## 四、活体验证

- `POST /knowledge/link-preview {"url":"http://127.0.0.1:3000/health"}` →
  `400 validation_error`（内网地址连抓都不发起）。
- `{"url":"https://example.com/"}` → `200 {"title":"Example Domain","image":""}`。
- `{"url":"https://github.com/"}` → `200`，标题正确，
  `image` 为 `/media/346a25b6-…`（**已转存**，不是第三方外链）。
- 浏览器：临时文档里放一张带 `data-image` 的链接卡片 → `.rte-link-card` 数量 1，
  `.rte-link-card-title` 文案 `Example Domain`，`.rte-link-card-cover` 数量 1，
  boundingBox `{x:376, y:451, width:668, height:200}`（卡片 `{x:361, y:438, width:698, height:282}`），
  封面 `src` 为 `blob:…`（`mediaHydrate` 已把 `/media/<id>` 换成带签名的取图地址），
  页面错误 0 条。截图 `/tmp/link-card-preview.png`。
- 验证用临时节点 / 文档 / 两个媒体资源已全部删除（残留 0）。

## 五、门禁

- `cd pros/api && go build ./... && go vet ./internal/... && go test ./internal/... -count=1` → 13 包全 ok。
- `cd pros/web && npx vitest run` → 416 文件 / 3017 通过 / 1 跳过 / 0 失败。
- `cd pros/web && npx vue-tsc -b --pretty false` → 0 error。

## 六、跳过了什么 / 没检查什么 / 风险

- **跳过**：没有做封面图尺寸/比例裁剪策略、没有做 favicon 抓取、没有对
  `og:image` 做「同一站点只存一份」的去重。
- **没检查**：只在本机 Chrome（headless）验证，未做 Safari / Firefox 与移动端实机验证；
  未验证弱网 / 目标站 403 时的卡片降级表现（代码路径是「取不到就只显示标题」）。
- **风险**：
  - 抓取仍会在服务端产生出站请求（目标站能看到服务器 IP）；
  - 目标站返回超大 HTML 时只取前 512 KB，标题可能落在被截断的片段之外（此时取不到标题）；
  - 分享页 / 导出 PDF 里的封面图是 `/media/<id>` 内部路径，**匿名访客打开分享页时
    该图不可见**（与导入外链转存的既有限制一致，需要匿名可读时得另做签名直链）。
  - 分享页的「禁止复制」链路不会剥离 `data-image`（只剥离了表格行数据与块锚点）。
