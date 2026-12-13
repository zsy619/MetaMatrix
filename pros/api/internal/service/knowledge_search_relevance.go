package service

import (
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 条 053：检索排序的字段权重。
//
// ── 为什么不用 ts_rank ────────────────────────────────────────────
//
// 清单原方案是「建 setweight 合成列 + ts_rank 用权重数组」。
// **实测发现这条路在中文下走不通**（PostgreSQL 16.15）：
//
//	ts_rank(to_tsvector('simple','预算'),      plainto_tsquery('simple','预算')) = 0.0608
//	ts_rank(to_tsvector('simple','预算执行'),  plainto_tsquery('simple','预算')) = 0
//	ts_rank(to_tsvector('simple','个人年工作总结'), plainto_tsquery('simple','预算')) = 0
//
// 原因：simple 配置对中文**整词不切分**
// （to_tsvector('simple','预算执行') → '预算执行':1），
// 而 plainto_tsquery('simple','预算') → '预算'，
// 两者词元对不上 → 永远不匹配 → 排名恒为 0。
//
// 也就是说：**中文场景下 ts_rank 根本排不出序**，
// 只有「查询词恰好等于整个字段值」时才有分。
//
// ── 现在的做法 ────────────────────────────────────────────────────
//
// 用 ILIKE 做「是否命中」的判定，自己算加权分：
//
//	score = Σ (字段权重) × (该字段命中次数)
//
// 权重（对齐 Meilisearch 的 searchableAttributes 顺序语义）：
//
//	A 标题      —— 标题命中权重最高
//	B 标签/别名 —— 次之
//	C 摘要      —— 再次
//	D 正文      —— 最低（正文命中最不值钱，但也算数）
//
// 之所以不用 ts_rank：ILIKE 是子串匹配，正好符合中文检索的实际语义
// （用户搜「预算」应该命中「预算执行情况」里的「预算」），
// 而 ts_rank 在 simple 配置下做不到这一点。

// 字段权重（条 053）。
const (
	weightTitle   = 8.0
	weightAlias   = 5.0
	weightSummary = 3.0
	weightBody    = 1.0
	// 权重上限：一条文档在同一字段里命中很多次也不该无限加分，
	// 否则「正文里重复 100 次的词」会盖过标题命中。
	maxFieldHits = 3.0
)

// relevanceInput 是算相关性分需要的原始字段。
type relevanceInput struct {
	Title   string
	Summary string
	Alias   string
	Body    string
}

// scoreRelevance 算一条文档对某个查询词的相关性分。
//
// terms 是查询词（已去掉引号等语法）。任一词命中即得分（OR 语义），
// 因为检索本身是「命中即召回」，排序只在已召回的集合里做。
//
// 返回 0 表示完全不匹配（调用方可以据此过滤）。
func scoreRelevance(in relevanceInput, terms []string) float64 {
	if len(terms) == 0 {
		return 0
	}
	total := 0.0
	for _, term := range terms {
		term = strings.TrimSpace(term)
		if term == "" {
			continue
		}
		// 一个词在多个字段都命中时，取**最高**的那个字段权重
		// （而不是累加）—— 累加会让「标题+正文都命中」压过
		// 「标题命中但正文没命中」，不符合「标题更值钱」的直觉。
		best := 0.0
		if hitCount(in.Title, term) > 0 && weightTitle > best {
			best = weightTitle
		}
		if hitCount(in.Alias, term) > 0 && weightAlias > best {
			best = weightAlias
		}
		if hitCount(in.Summary, term) > 0 && weightSummary > best {
			best = weightSummary
		}
		if hitCount(in.Body, term) > 0 && weightBody > best {
			best = weightBody
		}
		total += best
	}
	return total
}

// hitCount 数一个字段里出现了几次该词（不区分大小写）。
func hitCount(field, term string) int {
	if field == "" || term == "" {
		return 0
	}
	lower := strings.ToLower(field)
	needle := strings.ToLower(term)
	count := 0
	for {
		idx := strings.Index(lower, needle)
		if idx < 0 {
			break
		}
		count++
		lower = lower[idx+len(needle):]
		if count >= int(maxFieldHits) {
			break
		}
	}
	return count
}

// nodeDocIDs 取出节点们关联的文档 id（去重）。
func nodeDocIDs(nodes []model.KnowledgeNode) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	out := make([]uuid.UUID, 0, len(nodes))
	for _, n := range nodes {
		if n.DocumentID == nil || seen[*n.DocumentID] {
			continue
		}
		seen[*n.DocumentID] = true
		out = append(out, *n.DocumentID)
	}
	return out
}

// searchRelevanceTerms 取出用于算相关性的查询词。
//
// DSL 模式取条件树里的关键词；非 DSL 模式把查询串按空白拆词
// （并去掉引号与排除符）。
func searchRelevanceTerms(dsl *SearchNode, query string) []string {
	if dsl != nil {
		return searchDSLTerms(dsl)
	}
	var out []string
	for _, tok := range splitSearchTokens(strings.TrimSpace(query)) {
		tok = strings.TrimSpace(tok)
		if tok == "" || tok == "|" {
			continue
		}
		tok = strings.TrimPrefix(tok, "-")
		tok = strings.Trim(tok, "\"“”")
		tok = strings.TrimSpace(tok)
		if tok == "" {
			continue
		}
		out = append(out, tok)
	}
	return out
}

// nodeRelevance 算一个节点的相关性分。
//
// bodies 是文档 id → 正文 的映射（批量取一次，避免 N+1）。
func (s *KnowledgeService) nodeRelevance(n model.KnowledgeNode, bodies map[string]string, terms []string) float64 {
	in := relevanceInput{
		Title:   n.Title,
		Summary: n.Summary,
		Alias:   n.Alias,
	}
	if n.DocumentID != nil {
		in.Body = bodies[n.DocumentID.String()]
	}
	return scoreRelevance(in, terms)
}
