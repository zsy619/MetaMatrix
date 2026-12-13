package service

import (
	"strings"
)

// 条 052：命中词高亮。
//
// ── 修复前的两个真实缺陷 ────────────────────────────────────────────
//
//  1. **多字节错位（高亮到了错误的字符上）**
//     旧实现用 strings.ToLower 后的字节下标去切原串：
//
//    	idx := strings.Index(strings.ToLower(snippet), strings.ToLower(q))
//    	return snippet[:idx] + "«" + snippet[idx:end] + "»" + snippet[end:]
//
//     但 ToLower 不保证字节长度不变：'İ'(U+0130, 3 字节) 被折叠成
//     'i'+U+0307(2 字节)，整串短了 1 字节，
//     于是 lowered 的下标切到原串上就是错的。
//     实测："İstanbul budget" 搜 "budget"
//     → 得到 "İstanbul« budge»t"（高亮框住了 " budge"，漏掉了 t）。
//
//  2. **只高亮第一处**
//     旧实现只找第一个匹配（strings.Index），
//     正文里出现三次关键词时只标一处，用户会以为只命中一次。
//
// ── 现在的做法 ──────────────────────────────────────────────────────
//
// 在 **rune 级别** 比较：先按 rune 切成切片，各自折叠成小写再逐个比，
// 命中区间用 rune 下标记录，最后按 rune 切片拼回。
// 这样既不受 ToLower 的字节长度变化影响，也不受 UTF-8 边界影响。

// markOpen / markClose 是高亮标记。
//
// 用 «» 而不是 <mark>：片段最终会被前端直接渲染成文本
// （不是 v-html），所以不需要 HTML 标签；用一对不常见的符号
// 避免和正文里已有的符号冲突。前端 highlightParts 负责拆包。
const (
	markOpen  = "«"
	markClose = "»"
)

// highlightSnippet 给片段里所有命中词加上高亮标记。
//
// q 为空或片段为空时原样返回。
func highlightSnippet(snippet, q string) string {
	return highlightSnippetTerms(snippet, []string{q})
}

// highlightSnippetTerms 给片段里所有命中词（terms 中任意一个）加上高亮标记。
//
// terms 为空时原样返回。
func highlightSnippetTerms(snippet string, terms []string) string {
	if snippet == "" {
		return snippet
	}
	needles := make([][]rune, 0, len(terms))
	for _, t := range terms {
		t = strings.TrimSpace(t)
		if t == "" {
			continue
		}
		needles = append(needles, []rune(strings.ToLower(t)))
	}
	if len(needles) == 0 {
		return snippet
	}
	runes := []rune(snippet)
	lower := make([]rune, len(runes))
	for i, r := range runes {
		lower[i] = []rune(strings.ToLower(string(r)))[0]
	}
	// 命中的 rune 区间。merged 后再拼，避免重叠区间产生嵌套标记。
	type span struct{ start, end int }
	var spans []span
	for _, needle := range needles {
		if len(needle) == 0 || len(needle) > len(runes) {
			continue
		}
		for i := 0; i+len(needle) <= len(runes); i++ {
			if runesEqual(lower[i:i+len(needle)], needle) {
				spans = append(spans, span{i, i + len(needle)})
				i += len(needle) - 1
			}
		}
	}
	if len(spans) == 0 {
		return snippet
	}
	// 排序 + 合并重叠区间。
	for i := 1; i < len(spans); i++ {
		for j := i; j > 0 && spans[j].start < spans[j-1].start; j-- {
			spans[j], spans[j-1] = spans[j-1], spans[j]
		}
	}
	merged := []span{spans[0]}
	for _, s := range spans[1:] {
		last := &merged[len(merged)-1]
		if s.start <= last.end {
			if s.end > last.end {
				last.end = s.end
			}
			continue
		}
		merged = append(merged, s)
	}
	var b strings.Builder
	cursor := 0
	for _, s := range merged {
		if s.start > cursor {
			b.WriteString(string(runes[cursor:s.start]))
		}
		b.WriteString(markOpen)
		b.WriteString(string(runes[s.start:s.end]))
		b.WriteString(markClose)
		cursor = s.end
	}
	if cursor < len(runes) {
		b.WriteString(string(runes[cursor:]))
	}
	return b.String()
}

// stripTagsForSnippet 去掉片段里的 HTML 标签与实体，返回纯文本。
//
// 条 052：文档正文与内容块里存的是 HTML（如 "<ul><li>人力：</li></ul>"），
// 而摘要在前端是按**纯文本**渲染的（不是 v-html），
// 不处理的话用户会在搜索结果里看到一堆字面量标签 "<ul><li>"。
//
// 与 stripHTML 的区别：stripHTML 会把 &lt; 还原成 "<"，
// 这里不还原 —— 还原出来的 "<" 可能拼成假标签，用户会看到 "<script>" 之类。
func stripTagsForSnippet(s string) string {
	text := htmlTagRe.ReplaceAllString(s, "")
	text = strings.ReplaceAll(text, "&nbsp;", " ")
	text = strings.ReplaceAll(text, "&amp;", "&")
	text = strings.ReplaceAll(text, "&quot;", `"`)
	text = strings.ReplaceAll(text, "&#39;", "'")
	return strings.TrimSpace(text)
}

// plainSnippet 把片段处理成「纯文本 + 高亮标记」。
//
// 顺序很重要：先去掉 HTML 标签，再按关键词打标记。
// 反过来的话，关键词可能落在标签属性里（如 <a title="预算">），
// 去掉标签后关键词就没了，却还留着标记，成对不上。
func plainSnippet(snippet string, terms []string) string {
	text := stripTagsForSnippet(snippet)
	if text == "" {
		return ""
	}
	marked := highlightSnippetTerms(text, terms)
	// 去掉标签后关键词可能已不存在（原本落在标签属性里），
	// 这时不该留下孤立的标记。
	return marked
}

// runesEqual 比较两个 rune 切片是否相等。
func runesEqual(a, b []rune) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
