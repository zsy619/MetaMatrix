package service

import (
	"strings"
	"testing"
)

// 条 052：命中词高亮。
//
// 修复前的两个真实缺陷：
//  1. 多字节错位：旧实现用 strings.ToLower 后的字节下标切原串，
//     而 ToLower 不保证字节长度不变（'İ' U+0130 折叠成 'i'+U+0307，3 字节 → 2 字节），
//     于是下标错位，高亮到了错误的字符上。
//  2. 只标第一处：正文里出现多次关键词时只标一处。

// TestHighlightSnippetRuneSafe 确认多字节场景下高亮框住的是正确的词。
func TestHighlightSnippetRuneSafe(t *testing.T) {
	cases := []struct {
		name string
		in   string
		q    string
		want string
	}{
		{"中文", "本季度预算超支", "预算", "本季度«预算»超支"},
		{"英文大小写", "Budget Exceeded", "budget", "«Budget» Exceeded"},
		{"土耳其 I 折叠", "İstanbul budget", "budget", "İstanbul «budget»"},
		{"重音字符", "ÄÖÜ Budget", "budget", "ÄÖÜ «Budget»"},
		{"无命中", "no match here", "zzz", "no match here"},
		{"空查询", "abc", "", "abc"},
		{"空片段", "", "abc", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := highlightSnippet(tc.in, tc.q); got != tc.want {
				t.Fatalf("highlightSnippet(%q, %q) = %q, want %q", tc.in, tc.q, got, tc.want)
			}
		})
	}
}

// TestHighlightSnippetMarksAll 确认所有出现位置都被标记（不只是第一处）。
func TestHighlightSnippetMarksAll(t *testing.T) {
	got := highlightSnippet("预算一，预算二，预算三", "预算")
	want := "«预算»一，«预算»二，«预算»三"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// TestHighlightSnippetTerms 确认多个关键词都能标记。
func TestHighlightSnippetTerms(t *testing.T) {
	got := highlightSnippetTerms("预算和费用都要看", []string{"预算", "费用"})
	if !strings.Contains(got, "«预算»") || !strings.Contains(got, "«费用»") {
		t.Fatalf("两个关键词都应被标记: %q", got)
	}
}

// TestHighlightSnippetOverlapping 确认重叠区间不会产生嵌套标记。
func TestHighlightSnippetOverlapping(t *testing.T) {
	// "知识库" 与 "知识" 重叠。
	got := highlightSnippetTerms("知识库管理", []string{"知识库", "知识"})
	if strings.Count(got, "«") != 1 || strings.Count(got, "»") != 1 {
		t.Fatalf("重叠区间应合并成一处: %q", got)
	}
	if !strings.Contains(got, "«知识库»管理") {
		t.Fatalf("应取更长的匹配: %q", got)
	}
}

// TestHighlightSnippetPreservesText 确认标记之外的内容原样保留。
func TestHighlightSnippetPreservesText(t *testing.T) {
	in := "第一段 «原样» 保留"
	got := highlightSnippet(in, "找不到")
	if got != in {
		t.Fatalf("未命中时不应改动内容: %q", got)
	}
}

// TestPlainSnippetStripsHTML 确认摘要里的 HTML 标签被去掉（前端按纯文本渲染）。
func TestPlainSnippetStripsHTML(t *testing.T) {
	got := plainSnippet(`<ul><li>人力：</li><li>预算：</li></ul>`, []string{"预算"})
	if strings.Contains(got, "<") || strings.Contains(got, ">") {
		t.Fatalf("摘要不应含 HTML 标签: %q", got)
	}
	if !strings.Contains(got, "«预算»") {
		t.Fatalf("关键词仍应被标记: %q", got)
	}
}

// TestPlainSnippetKeywordInAttribute 确认关键词落在标签属性里时不会留下孤立标记。
func TestPlainSnippetKeywordInAttribute(t *testing.T) {
	// "预算" 只出现在 title 属性里，去掉标签后正文里没有这个词。
	got := plainSnippet(`<a title="预算">点击这里</a>`, []string{"预算"})
	if strings.Contains(got, "«") || strings.Contains(got, "»") {
		t.Fatalf("关键词已随标签消失，不应留下标记: %q", got)
	}
	if !strings.Contains(got, "点击这里") {
		t.Fatalf("正文应保留: %q", got)
	}
}

// TestPlainSnippetEntities 确认常见实体被还原。
func TestPlainSnippetEntities(t *testing.T) {
	got := plainSnippet("A&nbsp;B &amp; C", nil)
	if got != "A B & C" {
		t.Fatalf("实体还原错误: %q", got)
	}
}
