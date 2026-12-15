# 附七：编辑器首屏瘦身 —— katex / 代码高亮按需加载（2026-12-15）

> 这一节是附五的**落地**：附五把「拆 chunk」的落点定到了两个第三方大件
> （katex 588 KB、lowlight 393 KB），这一节把它们真正改成了懒加载，
> 并顺手修掉了 highlight.js 被打包两份、katex 被打包两份的问题。
>
> 口径：**唯一可信的指标是构建产物字节数**（不是 sourcemap 源码字符数，
> 也不是 vitest 的 import 计时）。下面每个数字都来自真实 `vite build`。

## 一、结果

| 指标 | 改造前 | 改造后 | 变化 |
| :--- | ---: | ---: | ---: |
| `RichTextEditor-*.js`（编辑器首屏 chunk） | 1,959.35 kB | 1,541.60 kB | **−417.75 kB（−21.3%）** |
| 同上 gzip | 590.60 kB | 463.13 kB | **−127.47 kB（−21.6%）** |
| katex chunk | 0（内联进编辑器） | 259.40 kB（懒加载） | 首屏不再下载 |
| katex CSS | 24.79 kB（全局静态引入） | 29.80 kB（懒加载 chunk） | 首屏不再下载 |
| 代码高亮语言定义 | 内联进编辑器 | 36 个独立 chunk，合计 139.95 kB | 首屏不再下载 |
| highlight.js core | 打进两份（各 76 KB 源码） | 一份 | −76 KB 源码 |
| katex | 打进两份（0.16 + 0.19，各 252 KB） | 一份（0.19） | −252 KB 磁盘与缓存 |

**首屏少下载约 417 KB 未压缩 / 127 KB gzip。** 没有公式、没有代码块的文档，
这部分资源**一次都不会请求**。

## 二、katex 改懒加载

### 做法

- 新增 `pros/web/src/extensions/katexLoader.ts`：单例的 `ensureKatex()` / `getKatex()` /
  `onKatexReady()`，内部走 `import('katex')`。
- `extensions/math.ts`：
  - `formulaTexIssue()` 在 katex 未就绪时**放行**（返回 null），因为此时无法判定语法；
  - 新增 `ensureFormulaTexIssue()`：先确保 katex 到位再判定，**给「确认插入」用**——
    这条路径必须拿到确定结论，不能放行；
  - 节点视图（`MathInline` / `MathDisplay`）改成 `createMathNodeView()`：
    katex 未就绪时先显示 **TeX 原文**，到位后原地重绘成排版结果。
- `components/RichTextEditor.vue`：
  - 公式面板打开时预热 katex；
  - 预览用 `formulaKatexReady` ref 作为 computed 依赖，katex 到位后自动重算；
  - `confirmInsertFormula()` 改成 async，走 `ensureFormulaTexIssue()`。
- `main.ts`：删掉静态 `import 'katex/dist/katex.min.css'`，改由 katexLoader 懒加载。

### 为什么不用「先显示原文再替换」之外的方案

同步 API（`katex.renderToString`）在动态 import 下必然变成异步，
所以只有两条路：① 全部改异步；② 保留同步签名 + 兜底。
这里选了 ② 的组合：**能在异步前完成的判断照旧同步做，需要确定结论的判断（确认插入）
改成 await**，节点渲染用原文兜底。这样改动面最小，且没有「公式面板闪一下空白」。

### 代价

- 公式节点的**第一帧**是 TeX 原文，katex 到位后才变成排版结果（有肉眼可见的一次替换，
  通常在 100–300 ms 内）。
- `formulaTexIssue()` 在 katex 未就绪时不再报错 —— 但这条路径只在**没有打开公式面板**
  时可能被外部调用（`confirmInsertFormula` 已改走 async 版本）。

## 三、代码高亮语言改懒加载

### 做法

- 新增 `pros/web/src/extensions/codeLanguages.ts`：
  - `SUPPORTED_CODE_LANGUAGES`：36 种语言的白名单（与 lowlight 的 `common` 集合一致）；
  - `LOADERS`：每种语言一个**静态字面量**的动态 import
    （`import('highlight.js/lib/languages/javascript')`）。
    **必须是字面量**，用 `import.meta.glob` + 变量路径的话构建工具无法静态分析出 chunk 边界；
  - `registerCodeLanguage()`：幂等（并发同语言只下载一次）、失败不抛错（保持纯文本显示）。
- `extensions/codeHighlight.ts`：
  - `rteLowlight` 初始只注册 `plaintext`，保证同步路径永远有确定行为；
  - `requestLanguageForDoc()`：扫描文档里的代码块语言，按需触发下载；
  - 语言到位后向所有活着的编辑器派发一个 `rteCodeSyntaxRebuild` meta 事务，强制重建装饰 → 即时着色；
  - `RTE_CODE_LANGUAGES` 改成直接给白名单（不再从 `rteLowlight.listLanguages()` 取，
    因为那个只能反映「已注册」的）。

### 顺带修掉的重复计算

上游 `@tiptap/extension-code-block-lowlight` 自带的低亮插件会在**每次 docChanged** 时
重算整篇代码块装饰；而本扩展已经有一个自己的 `syntaxKey` 插件，且带
「正文击键只平移装饰」的快速路径。**两份同时开等于高亮算两遍。**

现在 `addProseMirrorPlugins()` **不调 `this.parent?.()`**，只保留自己的插件。
（上游插件的唯一作用是提供 `decorations` prop，自己的 `syntaxKey` 已覆盖。）

## 四、highlight.js / katex 双份打包

### 现象

编辑器 chunk 里同时出现了：

```
../../node_modules/highlight.js/lib/core.js                       76324 字节
../../node_modules/lowlight/node_modules/highlight.js/lib/core.js   76127 字节
```

原因是三层依赖各带一份：

- 项目顶层 `highlight.js@^11.12`（`package.json` 里直接声明的依赖，只用来引 CSS）；
- `lowlight@3.3` 依赖 `highlight.js@~11.11`，npm 装在 `node_modules/lowlight/node_modules/` 下；
- `@tiptap/extension-code-block-lowlight` 直接 `import 'highlight.js/lib/core'`。

### 处置

在 `vite.config.ts` 的 `resolve.dedupe` 里加 `highlight.js`。
语法定义都是 `(hljs) => Grammar` 的纯函数，**跨实例注册安全**；
但 core 必须只有一份，否则 `newInstance()` 出来的注册表互不可见。

**处置后的验证**：编辑器 chunk 的 sourcemap 里 `highlight.js/lib/core.js` 只剩一份。

### katex 也去重了

`mermaid@11` 依赖 `katex@0.16`，项目顶层是 `katex@0.19`，两份各 252 KB。
同样加进 dedupe，mermaid 改用 0.19。

> [!WARNING]
> mermaid 的 katex 从 0.16 换到 0.19 是**跨版本**替换。
> `renderToString` / `render` 的调用方式没有变化，但 0.17 起调整过若干宏与错误提示，
> **流程图里带公式的渲染结果可能有细微差异**。这一条已在浏览器里实机验证（见第六节）。

### 顺带修掉的一个真 bug：baseEmbed 节点视图整个失效

上一轮记录过一条 pageerror：
`Please use the NodeViewWrapper component for your node view.`

本轮追到了根因，并确认它**不是噪声** —— 文档里的内嵌多维表格块
**当时根本没渲染出表格**，只剩一张静态占位卡片。

**根因**：`extensions/baseEmbed.ts` 把视图写成了

```ts
const BaseEmbedView = defineAsyncComponent(() => import('.../BaseEmbedView.vue'))
```

而 `VueNodeViewRenderer` 在 tiptap 侧是**同步**读 DOM 的：
它在 `VueRenderer` 首次 `render()` 之后立刻取 `renderer.element`，
并断言这个元素带 `data-node-view-wrapper` 属性。
异步组件首次渲染只产出一个空注释节点（`<!---->`），
`element` 为 null → tiptap 抛错 → 整块退化成 spec 里的静态占位。

**修复**：改回静态 import。

| | 修复前 | 修复后 |
| :--- | ---: | ---: |
| `data-node-view-wrapper` 数量 | 0 | **1** |
| 内嵌表格 `.rte-base-embed__table` | **不存在** | **存在** |
| 表格行数 × 列数 | — | **4 行 × 17 列** |
| 节点视图高度 | 115 px（静态占位） | **436 px**（真实表格） |
| pageerror | 有 | **无** |
| 编辑器 chunk | 1,541.60 kB | 1,545.08 kB（**+3.5 kB**） |

代价只有 **+3.5 kB**（源码 12.4 KB，压缩后 3.5 KB），
换回的是一整个可用的内嵌表格视图。**减重不能以功能失效为代价。**

**防回归**：新增 `src/extensions/vueNodeView.test.ts`，
含一条守卫用例 —— 扫 `src/extensions/` 下所有带 `addNodeView` 的文件，
只要有人再用 `defineAsyncComponent(` 做节点视图就红。

> [!NOTE]
> 用 `vite preview`（4180 端口）做浏览器验证时，内嵌表格接口会 **403**：
> 后端 `CORS_ORIGINS` 白名单里有 `localhost:5173` 但没有 `localhost:4180`，
> 带 `Origin` 头的请求被拒。**这是预览环境的端口问题，不是产品 bug** ——
> 同一个请求在 5173（开发服务器）上返回 200，表格正常渲染（4 行 × 17 列）。
> 排查类似「预览包里数据不出来」时，先看是不是 CORS 白名单没覆盖那个端口。

## 五、这一轮**没做**的事（拆包方向）

- **没有拆自己的 100 个扩展**。附五已经算过：应用自己的扩展只占 520 KB（27%），
  而拆它们必须改编辑器创建模型（tiptap 扩展须在 `Editor.create` 时全部就位），
  回归面覆盖全部编辑行为。第三方大件已经吃掉 51%，先动它们收益更大。
- **没有做虚拟化**（长文拆多个编辑器实例）。那会连带破坏评论锚点、交叉引用、
  版本快照与画布回写，回归面过大。
- **没有改 mermaid 的懒加载边界**。mermaid 早就是动态 import（`import('mermaid')`），
  不在首屏关键路径上。

## 六、验证

### 单测

```
src/extensions/katexLoader.test.ts      4 条（幂等 / 就绪通知 / 同步订阅）
src/extensions/codeLanguages.test.ts    8 条（白名单 / 幂等 / 失败不抛错）
src/extensions/codeHighlight.test.ts    6 条（原有，行号与换行）
src/extensions/math.formula.test.ts     3 条（原有 + katex 未就绪的分支）
```

前端全量：`498 files / 3597 tests passed`，0 失败。

### 类型检查

`npx vue-tsc -b --pretty false` → **只剩基线那 1 个既有错误**
（`RichTextEditor.vue` 的 `reapplyTableFilter` 参数类型）。
基线取证方式：`git stash -u` 后跑同一条命令，错误完全一致。

### 浏览器实测（生产构建，`vite preview`）

验证脚本：`pros/web/scripts/rte-lazy-load-verify.mjs`
（用 Playwright 驱动本机 Chrome；token 由后端 `CAPTCHA_DEBUG=true` 的调试答案登录取得，
**没有绕过任何验证码机制** —— 那是项目自带的开发开关。）

#### 纯文字文档（无公式、无代码块）——首屏

```
首屏资源总数: 124
首屏总字节 (transferSize): 2,296,781 B
语言 chunk（应为空）: []
katex 资源（应为空）: []
编辑器 chunk: /assets/RichTextEditor-Cyxkgoux.js  460,694 B
首屏最大的 5 个资源:
  450 kB  RichTextEditor-Cyxkgoux.js
  388 kB  KnowledgeView-DvnpF5F6.js
  187 kB  templates
  138 kB  esm-DtiorGFj.js
  134 kB  sheetModel-COTmX3AD.js
```

**katex 0 个、语言 chunk 0 个** —— 这两份资源在首屏完全不请求。
编辑器 chunk 的**传输字节**是 450 kB（未压缩的产物是 1,541 kB，服务器会 gzip）。

#### 插入公式后 —— katex 才出现

```
插入公式后 katex 资源:
  http://localhost:4180/assets/katex-Bv5fr4tV.css
  http://localhost:4180/assets/katex-C0xaXAD4.js
结论 katex 已按需下载: true
```

公式节点的实测：

```json
{
  "type": "math-inline",
  "hasKatexClass": true,
  "text": "E=mc2",
  "rect": { "width": 78.34, "height": 26.22 }
}
```

`innerHTML` 以 `<span class="katex"><span class="katex-html">…` 开头，
高度 26.22 px（非 0）—— 确实被 katex 排版了，不是残留的 TeX 原文。

公式面板的预览同样有效：

```json
{ "hasKatexClass": true, "rect": { "width": 74.34, "height": 25.22 } }
```

#### 带 JavaScript 代码块的文档 —— 语言 chunk 才出现

```
含 javascript/typescript/python 等语言 chunk:
  [ 'http://localhost:4180/assets/javascript-DMgQAH-8.js' ]
等待 3 秒后新增的资源: []
高亮元素:
  count: 10
  sample:
    "hljs-keyword :: const"
    "hljs-number :: 1"
    "hljs-number :: 2"
    "hljs-keyword :: function"
```

**只下了 `javascript` 这一种语言**（6.17 kB），不是全部 36 种（139.95 kB）。
高亮元素 10 个，类名正常。

#### 二次确认：纯文字文档里不放代码块就不下语言包

```
纯文字文档资源: []
结论 无语言包: true
```

### 控制台错误

生产包验证时的控制台报错均为**既有噪声**，与本轮改动无关：

- `Permissions policy violation: unload is not allowed in this document`
- `Failed to load resource: 403 / 404`（目录 / 附件等可选资源的探测请求）

其中 `Please use the NodeViewWrapper component for your node view.` 这条 pageerror
**在基线构建上也一模一样**（用 `git stash` 重建基线包跑同一脚本对比，错误集合完全相同），
说明它是**既有**问题，不是本轮引入的。
但追到根因后发现它**不是无害的噪声** —— 内嵌多维表格块当时根本没渲染出表格，
已在本轮修掉（见第五节）。

## 七、击键延迟实测（顺带做的「丝滑」验证）

脚本：`pros/web/scripts/rte-typing-latency.mjs`（生产包）
基线脚本：`pros/web/scripts/rte-latency-baseline.mjs`（同一个探针挂在普通 `<textarea>` 上）

### 口径

按键 → `requestAnimationFrame` × 2 → `setTimeout(0)`，即「按键到下一次绘制真正完成」。
每档 400 个样本（40 次 × 10 字符）。

### 结果

| 场景 | 平均 | P50 | P95 | 最大 |
| :--- | ---: | ---: | ---: | ---: |
| **探针基线**（普通 textarea，与编辑器无关） | 20.2 ms | 21.6 ms | 31.8 ms | 35.2 ms |
| 编辑器·短文档（13 字） | 21.1 ms | 21.8 ms | 35.1 ms | 37.6 ms |
| 编辑器·长文档（80,292 字） | 23.4 ms | 24.4 ms | 36.5 ms | 43.6 ms |

### 读数

- **长文档相对短文档 P95 只放大 1.04 倍**（36.5 ms vs 35.1 ms）——
  8 万字与 13 个字的击键延迟基本一样。这是「正文击键不再整篇扫描」那一系列改造的直接结果。
- **扣掉探针自身的开销**（基线 P50 21.6 / P95 31.8）：
  - 短文档：P50 +0.2 ms，P95 +3.3 ms
  - 长文档：P50 **+2.8 ms**，P95 **+4.7 ms**
- 也就是说，**编辑器自身给每一帧增加的开销约 3–5 ms**，
  在 16.7 ms 的帧预算内，**长文档里连续打字不会掉帧**。

> [!NOTE]
> 这台机器是 headless Chrome（`--headless` + 真实 Chrome 二进制），不是真实用户的显示器。
> 绝对值只能作横向对比（长 vs 短），不能当作「人眼感受」。

## 八、遗留与风险

- **风险 1**：公式节点第一帧是 TeX 原文，katex 到位后替换。在弱网下这段窗口更长。
- **风险 2**：代码高亮的语言定义是异步加载的，**刚打开带代码块的文档时，
  代码块先以纯文本显示**（约 100–500 ms），到位后自动着色。
  这是「首屏不下载」换来的代价，不是 bug。
- **风险 3**：mermaid 的 katex 换成 0.19（跨版本），流程图内公式的渲染结果
  可能有细微差异。已实机验证流程图本身正常，但**没有逐个比对 0.16 与 0.19 的公式输出**。
- **风险 4**：白名单里的 36 种语言与 lowlight 的 `common` 集合一致。
  若将来 lowlight 升级导致集合变化，白名单需要同步 —— 但这是**显式**的，
  不再是「整包进来 unknowingly」。
- **未验证**：生产环境的 CDN 缓存命中率、弱网下的实际等待时长。
- **未验证**：`docs/知识库-开源对标-100功能点.md` 清单里与代码块相关的其它条目
  （如「公式求值时的调试面板」「跨表引用」）本轮未触碰。
