package service

import (
	"bytes"
	"strings"

	"golang.org/x/net/html"
)

// 导入 HTML 的净化规则。
//
// 导入的 HTML 会被当作富文本正文存进知识库，最终在浏览器里渲染。
// 如果原样落库，<script>、on* 事件、javascript: 协议都会变成存储型 XSS。
// 这里用"白名单 + 属性白名单"的方式净化：结构与文字保留，危险节点丢弃。

// allowedHTMLTags 是允许保留的标签。
var allowedHTMLTags = map[string]bool{
	"p": true, "br": true, "hr": true, "div": true, "span": true, "section": true,
	"article": true, "header": true, "footer": true, "main": true, "aside": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"ul": true, "ol": true, "li": true, "dl": true, "dt": true, "dd": true,
	"strong": true, "b": true, "em": true, "i": true, "u": true, "s": true,
	"strike": true, "sub": true, "sup": true, "mark": true, "small": true,
	"blockquote": true, "pre": true, "code": true, "kbd": true, "samp": true,
	"table": true, "thead": true, "tbody": true, "tfoot": true, "tr": true,
	"td": true, "th": true, "caption": true, "colgroup": true, "col": true,
	"figure": true, "figcaption": true, "a": true, "img": true,
}

// droppedHTMLTags 是"连内容一起丢掉"的标签：里面的文本本身也是代码。
var droppedHTMLTags = map[string]bool{
	"script": true, "style": true, "iframe": true, "object": true, "embed": true,
	"applet": true, "noscript": true, "template": true, "svg": true, "math": true,
	"form": true, "button": true, "select": true, "option": true, "textarea": true,
	"link": true, "meta": true, "base": true, "frame": true, "frameset": true,
}

// allowedHTMLAttrs 是允许保留的属性（不含事件与样式）。
var allowedHTMLAttrs = map[string]bool{
	"href": true, "src": true, "alt": true, "title": true, "lang": true, "dir": true,
	"colspan": true, "rowspan": true, "start": true, "width": true, "height": true,
	"target": true, "rel": true, "type": true, "open": true, "value": true,
}

// sanitizeHTML 净化一段 HTML，返回可安全落库并渲染的正文。
//
// 注意：这不是"转义"，而是"删掉危险部分"——保留标题、列表、表格、图片、代码
// 等文档结构，只丢脚本、事件属性与危险协议。
func sanitizeHTML(input string) string {
	if strings.TrimSpace(input) == "" {
		return ""
	}
	doc, err := html.Parse(bytes.NewReader([]byte(input)))
	if err != nil {
		// 解析失败时宁可退化成纯文本，也不要把原文直接落库。
		return html.EscapeString(stripTags(input))
	}

	body := findBody(doc)
	if body == nil {
		body = doc
	}
	sanitizeNode(body)

	var buf bytes.Buffer
	if err := html.Render(&buf, body); err != nil {
		return html.EscapeString(stripTags(input))
	}
	return buf.String()
}

// sanitizeNode 递归净化节点树。
func sanitizeNode(node *html.Node) {
	for child := node.FirstChild; child != nil; {
		next := child.NextSibling
		switch child.Type {
		case html.CommentNode:
			node.RemoveChild(child)
		case html.ElementNode:
			name := strings.ToLower(child.Data)
			if droppedHTMLTags[name] {
				// 连内容一起丢（script/style 里的文本不是正文）。
				node.RemoveChild(child)
				child = next
				continue
			}
			if !allowedHTMLTags[name] {
				// 不认识的标签：保留它的子节点（unwrap），不丢内容。
				for sub := child.FirstChild; sub != nil; {
					subNext := sub.NextSibling
					node.InsertBefore(sub, child)
					sub = subNext
				}
				node.RemoveChild(child)
				child = next
				continue
			}
			sanitizeAttrs(child)
			sanitizeNode(child)
		default:
			sanitizeNode(child)
		}
		child = next
	}
}

// sanitizeAttrs 只保留白名单属性，并校验 href / src 的协议。
func sanitizeAttrs(node *html.Node) {
	var kept []html.Attribute
	for _, attr := range node.Attr {
		key := strings.ToLower(attr.Key)
		if strings.HasPrefix(key, "on") {
			continue
		}
		if key == "style" {
			continue
		}
		if !allowedHTMLAttrs[key] {
			continue
		}
		switch key {
		case "href":
			if !safeURL(attr.Val, false) {
				continue
			}
		case "src":
			if !safeURL(attr.Val, true) {
				continue
			}
		}
		kept = append(kept, html.Attribute{Key: key, Val: attr.Val})
	}
	node.Attr = kept
}

// safeURL 判断链接协议是否安全。
//
// 允许：http/https/mailto/tel/相对地址/锚点；
// src 只额外允许 data:image/*（base64 内联图片）。
func safeURL(raw string, isSrc bool) bool {
	value := strings.TrimSpace(raw)
	if value == "" {
		return false
	}
	lower := strings.ToLower(value)
	if strings.HasPrefix(lower, "data:") {
		if !isSrc {
			return false
		}
		return strings.HasPrefix(lower, "data:image/") &&
			!strings.HasPrefix(lower, "data:image/svg")
	}
	// 协议相对地址与相对地址都是安全的。
	if strings.HasPrefix(value, "//") || strings.HasPrefix(value, "/") ||
		strings.HasPrefix(value, "#") || strings.HasPrefix(value, "?") {
		return true
	}
	idx := strings.Index(lower, ":")
	if idx < 0 {
		// 没有协议的相对地址。
		return true
	}
	scheme := lower[:idx]
	switch scheme {
	case "http", "https", "mailto", "tel":
		return true
	default:
		return false
	}
}

// findBody 找到解析结果里的 <body> 节点。
func findBody(node *html.Node) *html.Node {
	if node == nil {
		return nil
	}
	if node.Type == html.ElementNode && node.Data == "body" {
		return node
	}
	for child := node.FirstChild; child != nil; child = child.NextSibling {
		if found := findBody(child); found != nil {
			return found
		}
	}
	return nil
}
