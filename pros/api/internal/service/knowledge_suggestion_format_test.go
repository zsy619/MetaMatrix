package service

import (
	"strings"
	"testing"
)

// 条 013：格式变更（format）建议的接受 / 拒绝语义。
func TestHTMLWithoutSuggestionMarksFormatKind(t *testing.T) {
	html := `<p>前<span data-suggestion="format" data-suggestion-id="f1" data-suggestion-tags="strong">加粗</span>后</p>`
	if got := HTMLWithoutSuggestionMarks(html, "accept"); got != `<p>前<strong>加粗</strong>后</p>` {
		t.Fatalf("accept = %q", got)
	}
	if got := HTMLWithoutSuggestionMarks(html, "reject"); got != `<p>前加粗后</p>` {
		t.Fatalf("reject = %q", got)
	}
}

func TestHTMLWithoutSuggestionMarksFormatMultipleTags(t *testing.T) {
	html := `<p><span data-suggestion="format" data-suggestion-tags="strong,em">两样</span></p>`
	got := HTMLWithoutSuggestionMarks(html, "accept")
	if !strings.Contains(got, "<strong>") || !strings.Contains(got, "<em>") {
		t.Fatalf("accept = %q, want both strong and em", got)
	}
}

func TestHTMLWithoutSuggestionMarksFormatAlreadyTagged(t *testing.T) {
	// 已经有 <strong> 的内容不该被套两层。
	html := `<p><span data-suggestion="format" data-suggestion-tags="strong"><strong>粗</strong></span></p>`
	got := HTMLWithoutSuggestionMarks(html, "accept")
	if strings.Count(got, "<strong>") != 1 {
		t.Fatalf("accept = %q, want exactly one <strong>", got)
	}
}

func TestHTMLWithoutSuggestionMarkByIDFormat(t *testing.T) {
	html := `<p>A<span data-suggestion="format" data-suggestion-id="f1" data-suggestion-tags="strong">B</span>C</p>`
	got, n := HTMLWithoutSuggestionMarkByID(html, "accept", "f1")
	if n != 1 {
		t.Fatalf("decided = %d, want 1", n)
	}
	if got != `<p>A<strong>B</strong>C</p>` {
		t.Fatalf("accept = %q", got)
	}
}

// 条 013：按 changeGroupId 整组接受 / 拒绝。
func TestHTMLWithoutSuggestionMarkByGroup(t *testing.T) {
	html := `<p><span data-suggestion="insert" data-suggestion-id="s1" data-suggestion-group="g1">甲</span>` +
		`<span data-suggestion="insert" data-suggestion-id="s2" data-suggestion-group="g1">乙</span>` +
		`<span data-suggestion="insert" data-suggestion-id="s3" data-suggestion-group="g2">丙</span></p>`
	got, n := HTMLWithoutSuggestionMarkByID(html, "reject", "g1")
	if n != 2 {
		t.Fatalf("decided = %d, want 2", n)
	}
	// g1 被拒绝（文字去掉），g2 原样保留标记。
	if strings.Contains(got, "甲") || strings.Contains(got, "乙") {
		t.Fatalf("reject g1 = %q, want 甲乙 removed", got)
	}
	if !strings.Contains(got, `data-suggestion-id="s3"`) {
		t.Fatalf("reject g1 = %q, want g2 preserved", got)
	}
}

func TestListSuggestionIDsInHTMLIncludesFormat(t *testing.T) {
	html := `<p><span data-suggestion="format" data-suggestion-id="f1" data-suggestion-tags="strong">x</span></p>`
	ids := ListSuggestionIDsInHTML(html)
	if len(ids) != 1 || ids[0] != "f1" {
		t.Fatalf("ids = %v, want [f1]", ids)
	}
}
