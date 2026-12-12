package service

// 检索结果上下文：命中句 + 前后各一段。
//
// 之前命中只给一个 ±160 字的窗口，窗口边界经常把句子拦腰截断，
// 用户看到半句话既不知道上下文，也不知道命中在第几句。
// 现在按正文切句，给出命中句本身与前后各一段完整句子。

import (
	"context"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// KnowledgeSearchResult 是一条带上下文的检索结果。
//
// 内嵌 KnowledgeSearchHit 保持老字段不变（nodeId/documentId/title 等全部照旧），
// 外层补三个定位字段：命中句 snippet、前一段 contextBefore、后一段 contextAfter。
type KnowledgeSearchResult struct {
	KnowledgeSearchHit
	// Snippet 覆盖内层的 snippet：这里放「完整命中句」，比 ±160 字窗口更好读。
	Snippet string `json:"snippet"`
	// ContextBefore 是命中句的前一段（没有则为空串）。
	ContextBefore string `json:"contextBefore"`
	// ContextAfter 是命中句的后一段（没有则为空串）。
	ContextAfter string `json:"contextAfter"`
	// MatchStart / MatchEnd 是命中句在正文纯文本里的字符区间（Rune 下标）。
	MatchStart int `json:"matchStart"`
	MatchEnd   int `json:"matchEnd"`
	// Terms 是这条结果命中的关键词，供前端做高亮。
	Terms []string `json:"terms,omitempty"`
}

// searchContext 是一条命中在正文里的定位信息。
type searchContext struct {
	Snippet       string
	ContextBefore string
	ContextAfter  string
	MatchStart    int
	MatchEnd      int
}

// SearchSpaceDSL 按检索 DSL 检索知识库，返回带上下文段落的结果。
//
// 与 SearchSpace 的差别：
//  1. 查询串按 DSL 解析（AND/OR/NOT + 字段限定），条件全部下推到 SQL；
//  2. 每条结果额外给出命中句与前后各一段上下文。
func (s *KnowledgeService) SearchSpaceDSL(
	ownerID uuid.UUID,
	projectID uuid.UUID,
	rawQuery string,
	f KnowledgeSearchFilter,
) ([]KnowledgeSearchResult, error) {
	dsl, err := ParseSearchDSL(rawQuery)
	if err != nil {
		return nil, err
	}
	hits, err := s.searchSpaceExtendedTimeoutDSL(context.Background(), ownerID, &projectID, f, dsl)
	if err != nil {
		return nil, err
	}
	return s.decorateSearchResults(ownerID, hits, searchDSLTerms(dsl))
}

// decorateSearchResults 给命中补上正文上下文。
//
// 正文一次批量取齐（一条查询），命中句在内存里切句定位。
// 条 50 续 36：取正文不再限「搜索者本人拥有」——浏览者也能拿到上下文；
// 但对非所有者/管理员，先按与 redactSearchHitsForHiddenBlocks 相同的角色规则
// 剔除 hidden 块正文，再切句，避免用未剥离正文覆盖已脱敏摘要。
func (s *KnowledgeService) decorateSearchResults(
	ownerID uuid.UUID,
	hits []KnowledgeSearchHit,
	terms []string,
) ([]KnowledgeSearchResult, error) {
	out := make([]KnowledgeSearchResult, 0, len(hits))
	docIDs := make([]uuid.UUID, 0, len(hits))
	seen := map[uuid.UUID]bool{}
	for _, hit := range hits {
		if hit.DocumentID == "" {
			continue
		}
		parsed, err := uuid.Parse(hit.DocumentID)
		if err != nil || seen[parsed] {
			continue
		}
		seen[parsed] = true
		docIDs = append(docIDs, parsed)
	}

	type docBodyMeta struct {
		body      string
		ownerID   uuid.UUID
		projectID *uuid.UUID
	}
	bodies := map[string]docBodyMeta{}
	if len(docIDs) > 0 {
		var rows []model.CanvasDocument
		if err := s.db.Select("id", "owner_user_id", "project_id", "content_text").
			Where("id IN ?", docIDs).Find(&rows).Error; err == nil {
			for _, row := range rows {
				bodies[row.ID.String()] = docBodyMeta{
					body:      row.ContentText,
					ownerID:   row.OwnerUserID,
					projectID: row.ProjectID,
				}
			}
		}
	}
	hiddenByDoc := loadHiddenBlockTextsByDoc(s.db, docIDs)
	roleCache := map[uuid.UUID]string{}

	for _, hit := range hits {
		item := KnowledgeSearchResult{KnowledgeSearchHit: hit}
		if hit.DocumentID != "" {
			meta, ok := bodies[hit.DocumentID]
			if ok {
				body := meta.body
				role := "owner"
				if meta.ownerID != ownerID {
					role = ""
					if meta.projectID != nil {
						if r, cached := roleCache[*meta.projectID]; cached {
							role = r
						} else {
							role = lookupSpaceRole(s.db, ownerID, *meta.projectID)
							roleCache[*meta.projectID] = role
						}
					}
				}
				if !CanViewBlockContent(BlockPermHidden, role) {
					body = stripHiddenBlockTexts(body, hiddenByDoc[hit.DocumentID])
				}
				found := buildSearchContext(body, terms)
				if found.Snippet != "" {
					item.Snippet = found.Snippet
				}
				item.ContextBefore = found.ContextBefore
				item.ContextAfter = found.ContextAfter
				item.MatchStart = found.MatchStart
				item.MatchEnd = found.MatchEnd
			}
		}
		if len(terms) > 0 {
			item.Terms = terms
		}
		out = append(out, item)
	}
	return out, nil
}

// buildSearchContext 在正文里定位命中句。
//
// 命中句 = 关键词覆盖最多的一句；取不到时退回第一句（至少给点上下文）。
func buildSearchContext(contentText string, terms []string) searchContext {
	text := strings.TrimSpace(stripHTML(contentText))
	if text == "" {
		return searchContext{}
	}
	sentences := splitSentencesWithOffset(text)
	if len(sentences) == 0 {
		return searchContext{Snippet: truncateRunes(text, 200)}
	}
	idx := bestSentenceIndex(sentences, terms)
	hit := sentences[idx]
	out := searchContext{
		Snippet:    truncateRunes(hit.Text, 200),
		MatchStart: hit.Start,
		MatchEnd:   hit.End,
	}
	if idx > 0 {
		out.ContextBefore = truncateRunes(sentences[idx-1].Text, 160)
	}
	if idx+1 < len(sentences) {
		out.ContextAfter = truncateRunes(sentences[idx+1].Text, 160)
	}
	return out
}

// bestSentenceIndex 找出关键词覆盖最多的一句的下标。
func bestSentenceIndex(sentences []sentenceSpan, terms []string) int {
	if len(terms) == 0 {
		return 0
	}
	best := 0
	bestScore := -1
	for i, s := range sentences {
		lower := strings.ToLower(s.Text)
		score := 0
		for _, t := range terms {
			t = strings.TrimSpace(t)
			if t == "" {
				continue
			}
			score += strings.Count(lower, strings.ToLower(t))
		}
		if score > bestScore {
			bestScore = score
			best = i
			if score > 0 {
				break
			}
		}
	}
	return best
}

// sentenceSpan 是正文里的一句话及其字符区间。
type sentenceSpan struct {
	Text  string
	Start int
	End   int
}

// splitSentencesWithOffset 按中英文句末标点切句，并保留每句在原文里的字符区间。
//
// 区间用 Rune 下标，便于前端按字符定位（前端拿到的是纯文本，不是 HTML）。
func splitSentencesWithOffset(text string) []sentenceSpan {
	runes := []rune(text)
	var out []sentenceSpan
	start := 0
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		if r != '。' && r != '！' && r != '？' && r != '!' && r != '?' && r != '\n' {
			continue
		}
		// 句末的收尾引号 / 括号算进这一句。
		j := i + 1
		for j < len(runes) && isSentenceTail(runes[j]) {
			j++
		}
		out = appendSentenceSpan(out, runes[start:j], start)
		i = j - 1
		start = j
	}
	if start < len(runes) {
		out = appendSentenceSpan(out, runes[start:], start)
	}
	return out
}

// isSentenceTail 报告这个字符是不是句末的收尾符号。
func isSentenceTail(r rune) bool {
	switch r {
	case '"', '”', '\'', '’', '」', '》', ')', '）':
		return true
	}
	return false
}

// appendSentenceSpan 把一段 rune 切成一句并记下区间（跳过纯空白）。
func appendSentenceSpan(out []sentenceSpan, raw []rune, base int) []sentenceSpan {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return out
	}
lead := len(raw) - len([]rune(strings.TrimLeft(string(raw), " \t\r\n")))
	text := []rune(trimmed)
	return append(out, sentenceSpan{
		Text:  trimmed,
		Start: base + lead,
		End:   base + lead + len(text),
	})
}
