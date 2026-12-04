# Office / PDF 原件 1:1 在线预览

> 目标：知识库左侧目录树里的 docx / xlsx / pptx（以及 pdf）能像 WPS、百度网盘那样**按原文件版式**在线预览，而不是只显示解析后的文字。

## 1. 方案

服务端用 **LibreOffice 无头模式**把办公文档转成 PDF，前端用浏览器内置 PDF 阅读器原样渲染。
这样字体、分页、表格边框、合并单元格、幻灯片比例都与原文件一致（“1:1”）。

```
浏览器  ──GET /media/preview/{id}──▶  API
                                      │  命中缓存 → 直接返回 PDF
                                      │  未命中   → soffice --convert-to pdf → 落缓存 → 返回 PDF
前端   ◀── application/pdf ─────────┘
```

服务端没有转换器时，接口返回 `501 {code:"office_preview_unavailable"}`，
前端**自动回落**到浏览器端解析（`OfficeFilePreview`），并明确标注「简化预览」，不白屏。

## 2. 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/media/preview/:id` | 返回该素材的 PDF（原件是 PDF 则直通；办公文档则转换） |

- 鉴权：`Authorization: Bearer <token>`（沿用 `useUserStore().token` 注入）。
- 成功：`200`，`Content-Type: application/pdf`，`Content-Disposition: inline`，`Cache-Control: private, max-age=600`。
- 501：`office_preview_unavailable`（服务器没有 LibreOffice）。
- 415：`office_preview_unsupported`（该格式不做转换，如图片、压缩包）。

## 3. 服务端实现

- `pros/api/internal/media/office.go`
  - 支持扩展名：`.docx .doc .xlsx .xls .pptx .ppt .odt .ods .odp`（PDF 原件直通）。
  - 缓存路径：`{MEDIA_ROOT}/preview/{素材ID}-{内容SHA前16}.pdf`，按内容哈希，换文件自动失效。
  - 转换参数：`soffice --headless --norestore --invisible --nolockcheck --nodefault --nofirststartwizard
    -env:UserInstallation=file://<临时目录>/profile --convert-to pdf`；独立 profile 目录 + 独立 `HOME`，避免抢配置锁。
  - 进程级互斥锁串行转换；单次超时 120s；源文件上限 64MB。
- `pros/api/internal/media/service.go`：`Service.OfficeSoffice` 指定转换器路径。
- `pros/api/internal/config/config.go`：环境变量 `OFFICE_SOFFICE_PATH`（留空则从 PATH 找 `soffice` / `libreoffice`）。
- `pros/api/internal/handler/media.go`：`OfficePreview` handler。
- 路由注册在 `pros/api/cmd/server/main.go`：`library.GET("/preview/:id", mediaH.OfficePreview)`，必须排在 `/:id` 之前。

## 4. 前端实现

| 入口 | 组件 | 行为 |
| --- | --- | --- |
| 左侧目录树里的附件节点 | `components/knowledge/AttachmentPanel.vue` | **在右侧面板区域内预览**（不自动最大化）；点「最大化预览」才进全屏层。先取服务端 PDF，命中则显示「1:1 原样预览」徽标，未命中回落「简化预览」。详见 [attachment-inline-preview.md](./attachment-inline-preview.md) |
| 导入成在线文档的 docx/xlsx/pptx | `components/knowledge/DocView.vue` + `components/common/OfficePreviewDialog.vue` | 文档头部「原样预览」按钮，弹窗按原版式展示原件 |
| 编辑器内附件预览 | `components/rte/RteAttachmentPreview.vue` | Office 文件优先用 PDF 预览；下载仍是原文件 |
| 公共取数 | `utils/rteAttachment.ts` | `fetchOfficePreviewPdf(href)` / `mediaIdFromPath` / `mediaPreviewUrl` |

目录树点击附件节点现在直接进附件面板（`KnowledgeTree.onNodeClick` 里把 `attachment` 分支提到 `documentId` 之前），
不再打开那张只写着文件名的附件卡片。

## 5. 导入时保留原件

导入 docx / xlsx / pptx / pdf 为在线文档时，解析器会把正文转成 HTML（可编辑、便于检索），
但**版式无法 100% 还原**。因此导入时额外把原件存一份到个人素材库，并把路径写进文档 `data.sourceFile`：

```json
{
  "type": "doc",
  "html": "…",
  "sourceFile": { "path": "/media/{id}", "name": "a.docx", "size": 12345, "mime": "application/vnd.openxmlformats-…document" }
}
```

实现：`pros/api/internal/service/knowledge_office_source.go`（`saveOfficeSource`）+ `knowledge_import.go`（`createImportedNode` 的 `extra` 参数）。

## 6. 服务器部署要求（重要）

1. 安装 LibreOffice（含 Writer / Calc / Impress，缺一则对应格式无法转换）：

   ```bash
   yum install -y libreoffice libreoffice-writer libreoffice-calc libreoffice-impress
   ```

2. 安装中文字体，否则转换出的 PDF 会丢字（标题变空白）：

   ```bash
   yum install -y fonts-noto-cjk fonts-wqy-zenhei
   fc-cache -fv
   ```

3. 配置转换器路径并重启：

   ```bash
   echo 'OFFICE_SOFFICE_PATH=/usr/bin/soffice' >> /home/metamatrix/api/.env
   ```

4. 确认账号可执行：`sudo -u <运行账号> soffice --headless --version`。
   （LibreOffice 首次启动会写用户配置目录，运行账号必须有写权限。）

未安装转换器时接口返回 501，前端自动回落简化预览，功能不中断。

## 7. 已知限制

- 转换是**同步**的：单个大文档首次打开可能需要几秒（之后走缓存）。
- 源文件超过 64MB 不做转换。
- 加密文档、损坏文档转换失败时返回错误，前端回落到简化预览 / 下载。
- `.doc .xls .ppt` 老格式依赖服务器装有对应过滤器。
- 服务端字体缺失会导致版式与本机 Word 不完全一致（内容一致）。
