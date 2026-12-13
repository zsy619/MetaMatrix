package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"
)

// 条 053：检索排序的字段权重。
//
// 关键背景（实测）：**中文场景下 ts_rank 排不出序**。
//
//	ts_rank(to_tsvector('simple','预算'),      plainto_tsquery('simple','预算')) = 0.0608
//	ts_rank(to_tsvector('simple','预算执行'),  plainto_tsquery('simple','预算')) = 0
//
// 因为 simple 配置对中文整词不切分，查询词元与字段词元对不上。
// 所以这里用 ILIKE 语义自己算加权分。

// TestScoreRelevanceTitleBeatsBody 确认标题命中权重高于正文命中。
func TestScoreRelevanceTitleBeatsBody(t *testing.T) {
	titleHit := scoreRelevance(relevanceInput{Title: "季度预算报告"}, []string{"预算"})
	bodyHit := scoreRelevance(relevanceInput{Body: "这里提到了预算这个词"}, []string{"预算"})
	if titleHit <= bodyHit {
		t.Fatalf("标题命中分 %v 应高于正文命中分 %v", titleHit, bodyHit)
	}
	if titleHit <= 0 || bodyHit <= 0 {
		t.Fatalf("命中的分都应大于 0: title=%v body=%v", titleHit, bodyHit)
	}
}

// TestScoreRelevanceFieldOrder 确认字段权重顺序：标题 > 别名 > 摘要 > 正文。
func TestScoreRelevanceFieldOrder(t *testing.T) {
	terms := []string{"预算"}
	title := scoreRelevance(relevanceInput{Title: "预算"}, terms)
	alias := scoreRelevance(relevanceInput{Alias: "预算"}, terms)
	summary := scoreRelevance(relevanceInput{Summary: "预算"}, terms)
	body := scoreRelevance(relevanceInput{Body: "预算"}, terms)
	if !(title > alias && alias > summary && summary > body) {
		t.Fatalf("权重顺序错误: title=%v alias=%v summary=%v body=%v", title, alias, summary, body)
	}
}

// TestScoreRelevanceNoHit 确认不命中时分数为 0。
func TestScoreRelevanceNoHit(t *testing.T) {
	if got := scoreRelevance(relevanceInput{Title: "别的标题"}, []string{"预算"}); got != 0 {
		t.Fatalf("不命中应为 0，得到 %v", got)
	}
}

// TestScoreRelevanceEmptyTerms 确认空词表得 0 分。
func TestScoreRelevanceEmptyTerms(t *testing.T) {
	if got := scoreRelevance(relevanceInput{Title: "预算"}, nil); got != 0 {
		t.Fatalf("空词表应为 0，得到 %v", got)
	}
}

// TestScoreRelevanceCaseInsensitive 确认不区分大小写。
func TestScoreRelevanceCaseInsensitive(t *testing.T) {
	lower := scoreRelevance(relevanceInput{Title: "quarterly budget"}, []string{"BUDGET"})
	upper := scoreRelevance(relevanceInput{Title: "BUDGET report"}, []string{"budget"})
	if lower <= 0 || upper <= 0 {
		t.Fatalf("应忽略大小写: %v %v", lower, upper)
	}
}

// TestScoreRelevanceSubstringMatches 确认子串能命中（中文的关键语义）。
func TestScoreRelevanceSubstringMatches(t *testing.T) {
	// 用户搜「预算」应该命中「预算执行情况」里的「预算」。
	if got := scoreRelevance(relevanceInput{Title: "预算执行情况"}, []string{"预算"}); got <= 0 {
		t.Fatalf("子串应命中，得到 %v", got)
	}
}

// TestHitCountCapsAtMax 确认同一字段里重复命中有上限（避免刷分）。
func TestHitCountCapsAtMax(t *testing.T) {
	many := "预算预算预算预算预算"
	if got := hitCount(many, "预算"); got != int(maxFieldHits) {
		t.Fatalf("命中次数应封顶在 %d，得到 %d", int(maxFieldHits), got)
	}
	one := "预算"
	if got := hitCount(one, "预算"); got != 1 {
		t.Fatalf("单次命中应为 1，得到 %d", got)
	}
	if got := hitCount("", "预算"); got != 0 {
		t.Fatalf("空字段应为 0，得到 %d", got)
	}
}

// TestSearchRelevanceTerms 确认能正确拆出查询词。
func TestSearchRelevanceTerms(t *testing.T) {
	// 普通查询按空白拆词。
	got := searchRelevanceTerms(nil, "预算 报告")
	if len(got) != 2 || got[0] != "预算" || got[1] != "报告" {
		t.Fatalf("拆词错误: %+v", got)
	}
	// 去掉引号与排除符。
	got2 := searchRelevanceTerms(nil, `"预算报告" -草稿`)
	if len(got2) != 2 || got2[0] != "预算报告" || got2[1] != "草稿" {
		t.Fatalf("去引号/排除符错误: %+v", got2)
	}
	// DSL 模式取条件树里的关键词。
	dsl, err := ParseSearchDSL("预算 tag:财务")
	if err != nil {
		t.Fatal(err)
	}
	got3 := searchRelevanceTerms(dsl, "预算 tag:财务")
	if len(got3) != 1 || got3[0] != "预算" {
		t.Fatalf("DSL 关键词错误: %+v", got3)
	}
}

// TestScoreRelevanceMultipleTerms 确认多个词是累加关系。
func TestScoreRelevanceMultipleTerms(t *testing.T) {
	one := scoreRelevance(relevanceInput{Title: "预算"}, []string{"预算"})
	two := scoreRelevance(relevanceInput{Title: "预算 报告"}, []string{"预算", "报告"})
	if two <= one {
		t.Fatalf("多词得分应更高: one=%v two=%v", one, two)
	}
}

// TestSearchRanksTitleMatchFirst 确认标题命中的文档排在正文命中之前（条 053）。
//
// 这是排序改动最核心的不变量：
// 「标题就叫《预算报告》」应该排在「正文第 5000 字提到预算」的前面。
func TestSearchRanksTitleMatchFirst(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	// 文档 A：标题命中「预算」。
	nodeA, err := svc.CreateDocWithNode(owner, project.ID, nil, "季度预算报告", "📄")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CanvasDocument{}).Where("id = ?", *nodeA.DocumentID).
		Update("content_text", "正文里完全没有那个词").Error; err != nil {
		t.Fatal(err)
	}
	// 文档 B：标题不含「预算」，正文含（且更新时间更新 —— 老实现会把它排前面）。
	nodeB, err := svc.CreateDocWithNode(owner, project.ID, nil, "年终总结", "📄")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CanvasDocument{}).Where("id = ?", *nodeB.DocumentID).
		Update("content_text", "正文深处才提到预算这件事").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Table("kb_nodes").Where("id = ?", nodeB.ID).
		Update("updated_at", time.Now().UTC().Add(time.Hour)).Error; err != nil {
		t.Fatal(err)
	}

	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "预算", Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) < 2 {
		t.Fatalf("应至少命中 2 条: %+v", hits)
	}
	if hits[0].Title != "季度预算报告" {
		t.Fatalf("标题命中的应排第一，实际第一是 %q（分数 %v）", hits[0].Title, hits[0].Score)
	}
	if hits[0].Score <= hits[1].Score {
		t.Fatalf("标题命中的分应更高: %v vs %v", hits[0].Score, hits[1].Score)
	}
}
