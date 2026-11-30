package service

import (
	"strings"
	"testing"
)

func TestMarkdownToHTMLBlocks(t *testing.T) {
	md := "# 标题\n\n段落文字\n\n- 项目一\n- 项目二\n\n1. 第一\n2. 第二\n\n> 引用一句\n\n| 列 A | 列 B |\n| --- | --- |\n| 1 | 2 |\n\n```go\nfmt.Println()\n```\n"
	html := markdownToHTML(md)
	for _, want := range []string{
		"<h1>标题</h1>",
		"<p>段落文字</p>",
		"<ul><li>项目一</li><li>项目二</li></ul>",
		"<ol><li>第一</li><li>第二</li></ol>",
		"<blockquote><p>引用一句</p></blockquote>",
		"<th>列 A</th>",
		"<td>2</td>",
		"<pre><code>fmt.Println()",
	} {
		if !strings.Contains(html, want) {
			t.Fatalf("missing %q in:\n%s", want, html)
		}
	}
}

func TestMarkdownToHTMLInline(t *testing.T) {
	html := markdownToHTML("**粗体** 与 *斜体*，`代码`，[链接](https://example.com)，~~删除~~")
	for _, want := range []string{
		"<strong>粗体</strong>",
		"<em>斜体</em>",
		"<code>代码</code>",
		`<a href="https://example.com">链接</a>`,
		"<del>删除</del>",
	} {
		if !strings.Contains(html, want) {
			t.Fatalf("missing %q in %s", want, html)
		}
	}
}

func TestMarkdownToHTMLEscapesHTML(t *testing.T) {
	html := markdownToHTML("<script>alert(1)</script>")
	if strings.Contains(html, "<script>") {
		t.Fatalf("html should be escaped: %s", html)
	}
}
