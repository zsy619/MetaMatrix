package service

import (
	"strings"
	"testing"
)

func TestStripReusableAttrs(t *testing.T) {
	in := `<p data-block-id="b1" data-xref-id='x' data-bookmark-id=bare>` +
		`<img data-target-id="t" data-target-block-id="tb" data-comment-thread="c" data-sync-source="s" ` +
		`data-option="{&quot;a&quot;:1}" data-formula="=A1" data-tex="x^2" data-crop-x="1" data-bg="#fff" colwidth="120">` +
		`</p><span data-block-id>布尔</span>`
	got := stripReusableAttrs(in)
	for _, banned := range []string{
		"data-block-id", "data-xref-id", "data-bookmark-id",
		"data-target-id", "data-target-block-id", "data-comment-thread", "data-sync-source",
	} {
		if containsAttr(got, banned) {
			t.Fatalf("still has %s: %s", banned, got)
		}
	}
	for _, kept := range []string{
		`data-option="{&quot;a&quot;:1}"`, `data-formula="=A1"`, `data-tex="x^2"`,
		`data-crop-x="1"`, `data-bg="#fff"`, `colwidth="120"`,
	} {
		if !strings.Contains(got, kept) {
			t.Fatalf("dropped render attr %s: %s", kept, got)
		}
	}
}

func TestStripReusableAttrsDoesNotPanicOnJunk(t *testing.T) {
	samples := []string{"", "   ", "<p", "data-block-id=\"x\"", "<p data-block-id>", "不是 HTML"}
	for _, sample := range samples {
		_ = stripReusableAttrs(sample)
	}
}

func TestShareHTMLFor(t *testing.T) {
	html := `<p data-block-id="b1" data-option="{}">正文</p>`
	if got := shareHTMLFor(html, "view", true); got != html {
		t.Fatalf("allow copy changed html: %s", got)
	}
	if got := shareHTMLFor(html, "edit", false); got != html {
		t.Fatalf("edit role should keep block ids: %s", got)
	}
	got := shareHTMLFor(html, "view", false)
	if containsAttr(got, "data-block-id") {
		t.Fatalf("view + no copy still has block id: %s", got)
	}
	if !strings.Contains(got, `data-option="{}"`) || !strings.Contains(got, "正文") {
		t.Fatalf("view + no copy dropped render content: %s", got)
	}
	if got := shareHTMLFor(html, "comment", false); containsAttr(got, "data-block-id") {
		t.Fatalf("comment + no copy kept block id: %s", got)
	}
}

func containsAttr(html, name string) bool {
	return strings.Contains(html, name+"=") || strings.Contains(html, name+" ") || strings.Contains(html, name+">")
}
