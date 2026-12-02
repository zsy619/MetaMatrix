package service

// 问答引用精确到句。
//
// 之前答案只到文档级（documentId + 一段 snippet），
// 前端只能把文档打开让用户自己找。现在每条答案额外给出：
//  1. 命中句原文（quote）；
//  2. 命中句在正文纯文本里的字符区间（start / end），前端据此高亮；
//  3. 命中块 id（能对上块时给，对不上就留空）。

import (
	"sort"
	"strings"

	"github.com/google/uuid"
)

// KnowledgeCitation 是一段可定位的引用。
type KnowledgeCitation struct {
	DocID string `json:"docId"`
	// Quote 是被引用的原句。
	Quote string `json:"quote"`
	// Start / End 是原句在正文纯文本里的字符区间（Rune 下标）。
	Start int `json:"start"`
	End   int `json:"end"`
	// BlockID 是命中所在的块 id：对不上时留空，前端退化成纯文本高亮。
	BlockID string `json:"blockId,omitempty"`
}

// KnowledgeAnswerCited 是带句子级定位的问答答案。
//
// 内嵌 KnowledgeAnswer，老字段（documentId/title/snippet/score/source/confidence）保持不变。
type KnowledgeAnswerCited struct {
	KnowledgeAnswer
	// Citations 是这条答案的引用定位，通常 1~2 条。
	Citations []KnowledgeCitation `json:"citations"`
}

// AskSpaceCited 在知识空间内问答，返回带句子级定位的答案。
func (s *KnowledgeService) AskSpaceCited(
	ownerID uuid.UUID,
	projectID uuid.UUID,
	question string,
	limit int,
) ([]KnowledgeAnswerCited, error) {
	answers, err := s.askSpace(ownerID, &projectID, question, limit)
	if err != nil {
		return nil, err
	}
	return s.citeAnswers(ownerID, answers, question), nil
}

// citeAnswers 给答案补上句子级引用。
func (s *KnowledgeService) citeAnswers(
	ownerID uuid.UUID,
	answers []KnowledgeAnswer,
	question string,
) []KnowledgeAnswerCited {
	terms := tokenize(question)
	docIDs := make([]uuid.UUID, 0, len(answers))
	for _, a := range answers {
		if id, err := uuid.Parse(a.DocumentID); err == nil {
			docIDs = append(docIDs, id)
		}
	}
	bodies := s.docBodies(ownerID, docIDs)
	out := make([]KnowledgeAnswerCited, 0, len(answers))
	for _, a := range answers {
		item := KnowledgeAnswerCited{KnowledgeAnswer: a}
		body, ok := bodies[a.DocumentID]
		if ok {
			item.Citations = buildAnswerCitations(a.DocumentID, body, terms)
		}
		out = append(out, item)
	}
	return out
}

// buildAnswerCitations 在正文里挑出与问题最相关的两句。
func buildAnswerCitations(docID, body string, terms []string) []KnowledgeCitation {
	text := strings.TrimSpace(stripHTML(body))
	if text == "" || len(terms) == 0 {
		return []KnowledgeCitation{}
	}
	sentences := splitSentencesWithOffset(text)
	if len(sentences) == 0 {
		return []KnowledgeCitation{}
	}
	type scored struct {
		span  sentenceSpan
		score int
	}
	ranked := make([]scored, 0, len(sentences))
	for _, span := range sentences {
		lower := strings.ToLower(span.Text)
		score := 0
		for _, t := range terms {
			if t == "" {
				continue
			}
			score += strings.Count(lower, strings.ToLower(t))
		}
		ranked = append(ranked, scored{span: span, score: score})
	}
	sort.SliceStable(ranked, func(i, j int) bool { return ranked[i].score > ranked[j].score })
	// 最多给两条：命中句 + 次优句（不与第一条重叠）。
	out := []KnowledgeCitation{}
	for _, item := range ranked {
		if item.score <= 0 || len(out) >= 2 {
			break
		}
		overlap := false
		for _, exist := range out {
			if item.span.Start < exist.End && exist.Start < item.span.End {
				overlap = true
				break
			}
		}
		if overlap {
			continue
		}
		out = append(out, KnowledgeCitation{
			DocID: docID,
			Quote: item.span.Text,
			Start: item.span.Start,
			End:   item.span.End,
		})
	}
	return out
}
