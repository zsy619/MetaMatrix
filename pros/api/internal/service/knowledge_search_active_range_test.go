package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 活跃区间（KB050）的语义：文档在该时间窗内「存在过更新」即命中，
// 而不是「最后更新时间落在窗内」。
//
// 本测试用最典型的反例固定住这条语义：一篇很早创建、但最近才改过的文档，
// 在「某历史窗口内活跃过」的查询里必须能被搜到。
func TestSearchDSLActiveRangeOverlapsOldCreatedRecentlyUpdated(t *testing.T) {
	db, owner, project, svc, fx := buildDSLFixture(t)

	// 基准时刻：所有文档的创建时间都往前挪，模拟「很早以前就建好了」。
	// 注意 fixture 里存的是 document id，要改 kb_nodes 的行得按 document_id 关联。
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	if err := db.Model(&model.KnowledgeNode{}).
		Where("document_id = ?", fx.docA).
		Update("created_at", base).Error; err != nil {
		t.Fatal(err)
	}
	// 最后更新时间挪到「窗口之后」：严格区间会漏掉它，重叠判定应能捞回。
	later := time.Date(2026, 9, 1, 0, 0, 0, 0, time.UTC)
	if err := db.Model(&model.KnowledgeNode{}).
		Where("document_id = ?", fx.docA).
		Update("updated_at", later).Error; err != nil {
		t.Fatal(err)
	}

	// 严格区间（from + to）：updated_at 落在 9 月，窗是 4–7 月 → 不命中。
	titles := searchTitles(t, svc, owner, project.ID, "from:2026-04-01 to:2026-07-01")
	for _, title := range titles {
		if title == "季度预算" {
			t.Fatalf("严格区间不应命中「老建新改」的文档，实际命中 %v", titles)
		}
	}

	// 活跃区间：文档在窗口内存在过更新 → 必须命中。
	titles = searchTitles(t, svc, owner, project.ID, "活跃:2026-04-01..2026-07-01")
	found := false
	for _, title := range titles {
		if title == "季度预算" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("活跃区间应命中「老建新改」的文档，实际命中 %v", titles)
	}
}

// 活跃区间用逗号写法也要能解析。
func TestSearchDSLActiveRangeAcceptsCommaSeparator(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "活跃:2020-01-01,2999-12-31")
	if len(titles) != 3 {
		t.Fatalf("titles = %v", titles)
	}
}

// 中文别名要能识别。
func TestSearchDSLActiveRangeChineseAlias(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "活跃时间:2020-01-01..2999-12-31")
	if len(titles) != 3 {
		t.Fatalf("titles = %v", titles)
	}
}

// 区间写坏时不报错，按「无此条件」处理，不把整条查询废掉。
func TestSearchDSLActiveRangeInvalidValueIsIgnored(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	// 「活跃:不是日期」不是一个可识别的字段值，整条查询退化成关键词查询，
	// 所以结果为空而不是报错 —— 关键是不 panic、不报错。
	titles := searchTitles(t, svc, owner, project.ID, "活跃:不是日期")
	if len(titles) != 0 {
		t.Fatalf("titles = %v", titles)
	}
}

// 端点为空也要被忽略，不能让整条查询失败。
func TestSearchDSLActiveRangeEmptyBoundIsIgnored(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "活跃:..2999-12-31")
	if len(titles) != 0 {
		t.Fatalf("titles = %v", titles)
	}
}

// parseSearchRange 的边界处理：
// 下界取当天零点（不能漏掉第一天），上界取当天最后一刻（不能漏掉当天）。
func TestParseSearchRangeBounds(t *testing.T) {
	start, end, ok := parseSearchRange("2026-04-01..2026-07-01")
	if !ok {
		t.Fatal("expected ok")
	}
	if start.Hour() != 0 || start.Minute() != 0 || start.Second() != 0 {
		t.Fatalf("start = %v，应为当天零点", start)
	}
	if end.Hour() != 23 || end.Minute() != 59 || end.Second() != 59 {
		t.Fatalf("end = %v，应为当天最后一刻", end)
	}
}

// 只给到月时，上界应补到该月最后一天。
func TestParseSearchRangeMonthEnd(t *testing.T) {
	start, end, ok := parseSearchRange("2026-04..2026-07")
	if !ok {
		t.Fatal("expected ok")
	}
	if start.Day() != 1 {
		t.Fatalf("start = %v，应为当月第一天", start)
	}
	if end.Day() != 31 || end.Month() != time.July {
		t.Fatalf("end = %v，应为 7 月最后一天", end)
	}
}

// 上界早于下界时判定为非法。
func TestParseSearchRangeRejectsReversed(t *testing.T) {
	if _, _, ok := parseSearchRange("2026-07-01..2026-04-01"); ok {
		t.Fatal("expected reversed range to be rejected")
	}
}

// 既有 from/to 语义不能被这次改动影响。
func TestSearchDSLRangeClauseUnchanged(t *testing.T) {
	c := &searchCompiler{}
	lower, args := c.rangeClause(time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC), true)
	if lower != "(updated_at >= ?)" || len(args) != 1 {
		t.Fatalf("lower = %q args = %v", lower, args)
	}
	upper, args := c.rangeClause(time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC), false)
	if upper != "(updated_at <= ?)" || len(args) != 1 {
		t.Fatalf("upper = %q args = %v", upper, args)
	}
}

// activeClause 必须编译成重叠判定：updated_at 下界 + created_at 上界。
func TestSearchCompilerActiveClause(t *testing.T) {
	c := &searchCompiler{}
	start := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2026, 7, 1, 23, 59, 59, 0, time.UTC)
	clause, args := c.activeClause(start, end)
	if clause != "(updated_at >= ? AND created_at <= ?)" {
		t.Fatalf("clause = %q", clause)
	}
	if len(args) != 2 || !args[0].(time.Time).Equal(start) || !args[1].(time.Time).Equal(end) {
		t.Fatalf("args = %v", args)
	}
}

// 新字段要能被 DSL 词法/字段切分识别。
func TestSearchDSLParseActiveField(t *testing.T) {
	node, err := ParseSearchDSL("活跃:2026-04-01..2026-07-01")
	if err != nil {
		t.Fatal(err)
	}
	if node == nil || node.Field != SearchFieldActive {
		t.Fatalf("node = %+v", node)
	}
	if node.Value != "2026-04-01..2026-07-01" {
		t.Fatalf("value = %q", node.Value)
	}
}

// 活跃字段是新增的，不能影响既有字段的解析。
func TestSearchDSLParseActiveFieldDoesNotBreakOthers(t *testing.T) {
	node, err := ParseSearchDSL("from:2026-01-01 to:2026-12-31")
	if err != nil {
		t.Fatal(err)
	}
	if node == nil || node.Op != SearchOpAnd || len(node.Children) != 2 {
		t.Fatalf("node = %+v", node)
	}
	if node.Children[0].Field != SearchFieldFrom || node.Children[1].Field != SearchFieldTo {
		t.Fatalf("children = %+v", node.Children)
	}
}

// uuid 引用保持编译通过（fixture 用了 docA 等变量）。
var _ = uuid.Nil
