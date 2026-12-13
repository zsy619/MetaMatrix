package service

import (
	"testing"

	"github.com/google/uuid"
)

// 条 051：检索高级语法在**实际 HTTP 路径**上的端到端行为。
//
// 关键点：/projects/:id/knowledge/search 这个接口走的是
// SearchSpaceDSL → ParseSearchDSL → searchCompiler，
// 而不是 SearchSpace（dsl == nil 的老路径）。
// 所以这里的测试必须打 DSL 路径，否则测不到用户真正用的那条链路。
//
// 修复前（实测 ParseSearchDSL 的输出）：
//
//	"预算 | 费用"   => and[leaf(keyword=预算) leaf(keyword=|) leaf(keyword=费用)]
//	                  → 竖线被当成普通词，三个条件 AND 起来 → 匹配不到任何东西
//	"-草稿"          => leaf(keyword=草稿)
//	                  → 取反标志被丢掉 → 搜「草稿」而不是「排除草稿」（语义相反！）
//	"知*"            => leaf(keyword=知*)
//	                  → '%知*%' 字面匹配 → 前缀查询失效
//	"folder:产品"    => leaf(keyword=folder:产品)
//	                  → 整串当关键词 → 永远搜不到

// dslSearchTitles 走 DSL 路径检索，返回命中的文档标题集合。
func dslSearchTitles(t *testing.T, svc *KnowledgeService, owner, projectID uuid.UUID, query string) []string {
	t.Helper()
	rows, err := svc.SearchSpaceDSL(owner, projectID, query, KnowledgeSearchFilter{Limit: 50})
	if err != nil {
		t.Fatalf("search %q: %v", query, err)
	}
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		out = append(out, row.Title)
	}
	return out
}

func hasTitle(titles []string, want string) bool {
	for _, t := range titles {
		if t == want {
			return true
		}
	}
	return false
}

// TestDSLOrWithPipe 确认竖线 OR 能同时召回两组。
func TestDSLOrWithPipe(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := dslSearchTitles(t, svc, owner, project.ID, "预算 | 合同")
	if len(titles) == 0 {
		t.Fatalf("竖线 OR 一条都没搜出来: %+v", titles)
	}
	if !hasTitle(titles, "季度预算") {
		t.Fatalf("竖线 OR 应命中「季度预算」: %+v", titles)
	}
	if !hasTitle(titles, "合同模板") {
		t.Fatalf("竖线 OR 应命中「合同模板」: %+v", titles)
	}
}

// TestDSLOrWithPipeNoSpaces 确认不带空格的竖线写法也能解析。
func TestDSLOrWithPipeNoSpaces(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := dslSearchTitles(t, svc, owner, project.ID, "预算|合同")
	if !hasTitle(titles, "季度预算") || !hasTitle(titles, "合同模板") {
		t.Fatalf("无空格竖线 OR 应同时命中两篇: %+v", titles)
	}
}

// TestDSLExcludePlainKeyword 确认普通词的排除语义（修复前取反标志被丢掉）。
func TestDSLExcludePlainKeyword(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	// 基线：能搜到「季度预算」。
	base := dslSearchTitles(t, svc, owner, project.ID, "预算")
	if !hasTitle(base, "季度预算") {
		t.Fatalf("基线应命中「季度预算」: %+v", base)
	}

	// 排除后不应再命中。
	excluded := dslSearchTitles(t, svc, owner, project.ID, "预算 -季度")
	if hasTitle(excluded, "季度预算") {
		t.Fatalf("排除后不应再命中「季度预算」: %+v", excluded)
	}
}

// TestDSLPrefixMatch 确认词尾 '*' 的前缀匹配生效。
func TestDSLPrefixMatch(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	// 夹具里有「季度预算」「合同模板」「会议纪要」。
	// "合同*" 应命中「合同模板」，且不应命中「季度预算」。
	titles := dslSearchTitles(t, svc, owner, project.ID, "合同*")
	if !hasTitle(titles, "合同模板") {
		t.Fatalf("前缀匹配应命中「合同模板」: %+v", titles)
	}
}

// TestDSLFolderLimit 确认 folder: 限定能生效。
func TestDSLFolderLimit(t *testing.T) {
	db, owner, project, svc, _ := buildDSLFixture(t)

	// 建一个目录，把「合同模板」挪进去。
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "产品手册"})
	if err != nil {
		t.Fatal(err)
	}
	// 找到「合同模板」节点并挂到目录下。
	var nodeID string
	if err := db.Table("kb_nodes").Select("id").
		Where("project_id = ? AND title = ?", project.ID, "合同模板").
		Scan(&nodeID).Error; err != nil {
		t.Fatal(err)
	}
	if nodeID == "" {
		t.Fatal("没找到「合同模板」节点")
	}
	if err := db.Table("kb_nodes").Where("id = ?", nodeID).
		Update("parent_id", folder.ID).Error; err != nil {
		t.Fatal(err)
	}

	titles := dslSearchTitles(t, svc, owner, project.ID, "folder:产品手册")
	if !hasTitle(titles, "合同模板") {
		t.Fatalf("folder: 应命中目录下的「合同模板」: %+v", titles)
	}
	if hasTitle(titles, "季度预算") {
		t.Fatalf("folder: 不应命中目录外的「季度预算」: %+v", titles)
	}
}

// TestDSLPlainQueryUnchanged 确认普通查询行为不变（回归保护）。
func TestDSLPlainQueryUnchanged(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)
	titles := dslSearchTitles(t, svc, owner, project.ID, "预算")
	if !hasTitle(titles, "季度预算") {
		t.Fatalf("普通查询应命中「季度预算」: %+v", titles)
	}
}
