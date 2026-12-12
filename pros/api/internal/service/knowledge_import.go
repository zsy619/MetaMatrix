package service

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"metamatrix/api/internal/feishu"
	"metamatrix/api/internal/media"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 知识库导入：Word / Excel / Markdown / 纯文本 / HTML 落成知识库文档，
// 以及从飞书知识空间批量导入。

const (
	maxImportBytes = 20 << 20
	maxImportRows  = 500
)

// ImportFile 把上传的文件转成一篇文档，并在目录下建对应节点。
func (s *KnowledgeService) ImportFile(ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, filename string, data []byte) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if len(data) == 0 || len(data) > maxImportBytes {
		return nil, ErrValidation
	}
	if !CanImportAsDocument(filename) {
		return nil, fmt.Errorf("%w: 暂不支持「%s」转在线文档（可用格式：%s），请改用「文件」方式导入",
			ErrValidation, filepath.Base(filename), strings.Join(ImportSupportedExt, " "))
	}
	title, html, err := parseImportFile(filename, data)
	if err != nil {
		return nil, fmt.Errorf("%w: 无法解析「%s」，扫描版 PDF、加密文档或异常文件请改用「文件」方式导入",
			ErrValidation, filepath.Base(filename))
	}
	// 外链图片转存：HTML 里的 <img src="https://..."> 抓进个人附件库，
	// 避免文档依赖第三方地址（对方撤图就裂图）以及服务端被当成抓取跳板。
	// 单张失败不影响导入，保留原外链。
	imgCtx, cancelImgs := context.WithTimeout(context.Background(), importImageBudget)
	defer cancelImgs()
	localized, imgRes := s.localizeImportImages(imgCtx, ownerID, html)
	html = localized
	// Office 原件（docx / xlsx / pptx / pdf）另存一份到素材库：
	// 在线文档是「解析后的可编辑版本」，原样预览需要原件才能 1:1 还原版式。
	var extra []map[string]any
	if source, err := s.saveOfficeSource(ownerID, filename, data); err == nil && source != nil {
		extra = append(extra, map[string]any{"sourceFile": source})
	}
	if imgRes.Localized > 0 || imgRes.Skipped > 0 {
		extra = append(extra, map[string]any{"imageImportReport": map[string]any{
			"localized": imgRes.Localized,
			"skipped":   imgRes.Skipped,
			"message":   fmt.Sprintf("外链图片：已落库 %d 张，跳过/失败 %d 张（失败的仍保留原外链）", imgRes.Localized, imgRes.Skipped),
		}})
	}
	return s.createImportedDoc(ownerID, projectID, parentID, spaceID, title, html, extra...)
}

// createImportedDoc 建文档 + 目录节点的公共路径（导入与飞书同步共用）。
func (s *KnowledgeService) createImportedDoc(ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, title, html string, extra ...map[string]any) (*model.KnowledgeNode, error) {
	return s.createImportedNode(ownerID, projectID, parentID, spaceID, "doc", title, html, extra...)
}

// createImportedNode 建一篇文档并挂到目录树上；nodeType 决定左侧展示类型（doc / attachment）。
//
// extra 会并进文档 data：目前只有 sourceFile（导入原件落在素材库里的路径），
// 用来在左侧目录树里对 docx / xlsx / pptx 提供「1:1 原样预览」。
func (s *KnowledgeService) createImportedNode(ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, nodeType, title, html string, extra ...map[string]any) (*model.KnowledgeNode, error) {
	docData := map[string]any{"type": "doc", "html": html}
	for _, item := range extra {
		for key, value := range item {
			docData[key] = value
		}
	}
	payload, err := json.Marshal(docData)
	if err != nil {
		return nil, err
	}
	canvasType := "doc"
	doc, err := s.docs().Create(ownerID, CreateDocumentInput{
		Title:      &title,
		CanvasType: &canvasType,
		ProjectID:  &projectID,
		Data:       payload,
	})
	if err != nil {
		return nil, err
	}
	if nodeType == "" {
		nodeType = "doc"
	}
	node, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID:   parentID,
		SpaceID:    spaceID,
		NodeType:   nodeType,
		Title:      title,
		DocumentID: &doc.ID,
	})
	if err != nil {
		return nil, err
	}
	return node, nil
}

// parseImportFile 按扩展名分派解析器，返回标题与 HTML 正文。
func parseImportFile(filename string, data []byte) (string, string, error) {
	base := strings.TrimSuffix(filepath.Base(filename), filepath.Ext(filename))
	if strings.TrimSpace(base) == "" {
		base = "导入文档"
	}
	switch strings.ToLower(filepath.Ext(filename)) {
	case ".docx":
		html, err := docxToHTML(data)
		return base, html, err
	case ".xlsx":
		html, err := xlsxToHTML(data)
		return base, html, err
	case ".pptx":
		html, err := pptxToHTML(data)
		return base, html, err
	case ".pdf":
		html, err := pdfToHTML(data)
		return base, html, err
	case ".csv":
		html, err := csvToHTML(data, 0)
		return base, html, err
	case ".tsv":
		html, err := csvToHTML(data, '\t')
		return base, html, err
	case ".md", ".markdown":
		// 标题沿用文件名：文档标题是知识库里的稳定标识，正文首行标题保留为 H1。
		return base, markdownToHTML(decodeImportText(data)), nil
	case ".html", ".htm":
		return base, sanitizeHTML(string(data)), nil
	case ".txt", ".text":
		return base, textToHTML(decodeImportText(data)), nil
	default:
		return "", "", ErrValidation
	}
}

// ImportSupportedExt 是「可转为在线文档」的扩展名清单。
var ImportSupportedExt = []string{".md", ".markdown", ".txt", ".text", ".pdf", ".docx", ".xlsx", ".pptx", ".csv", ".tsv", ".html", ".htm"}

// CanImportAsDocument 判断文件能否转成在线文档。
func CanImportAsDocument(filename string) bool {
	ext := strings.ToLower(filepath.Ext(filename))
	for _, item := range ImportSupportedExt {
		if ext == item {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------- Excel

type xlsxSheet struct {
	Rows []xlsxRow `xml:"sheetData>row"`
}

type xlsxRow struct {
	Cells []xlsxCell `xml:"c"`
}

type xlsxCell struct {
	Ref  string `xml:"r,attr"`
	Type string `xml:"t,attr"`
	Val  string `xml:"v"`
	IS   struct {
		T string `xml:"t"`
	} `xml:"is"`
}

// xlsxToHTML 解析第一个工作表为 HTML 表格。
func xlsxToHTML(data []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", ErrValidation
	}
	var shared []string
	var sheetXML []byte
	for _, file := range zr.File {
		switch file.Name {
		case "xl/sharedStrings.xml":
			rc, err := file.Open()
			if err != nil {
				return "", ErrValidation
			}
			raw, _ := io.ReadAll(io.LimitReader(rc, maxImportBytes))
			rc.Close()
			shared = parseSharedStrings(raw)
		case "xl/worksheets/sheet1.xml":
			rc, err := file.Open()
			if err != nil {
				return "", ErrValidation
			}
			sheetXML, _ = io.ReadAll(io.LimitReader(rc, maxImportBytes))
			rc.Close()
		}
	}
	if len(sheetXML) == 0 {
		return "", ErrValidation
	}
	var sheet xlsxSheet
	if err := xml.Unmarshal(sheetXML, &sheet); err != nil {
		return "", ErrValidation
	}
	var b strings.Builder
	b.WriteString("<table><tbody>")
	for i, row := range sheet.Rows {
		if i >= maxImportRows {
			break
		}
		b.WriteString("<tr>")
		for _, cell := range row.Cells {
			value := cell.Val
			switch cell.Type {
			case "s":
				idx, err := strconv.Atoi(cell.Val)
				if err == nil && idx >= 0 && idx < len(shared) {
					value = shared[idx]
				}
			case "inlineStr":
				value = cell.IS.T
			}
			tag := "td"
			if i == 0 {
				tag = "th"
			}
			b.WriteString("<" + tag + ">")
			b.WriteString(escapeHTML(value))
			b.WriteString("</" + tag + ">")
		}
		b.WriteString("</tr>")
	}
	b.WriteString("</tbody></table>")
	return b.String(), nil
}

// parseSharedStrings 读 sharedStrings.xml 里的字符串表。
func parseSharedStrings(raw []byte) []string {
	type si struct {
		Texts []string `xml:"t"`
	}
	type sst struct {
		Items []si `xml:"si"`
	}
	var doc sst
	if err := xml.Unmarshal(raw, &doc); err != nil {
		return nil
	}
	out := make([]string, 0, len(doc.Items))
	for _, item := range doc.Items {
		out = append(out, strings.Join(item.Texts, ""))
	}
	return out
}

// ---------------------------------------------------------------- 纯文本 / Markdown

// textToHTML 把纯文本按空行分段。
func textToHTML(text string) string {
	paras := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n\n")
	var b strings.Builder
	for _, p := range paras {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		b.WriteString("<p>")
		b.WriteString(escapeHTML(strings.ReplaceAll(p, "\n", "<br>")))
		b.WriteString("</p>")
	}
	return b.String()
}

// markdownToHTML 把 Markdown 转成 HTML：标题、列表、表格、引用、代码块、
// 分割线、粗体、斜体、删除线、行内代码、链接与图片。
//
// 飞书 raw_content、Word 导出、Markdown 文件都走这一个转换器，
// 所以行内解析要按「先代码、再链接图片、最后强调」的顺序做，避免互相吃掉。
func markdownToHTML(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	lines := strings.Split(text, "\n")
	var b strings.Builder
	listKind := ""
	inCode := false
	codeLines := []string{}

	closeList := func() {
		if listKind != "" {
			b.WriteString("</" + listKind + ">")
			listKind = ""
		}
	}

	for i := 0; i < len(lines); i++ {
		raw := lines[i]
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "```") {
			closeList()
			if inCode {
				b.WriteString("<pre><code>" + escapeHTML(strings.Join(codeLines, "\n")) + "</code></pre>")
				codeLines = nil
				inCode = false
			} else {
				inCode = true
			}
			continue
		}
		if inCode {
			codeLines = append(codeLines, raw)
			continue
		}
		if trimmed == "" {
			closeList()
			continue
		}
		// 分割线
		if trimmed == "---" || trimmed == "***" || trimmed == "___" {
			closeList()
			b.WriteString("<hr>")
			continue
		}
		// 标题
		if strings.HasPrefix(trimmed, "#") {
			closeList()
			level := 0
			for level < 6 && strings.HasPrefix(trimmed, "#") {
				level++
				trimmed = strings.TrimPrefix(trimmed, "#")
			}
			trimmed = strings.TrimSpace(trimmed)
			b.WriteString(fmt.Sprintf("<h%d>%s</h%d>", level, inlineMarkdown(trimmed), level))
			continue
		}
		// 引用
		if strings.HasPrefix(trimmed, ">") {
			closeList()
			quote := strings.TrimSpace(strings.TrimPrefix(trimmed, ">"))
			b.WriteString("<blockquote><p>" + inlineMarkdown(quote) + "</p></blockquote>")
			continue
		}
		// 表格：当前行含 | 且下一行是分隔行
		if strings.Contains(trimmed, "|") && i+1 < len(lines) && isTableDivider(lines[i+1]) {
			closeList()
			header := splitTableRow(trimmed)
			b.WriteString("<table><thead><tr>")
			for _, cell := range header {
				b.WriteString("<th>" + inlineMarkdown(cell) + "</th>")
			}
			b.WriteString("</tr></thead><tbody>")
			i += 2
			for ; i < len(lines); i++ {
				row := strings.TrimSpace(lines[i])
				if row == "" || !strings.Contains(row, "|") {
					i--
					break
				}
				b.WriteString("<tr>")
				for _, cell := range splitTableRow(row) {
					b.WriteString("<td>" + inlineMarkdown(cell) + "</td>")
				}
				b.WriteString("</tr>")
			}
			b.WriteString("</tbody></table>")
			continue
		}
		// 无序列表
		if strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "* ") {
			if listKind != "ul" {
				closeList()
				b.WriteString("<ul>")
				listKind = "ul"
			}
			b.WriteString("<li>" + inlineMarkdown(strings.TrimSpace(trimmed[2:])) + "</li>")
			continue
		}
		// 有序列表
		if idx := orderedListItem(trimmed); idx > 0 {
			if listKind != "ol" {
				closeList()
				b.WriteString("<ol>")
				listKind = "ol"
			}
			item := strings.TrimSpace(trimmed[idx:])
			b.WriteString("<li>" + inlineMarkdown(item) + "</li>")
			continue
		}
		closeList()
		b.WriteString("<p>" + inlineMarkdown(trimmed) + "</p>")
	}
	if inCode && len(codeLines) > 0 {
		b.WriteString("<pre><code>" + escapeHTML(strings.Join(codeLines, "\n")) + "</code></pre>")
	}
	closeList()
	return b.String()
}

// orderedListItem 判断是否是有序列表项，返回内容起始下标（0 表示不是）。
func orderedListItem(line string) int {
	idx := 0
	for idx < len(line) && line[idx] >= '0' && line[idx] <= '9' {
		idx++
	}
	if idx == 0 || idx+1 >= len(line) {
		return 0
	}
	if line[idx] != '.' || line[idx+1] != ' ' {
		return 0
	}
	return idx + 2
}

// isTableDivider 判断是不是 Markdown 表格的分隔行（| --- | :--- |）。
func isTableDivider(line string) bool {
	trimmed := strings.TrimSpace(line)
	if !strings.Contains(trimmed, "-") || !strings.Contains(trimmed, "|") {
		return false
	}
	for _, ch := range trimmed {
		if ch != '|' && ch != '-' && ch != ':' && ch != ' ' {
			return false
		}
	}
	return true
}

// splitTableRow 拆表格行，去掉首尾空单元格。
func splitTableRow(line string) []string {
	trimmed := strings.TrimSpace(line)
	trimmed = strings.TrimPrefix(trimmed, "|")
	trimmed = strings.TrimSuffix(trimmed, "|")
	parts := strings.Split(trimmed, "|")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		out = append(out, strings.TrimSpace(part))
	}
	return out
}

var (
	mdCodeRe   = regexp.MustCompile("`([^`]+)`")
	mdImageRe  = regexp.MustCompile(`!\[([^\]]*)\]\(([^)\s]+)\)`)
	mdLinkRe   = regexp.MustCompile(`\[([^\]]*)\]\(([^)\s]+)\)`)
	mdBoldRe   = regexp.MustCompile(`\*\*([^*]+)\*\*`)
	mdStrikeRe = regexp.MustCompile(`~~([^~]+)~~`)
	mdItalicRe = regexp.MustCompile(`\*([^*]+)\*`)
)

// inlineMarkdown 处理行内 Markdown 标记。
//
// 顺序：先摘出行内代码（占位保护），再图片与链接，最后强调标记；
// 这样链接地址里的下划线、星号不会被误当成强调。
func inlineMarkdown(text string) string {
	text = escapeHTML(text)
	codes := []string{}
	text = mdCodeRe.ReplaceAllStringFunc(text, func(m string) string {
		inner := mdCodeRe.FindStringSubmatch(m)[1]
		codes = append(codes, inner)
		return "\x00CODE" + strconv.Itoa(len(codes)-1) + "\x00"
	})
	text = mdImageRe.ReplaceAllString(text, `<img src="$2" alt="$1">`)
	text = mdLinkRe.ReplaceAllString(text, `<a href="$2">$1</a>`)
	text = mdBoldRe.ReplaceAllString(text, "<strong>$1</strong>")
	text = mdStrikeRe.ReplaceAllString(text, "<del>$1</del>")
	text = mdItalicRe.ReplaceAllString(text, "<em>$1</em>")
	for i, code := range codes {
		text = strings.ReplaceAll(text, "\x00CODE"+strconv.Itoa(i)+"\x00", "<code>"+code+"</code>")
	}
	return text
}

func escapeHTML(s string) string {
	replacer := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\"", "&quot;")
	return replacer.Replace(s)
}

// ---------------------------------------------------------------- 飞书导入

// ConfigureFeishu 配置飞书开放平台凭证与机器人 webhook。
func (s *KnowledgeService) ConfigureFeishu(appID, appSecret, webhook, baseURL string) {
	s.feishuAppID = appID
	s.feishuAppSecret = appSecret
	s.feishuWebhook = webhook
	s.feishuBaseURL = baseURL
}

// FeishuConfigured 返回飞书凭证是否可用。
func (s *KnowledgeService) FeishuConfigured() bool {
	return s.feishuAppID != "" && s.feishuAppSecret != ""
}

func (s *KnowledgeService) newFeishuClient() *feishu.Client {
	client := feishu.New(s.feishuAppID, s.feishuAppSecret)
	if s.feishuBaseURL != "" {
		client.BaseURL = s.feishuBaseURL
	}
	if s.feishuPollWait > 0 {
		client.PollWait = s.feishuPollWait
	}
	return client
}

// ErrFeishuNotConfigured 表示还没配置飞书应用凭证。
var ErrFeishuNotConfigured = errors.New("feishu app is not configured")

// FeishuImportResult 是单个飞书节点的导入结果。
type FeishuImportResult struct {
	Title  string `json:"title"`
	Token  string `json:"token"`
	NodeID string `json:"nodeId"`
	Error  string `json:"error"`
	// Note 是补充说明：文件夹为「已建成文件夹」，附件为「已保存到个人附件库」。
	Note string `json:"note"`
}

// ImportFeishuSpace 把飞书知识空间整棵树导入知识库，并保持目录层级。
//
// 目录节点建成文件夹；docx/doc 取正文转成在线文档；file 下载后进入个人附件库并挂独立附件节点；
// sheet / bitable 经开放平台导出为 xlsx 后走同一附件通道；其余类型明确记为失败。
func (s *KnowledgeService) ImportFeishuSpace(ctx context.Context, ownerID, projectID uuid.UUID, spaceToken string, parentID *uuid.UUID, spaceID *uuid.UUID) ([]FeishuImportResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if !s.FeishuConfigured() {
		return nil, ErrFeishuNotConfigured
	}
	client := s.newFeishuClient()
	spaceToken = ParseFeishuSpaceToken(spaceToken)
	if spaceToken == "" {
		return nil, fmt.Errorf("%w: 无法识别飞书知识空间链接", ErrValidation)
	}
	results := []FeishuImportResult{}
	var walk func(nodeToken string, parent *uuid.UUID, depth int) error
	walk = func(nodeToken string, parent *uuid.UUID, depth int) error {
		if depth > 6 {
			return nil
		}
		nodes, err := client.ListSpaceNodes(ctx, spaceToken, nodeToken)
		if err != nil {
			return err
		}
		for _, node := range nodes {
			title := strings.TrimSpace(node.Title)
			if title == "" {
				title = "飞书文档"
			}
			result := FeishuImportResult{Title: title, Token: node.ObjToken}
			isFolder := node.HasChild || node.ObjType == "folder"
			if isFolder {
				// 目录：在知识库里建成文件夹，子文档挂进去。
				folder, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
					ParentID: parent,
					SpaceID:  spaceID,
					NodeType: "folder",
					Title:    title,
				})
				if err != nil {
					result.Error = err.Error()
					results = append(results, result)
					continue
				}
				result.NodeID = folder.ID.String()
				result.Note = "已建成文件夹"
				results = append(results, result)
				if err := walk(node.NodeToken, &folder.ID, depth+1); err != nil {
					return err
				}
				continue
			}
			switch node.ObjType {
			case "", "docx", "doc":
				html := ""
				if node.ObjToken != "" {
					content, err := client.DocContent(ctx, node.ObjToken)
					if err != nil {
						result.Error = err.Error()
						results = append(results, result)
						continue
					}
					html = markdownToHTML(content)
				}
				created, err := s.createImportedDoc(ownerID, projectID, parent, spaceID, title, html)
				if err != nil {
					result.Error = err.Error()
					results = append(results, result)
					continue
				}
				result.NodeID = created.ID.String()
				results = append(results, result)
			case "file", "sheet", "bitable":
				file, err := s.downloadFeishuLibraryFile(ctx, client, node)
				if err != nil {
					result.Error = err.Error()
					results = append(results, result)
					continue
				}
				created, err := s.importFeishuLibraryFile(ctx, ownerID, projectID, parent, spaceID, title, file)
				if err != nil {
					result.Error = err.Error()
					results = append(results, result)
					continue
				}
				result.NodeID = created.ID.String()
				result.Note = feishuLibrarySavedNote
				results = append(results, result)
			default:
				// mindnote / slides 等：尽量降级下载到附件库；失败再记明确错误。
				file, err := s.downloadFeishuLibraryFile(ctx, client, node)
				if err == nil {
					created, err2 := s.importFeishuLibraryFile(ctx, ownerID, projectID, parent, spaceID, title, file)
					if err2 == nil {
						result.NodeID = created.ID.String()
						result.Note = "暂不支持转在线文档，已降级保存为附件（" + node.ObjType + "）"
						results = append(results, result)
						continue
					}
					result.Error = err2.Error()
					results = append(results, result)
					continue
				}
				result.Error = "暂不支持的节点类型：" + node.ObjType + "，无法导入个人附件库（" + err.Error() + "）"
				results = append(results, result)
			}
		}
		return nil
	}
	if err := walk("", parentID, 0); err != nil {
		return nil, err
	}
	return results, nil
}

// ImportFeishuDocs 批量导入飞书在线文档：一次可给多个链接或 token。
func (s *KnowledgeService) ImportFeishuDocs(ctx context.Context, ownerID, projectID uuid.UUID, links []string, parentID *uuid.UUID, spaceID *uuid.UUID) ([]FeishuImportResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if !s.FeishuConfigured() {
		return nil, ErrFeishuNotConfigured
	}
	if len(links) == 0 || len(links) > 50 {
		return nil, ErrValidation
	}
	client := s.newFeishuClient()
	results := []FeishuImportResult{}
	for _, raw := range links {
		token := ParseFeishuDocToken(raw)
		result := FeishuImportResult{Token: token, Title: strings.TrimSpace(raw)}
		if token == "" {
			result.Error = "无法识别飞书文档链接"
			results = append(results, result)
			continue
		}
		content, err := client.DocContent(ctx, token)
		if err != nil {
			result.Error = err.Error()
			results = append(results, result)
			continue
		}
		title := strings.TrimSpace(feishuDocTitle(content))
		if title == "" {
			title = "飞书文档 " + token
		}
		result.Title = title
		created, err := s.createImportedDoc(ownerID, projectID, parentID, spaceID, title, markdownToHTML(content))
		if err != nil {
			result.Error = err.Error()
			results = append(results, result)
			continue
		}
		result.NodeID = created.ID.String()
		results = append(results, result)
	}
	return results, nil
}

// feishuDocTitle 从飞书 raw_content 首行取标题。
func feishuDocTitle(content string) string {
	for _, line := range strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		return strings.TrimSpace(strings.TrimPrefix(trimmed, "#"))
	}
	return ""
}

// ImportFeishuDoc 导入单篇飞书文档：粘贴飞书文档链接即可（087）。
//
// docToken 可以是 obj_token，也可以是完整的飞书文档链接（会从中解析 token）。
func (s *KnowledgeService) ImportFeishuDoc(ctx context.Context, ownerID, projectID uuid.UUID, docToken string, parentID *uuid.UUID, spaceID *uuid.UUID) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if !s.FeishuConfigured() {
		return nil, ErrFeishuNotConfigured
	}
	token := ParseFeishuDocToken(docToken)
	if token == "" {
		return nil, ErrValidation
	}
	client := s.newFeishuClient()
	content, err := client.DocContent(ctx, token)
	if err != nil {
		return nil, err
	}
	title := "飞书文档 " + token
	return s.createImportedDoc(ownerID, projectID, parentID, spaceID, title, markdownToHTML(content))
}

// ParseFeishuSpaceToken 从粘贴的知识空间链接里取出 space token。
func ParseFeishuSpaceToken(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if idx := strings.Index(raw, "/wiki/"); idx >= 0 {
		rest := raw[idx+len("/wiki/"):]
		if end := strings.IndexAny(rest, "?#/"); end >= 0 {
			rest = rest[:end]
		}
		return strings.TrimSpace(rest)
	}
	if strings.Contains(raw, "/") {
		return ""
	}
	return raw
}

// ParseFeishuDocToken 从粘贴的链接或裸 token 里取出飞书文档 token。
func ParseFeishuDocToken(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if idx := strings.Index(raw, "/docx/"); idx >= 0 {
		rest := raw[idx+len("/docx/"):]
		if end := strings.IndexAny(rest, "?#"); end >= 0 {
			rest = rest[:end]
		}
		return strings.TrimSpace(rest)
	}
	if idx := strings.Index(raw, "/docs/"); idx >= 0 {
		rest := raw[idx+len("/docs/"):]
		if end := strings.IndexAny(rest, "?#"); end >= 0 {
			rest = rest[:end]
		}
		return strings.TrimSpace(rest)
	}
	return raw
}

// NotifyFeishu 把一条消息发到飞书群机器人。
func (s *KnowledgeService) NotifyFeishu(ctx context.Context, text string) error {
	if s.feishuWebhook == "" {
		return ErrValidation
	}
	return feishu.SendWebhookText(ctx, s.feishuWebhook, text)
}

// feishuLibrarySavedNote 与前端 nodesFromFeishuResults 约定：该备注表示独立附件节点。
const feishuLibrarySavedNote = "已保存到个人附件库"

func (s *KnowledgeService) downloadFeishuLibraryFile(ctx context.Context, client *feishu.Client, node feishu.SpaceNode) (*feishu.DownloadedFile, error) {
	if strings.TrimSpace(node.ObjToken) == "" {
		return nil, fmt.Errorf("缺少文件 token，无法从飞书下载")
	}
	switch node.ObjType {
	case "file":
		return client.DownloadDriveFile(ctx, node.ObjToken)
	case "sheet", "bitable":
		return client.ExportToFile(ctx, node.ObjToken, node.ObjType, "xlsx")
	case "mindnote", "slides", "mindmap":
		// 无法转在线文档时，尽量按云文档/云盘文件下载降级为附件。
		if file, err := client.DownloadDriveFile(ctx, node.ObjToken); err == nil {
			return file, nil
		}
		return nil, fmt.Errorf("节点类型 %s 无法下载为附件", node.ObjType)
	default:
		if file, err := client.DownloadDriveFile(ctx, node.ObjToken); err == nil {
			return file, nil
		}
		return nil, fmt.Errorf("暂不支持的节点类型：%s，无法导入个人附件库", node.ObjType)
	}
}

// importFeishuLibraryFile 把飞书下载/导出的文件写入个人附件库，并挂独立附件节点。
// 创建路径与本地「保存为文件」一致：素材库 Save → Create(attachment) → SaveNodeData(files) → 引用。
func (s *KnowledgeService) importFeishuLibraryFile(ctx context.Context, ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, title string, file *feishu.DownloadedFile) (*model.KnowledgeNode, error) {
	if s.mediaLib == nil {
		return nil, fmt.Errorf("个人附件库尚未就绪")
	}
	if file == nil || len(file.Data) == 0 {
		return nil, fmt.Errorf("文件内容为空")
	}
	if len(file.Data) > maxImportBytes {
		return nil, fmt.Errorf("文件超过 %d MB 限制，无法导入", maxImportBytes>>20)
	}
	name := feishuLibraryFilename(title, file)
	saved, err := s.mediaLib.Save(ctx, ownerID, media.SaveInput{
		OriginalName: name,
		MimeType:     file.MimeType,
		ProjectID:    projectID.String(),
		Body:         bytes.NewReader(file.Data),
	})
	if err != nil {
		return nil, fmt.Errorf("写入个人附件库失败: %w", err)
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = name
	}
	icon := "📎"
	if isImageFilename(name) {
		icon = "🖼️"
	}
	node, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID: parentID,
		NodeType: "attachment",
		Title:    title,
		Icon:     icon,
	})
	if err != nil {
		return nil, err
	}
	path := saved.InsertedPath
	if path == "" {
		path = "/media/" + saved.ID
	}
	payload, err := json.Marshal(map[string]any{
		"files": []map[string]any{{
			"path": path,
			"name": name,
			"size": saved.SizeBytes,
			"mime": saved.MimeType,
		}},
	})
	if err != nil {
		return nil, err
	}
	if _, err := s.SaveNodeData(ownerID, projectID, node.ID, "attachment", payload); err != nil {
		return nil, err
	}
	assetID, err := uuid.Parse(saved.ID)
	if err != nil {
		return nil, err
	}
	if err := s.addKnowledgeMediaReference(ownerID, assetID, node.ID, path); err != nil {
		return nil, err
	}
	return node, nil
}

func feishuLibraryFilename(title string, file *feishu.DownloadedFile) string {
	name := ""
	if file != nil {
		name = strings.TrimSpace(file.Name)
	}
	if name == "" {
		name = strings.TrimSpace(title)
	}
	name = filepath.Base(name)
	if name == "" || name == "." || name == ".." {
		name = "飞书文件"
	}
	if filepath.Ext(name) == "" && file != nil {
		if ext := filepath.Ext(file.Name); ext != "" {
			name += ext
		} else if ext := extFromMime(file.MimeType); ext != "" {
			name += ext
		}
	}
	return name
}

func extFromMime(mimeType string) string {
	switch strings.ToLower(strings.TrimSpace(strings.Split(mimeType, ";")[0])) {
	case "application/pdf":
		return ".pdf"
	case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
		return ".xlsx"
	case "application/vnd.ms-excel":
		return ".xls"
	case "image/png":
		return ".png"
	case "image/jpeg":
		return ".jpg"
	case "image/gif":
		return ".gif"
	case "image/webp":
		return ".webp"
	case "text/plain":
		return ".txt"
	default:
		return ""
	}
}

func isImageFilename(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg":
		return true
	default:
		return false
	}
}

// ---------------------------------------------------------------- 按文件导入（不解析）

// AttachmentInput 是「按文件导入」的入参：文件必须已经进入个人附件库。
type AttachmentInput struct {
	Title    string `json:"title"`
	Path     string `json:"path"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	MimeType string `json:"mimeType"`
}

var mediaPathRe = regexp.MustCompile(`^/media/[0-9a-zA-Z-]+$`)

const kbNodeMediaRefType = "kb_node"

// ImportAttachment 把个人附件库里的原始文件挂成左侧「文件展示」节点：
// 正文是一张附件卡片，点开即可在应用内预览，不再做格式转换。
// 附件本身已在个人附件库中；删除左侧节点时不得删除库里的原件。
func (s *KnowledgeService) ImportAttachment(ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, in AttachmentInput) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	path := strings.TrimSpace(in.Path)
	asset, err := s.requireOwnedMediaAsset(ownerID, path)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Filename)
	if name == "" {
		name = strings.TrimSpace(in.Title)
	}
	if name == "" {
		return nil, ErrValidation
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = name
	}
	html := attachmentCardHTML(name, path, in.Size, in.MimeType)
	node, err := s.createImportedNode(ownerID, projectID, parentID, spaceID, "attachment", title, html)
	if err != nil {
		return nil, err
	}
	// 附件信息同时写进节点数据：左侧目录树点开时右侧用附件面板在线预览原件，
	// 而不是只看到一张写着文件名的附件卡片。
	mime := strings.TrimSpace(in.MimeType)
	if mime == "" {
		mime = asset.MimeType
	}
	size := in.Size
	if size <= 0 {
		size = asset.SizeBytes
	}
	payload, err := json.Marshal(map[string]interface{}{
		"files": []map[string]interface{}{
			{"path": path, "name": name, "size": size, "mime": mime},
		},
	})
	if err != nil {
		return nil, err
	}
	if _, err := s.SaveNodeData(ownerID, projectID, node.ID, "attachment", payload); err != nil {
		return nil, err
	}
	if err := s.addKnowledgeMediaReference(ownerID, asset.ID, node.ID, path); err != nil {
		return nil, err
	}
	return node, nil
}

// requireOwnedMediaAsset 确认路径对应的文件已在该用户的个人附件库中。
func (s *KnowledgeService) requireOwnedMediaAsset(ownerID uuid.UUID, path string) (*model.MediaAsset, error) {
	if !mediaPathRe.MatchString(path) {
		return nil, ErrValidation
	}
	id, err := uuid.Parse(strings.TrimPrefix(path, "/media/"))
	if err != nil {
		return nil, ErrValidation
	}
	var asset model.MediaAsset
	err = s.db.Where("id = ? AND user_id = ?", id, ownerID).First(&asset).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, fmt.Errorf("%w: 文件尚未进入个人附件库", ErrValidation)
		}
		return nil, err
	}
	return &asset, nil
}

// MediaNodeInput 是「文件链接节点」的入参：文件必须已经进入个人附件库。
type MediaNodeInput struct {
	ParentID *uuid.UUID `json:"parentId"`
	Title    string     `json:"title"`
	Path     string     `json:"path"`
	Filename string     `json:"filename"`
	Size     int64      `json:"size"`
	MimeType string     `json:"mimeType"`
}

// ImportMediaNode 把个人附件库里的文件挂成左侧「文件链接节点」：
// 不建文档、正文里也没有附件卡片，文件信息写在节点数据里，点开右侧直接预览。
// 附件原件始终留在个人附件库，删除左侧节点只拆引用关系，不删原件。
func (s *KnowledgeService) ImportMediaNode(ownerID, projectID uuid.UUID, spaceID *uuid.UUID, in MediaNodeInput) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	asset, err := s.requireOwnedMediaAsset(ownerID, in.Path)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Filename)
	if name == "" {
		name = strings.TrimSpace(in.Title)
	}
	if name == "" {
		return nil, ErrValidation
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = name
	}
	mime := strings.TrimSpace(in.MimeType)
	if mime == "" {
		mime = asset.MimeType
	}
	icon := "🔗"
	if strings.HasPrefix(strings.ToLower(mime), "image/") {
		icon = "🖼️"
	}
	node, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID: in.ParentID,
		SpaceID:  spaceID,
		NodeType: "attachment",
		Title:    title,
		Icon:     icon,
	})
	if err != nil {
		return nil, err
	}
	payload, err := json.Marshal(map[string]interface{}{
		"files": []map[string]interface{}{
			{"path": in.Path, "name": name, "size": in.Size, "mime": mime},
		},
	})
	if err != nil {
		return nil, err
	}
	if _, err := s.SaveNodeData(ownerID, projectID, node.ID, "attachment", payload); err != nil {
		return nil, err
	}
	if err := s.addKnowledgeMediaReference(ownerID, asset.ID, node.ID, in.Path); err != nil {
		return nil, err
	}
	return node, nil
}

func (s *KnowledgeService) addKnowledgeMediaReference(ownerID, assetID, nodeID uuid.UUID, path string) error {
	if !s.db.Migrator().HasTable(&model.MediaReference{}) {
		return nil
	}
	ref := &model.MediaReference{
		ID:           uuid.New(),
		UserID:       ownerID,
		AssetID:      assetID,
		RefType:      kbNodeMediaRefType,
		RefID:        nodeID.String(),
		InsertedPath: path,
		CreatedAt:    time.Now().UTC(),
	}
	return s.db.Create(ref).Error
}

// attachmentCardHTML 生成附件卡片正文：标题链接 + 元信息。
func attachmentCardHTML(name, path string, size int64, mimeType string) string {
	safeName := escapeHTML(name)
	safePath := escapeHTML(path)
	var b strings.Builder
	b.WriteString(`<p><a href="` + safePath + `" target="_blank" rel="noopener noreferrer nofollow" class="rte-attachment-link rte-link" title="` + safeName + `">📎 ` + safeName + `</a></p>`)
	meta := []string{}
	if size > 0 {
		meta = append(meta, formatFileSize(size))
	}
	if mimeType != "" {
		meta = append(meta, mimeType)
	}
	if len(meta) > 0 {
		b.WriteString("<p>" + escapeHTML(strings.Join(meta, " · ")) + "</p>")
	}
	return b.String()
}

// formatFileSize 把字节数格式化成人看的体积。
func formatFileSize(size int64) string {
	const unit = 1024
	if size < unit {
		return fmt.Sprintf("%d B", size)
	}
	value := float64(size)
	units := []string{"KB", "MB", "GB", "TB"}
	index := -1
	for value >= unit && index < len(units)-1 {
		value /= unit
		index++
	}
	return fmt.Sprintf("%.1f %s", value, units[index])
}
