package service

import (
	"strings"
	"testing"
)

// TestSanitizeHTMLRemovesScript 导入的 HTML 不得保留脚本。
func TestSanitizeHTMLRemovesScript(t *testing.T) {
	got := sanitizeHTML(`<p>正文</p><script>alert('x')</script>`)
	if strings.Contains(got, "script") {
		t.Fatalf("script survived: %s", got)
	}
	if !strings.Contains(got, "正文") {
		t.Fatalf("body text lost: %s", got)
	}
}

// TestSanitizeHTMLRemovesEventHandlers 事件属性必须被剥掉。
func TestSanitizeHTMLRemovesEventHandlers(t *testing.T) {
	got := sanitizeHTML(`<p onclick="steal()" onmouseover="x()">点击</p>`)
	if strings.Contains(got, "onclick") || strings.Contains(got, "onmouseover") {
		t.Fatalf("event handler survived: %s", got)
	}
	if !strings.Contains(got, "点击") {
		t.Fatalf("text lost: %s", got)
	}
}

// TestSanitizeHTMLRemovesDangerousURL 危险协议不得保留。
func TestSanitizeHTMLRemovesDangerousURL(t *testing.T) {
	got := sanitizeHTML(`<a href="javascript:alert(1)">a</a><a href="https://example.com">b</a>`)
	if strings.Contains(got, "javascript:") {
		t.Fatalf("javascript: survived: %s", got)
	}
	if !strings.Contains(got, "https://example.com") {
		t.Fatalf("safe link lost: %s", got)
	}
}

// TestSanitizeHTMLKeepsStructure 文档结构（标题/列表/表格/图片）要保留。
func TestSanitizeHTMLKeepsStructure(t *testing.T) {
	src := `<h1>标题</h1><ul><li>一</li></ul><table><tr><td>格</td></tr></table>` +
		`<img src="https://example.com/a.png" alt="图">`
	got := sanitizeHTML(src)
	for _, want := range []string{"<h1>", "<ul>", "<li>", "<table>", "<td>", "<img"} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %s in %s", want, got)
		}
	}
}

// TestSanitizeHTMLDropsStyleAndIframe 样式块与 iframe 整块丢弃。
func TestSanitizeHTMLDropsStyleAndIframe(t *testing.T) {
	got := sanitizeHTML(`<style>body{display:none}</style><iframe src="https://evil.com"></iframe><p>ok</p>`)
	if strings.Contains(got, "iframe") || strings.Contains(got, "display:none") {
		t.Fatalf("dangerous node survived: %s", got)
	}
	if !strings.Contains(got, "ok") {
		t.Fatalf("text lost: %s", got)
	}
}

// TestParseImportFileSanitizesHTML 导入入口必须走净化。
func TestParseImportFileSanitizesHTML(t *testing.T) {
	_, htmlBody, err := parseImportFile("evil.html", []byte(`<p>hi</p><script>alert(1)</script>`))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if strings.Contains(htmlBody, "script") {
		t.Fatalf("script survived import: %s", htmlBody)
	}
}
