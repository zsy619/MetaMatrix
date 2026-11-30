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
func (s *KnowledgeService) ImportFile(ownerID, projectID uuid.UUID, parentID *uuid.UUID, filename string, data []byte) (*model.KnowledgeNode, error) {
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
	return s.createImportedDoc(ownerID, projectID, parentID, title, html)
}

// createImportedDoc 建文档 + 目录节点的公共路径（导入与飞书同步共用）。
func (s *KnowledgeService) createImportedDoc(ownerID, projectID uuid.UUID, parentID *uuid.UUID, title, html string) (*model.KnowledgeNode, error) {
	return s.createImportedNode(ownerID, projectID, parentID, "doc", title, html)
}

// createImportedNode 建一篇文档并挂到目录树上；nodeType 决定左侧展示类型（doc / attachment）。
func (s *KnowledgeService) createImportedNode(ownerID, projectID uuid.UUID, parentID *uuid.UUID, nodeType, title, html string) (*model.KnowledgeNode, error) {
	payload, err := json.Marshal(map[string]interface{}{"type": "doc", "html": html})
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
		return base, string(data), nil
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

// ErrFeishuNotConfigured 表示还没配置飞书应用凭证。
var ErrFeishuNotConfigured = errors.New("feishu app is not configured")

// FeishuImportResult 是单个飞书节点的导入结果。
type FeishuImportResult struct {
	Title  string `json:"title"`
	Token  string `json:"token"`
	NodeID string `json:"nodeId"`
	Error  string `json:"error"`
	// Note 说明「没导入」的原因（非文档节点、内容为空等）。
	Note string `json:"note"`
}

// ImportFeishuSpace 把飞书知识空间整棵树导入知识库，并保持目录层级。
//
// 目录节点在知识库里建成文件夹，其子文档挂在文件夹下；文档节点取正文转成 HTML。
func (s *KnowledgeService) ImportFeishuSpace(ctx context.Context, ownerID, projectID uuid.UUID, spaceToken string, parentID *uuid.UUID) ([]FeishuImportResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if !s.FeishuConfigured() {
		return nil, ErrFeishuNotConfigured
	}
	client := feishu.New(s.feishuAppID, s.feishuAppSecret)
	if s.feishuBaseURL != "" {
		client.BaseURL = s.feishuBaseURL
	}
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
			// 在线文档（新版 docx / 旧版 doc）走与本地文档上传相同的 createImportedDoc。
			// 文件 / 表格等暂时还不能落到个人附件库（服务端没有飞书文件下载与素材库写入通道）。
			if node.ObjType != "" && node.ObjType != "docx" && node.ObjType != "doc" {
				result.Note = "暂不支持的节点类型：" + node.ObjType
				results = append(results, result)
				continue
			}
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
			created, err := s.createImportedDoc(ownerID, projectID, parent, title, html)
			if err != nil {
				result.Error = err.Error()
				results = append(results, result)
				continue
			}
			result.NodeID = created.ID.String()
			results = append(results, result)
		}
		return nil
	}
	if err := walk("", parentID, 0); err != nil {
		return nil, err
	}
	return results, nil
}

// ImportFeishuDocs 批量导入飞书在线文档：一次可给多个链接或 token。
func (s *KnowledgeService) ImportFeishuDocs(ctx context.Context, ownerID, projectID uuid.UUID, links []string, parentID *uuid.UUID) ([]FeishuImportResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if !s.FeishuConfigured() {
		return nil, ErrFeishuNotConfigured
	}
	if len(links) == 0 || len(links) > 50 {
		return nil, ErrValidation
	}
	client := feishu.New(s.feishuAppID, s.feishuAppSecret)
	if s.feishuBaseURL != "" {
		client.BaseURL = s.feishuBaseURL
	}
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
		created, err := s.createImportedDoc(ownerID, projectID, parentID, title, markdownToHTML(content))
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
func (s *KnowledgeService) ImportFeishuDoc(ctx context.Context, ownerID, projectID uuid.UUID, docToken string, parentID *uuid.UUID) (*model.KnowledgeNode, error) {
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
	client := feishu.New(s.feishuAppID, s.feishuAppSecret)
	if s.feishuBaseURL != "" {
		client.BaseURL = s.feishuBaseURL
	}
	content, err := client.DocContent(ctx, token)
	if err != nil {
		return nil, err
	}
	title := "飞书文档 " + token
	return s.createImportedDoc(ownerID, projectID, parentID, title, markdownToHTML(content))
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
func (s *KnowledgeService) ImportAttachment(ownerID, projectID uuid.UUID, parentID *uuid.UUID, in AttachmentInput) (*model.KnowledgeNode, error) {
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
	node, err := s.createImportedNode(ownerID, projectID, parentID, "attachment", title, html)
	if err != nil {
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
