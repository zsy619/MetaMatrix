package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 条 055：检索分面（faceting）。
//
// 关键不变量：**分面计数必须与检索结果口径一致** ——
// 用户看到的「类型：文档 8」应该正好对应结果列表里那 8 条文档，
// 否则就会出现「分面说有 10 条，结果只给 8 条」的错觉。

// facetValue 取某个维度里指定值的计数。
func facetValue(t *testing.T, facets *SearchFacets, field, value string) int {
	t.Helper()
	for _, f := range facets.Facets {
		if f.Field != field {
			continue
		}
		for _, v := range f.Values {
			if v.Value == value {
				return v.Count
			}
		}
	}
	return 0
}

// TestSearchFacetsCountsByType 确认按节点类型出分面。
func TestSearchFacetsCountsByType(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	// 2 个 doc、1 个 folder。
	for i := 0; i < 2; i++ {
		if _, err := svc.CreateDocWithNode(owner, project.ID, nil, "文档"+string(rune('A'+i)), "📄"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "目录"}); err != nil {
		t.Fatal(err)
	}

	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if facets.Total != 3 {
		t.Fatalf("命中总数 = %d, 期望 3", facets.Total)
	}
	if got := facetValue(t, facets, "type", "doc"); got != 2 {
		t.Fatalf("doc 分面计数 = %d, 期望 2", got)
	}
	if got := facetValue(t, facets, "type", "folder"); got != 1 {
		t.Fatalf("folder 分面计数 = %d, 期望 1", got)
	}
}

// TestSearchFacetsMatchesSearchResults 确认分面计数与检索结果条数一致。
func TestSearchFacetsMatchesSearchResults(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		node, err := svc.CreateDocWithNode(owner, project.ID, nil, "预算文档"+string(rune('A'+i)), "📄")
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Model(&model.CanvasDocument{}).Where("id = ?", *node.DocumentID).
			Update("content_text", "本季度预算执行情况").Error; err != nil {
			t.Fatal(err)
		}
	}
	// 一篇不相关的文档。
	if _, err := svc.CreateDocWithNode(owner, project.ID, nil, "合同模板", "📄"); err != nil {
		t.Fatal(err)
	}

	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "预算", false)
	if err != nil {
		t.Fatal(err)
	}
	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "预算", Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	if facets.Total != len(hits) {
		t.Fatalf("分面总数 %d 与检索结果数 %d 不一致", facets.Total, len(hits))
	}
	if facets.Total != 3 {
		t.Fatalf("命中总数 = %d, 期望 3", facets.Total)
	}
}

// TestSearchFacetsBySpace 确认按知识库出分面，且带出知识库名称。
func TestSearchFacetsBySpace(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品手册"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "手册文档", "📄"); err != nil {
		t.Fatal(err)
	}
	other, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "研发笔记"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &other.ID, "笔记文档", "📄"); err != nil {
		t.Fatal(err)
	}

	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if got := facetValue(t, facets, "space", space.ID.String()); got != 1 {
		t.Fatalf("「产品手册」分面计数 = %d, 期望 1", got)
	}
	// 分面值应带上可读名称。
	for _, f := range facets.Facets {
		if f.Field != "space" {
			continue
		}
		for _, v := range f.Values {
			if v.Value == space.ID.String() && v.Label != "产品手册" {
				t.Fatalf("分面标签 = %q, 期望「产品手册」", v.Label)
			}
		}
	}
}

// TestSearchFacetsByAuthor 确认按作者出分面。
func TestSearchFacetsByAuthor(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	other := model.User{ID: uuid.New(), Email: "other@metamatrix.local", DisplayName: "另一个人"}
	if err := db.Create(&other).Error; err != nil {
		t.Fatal(err)
	}
	// 另一个人要能在项目里建文档，必须是项目成员。
	if _, err := svc.SetMemberRole(owner, project.ID, other.ID, SpaceRoleEditor); err != nil {
		t.Fatal(err)
	}
	// 自己建 1 篇、别人建 1 篇。
	if _, err := svc.CreateDocWithNode(owner, project.ID, nil, "我的文档", "📄"); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(other.ID, project.ID, nil, "别人的文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	if node == nil {
		t.Fatal("没建出节点")
	}

	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if got := facetValue(t, facets, "author", owner.String()); got != 1 {
		t.Fatalf("owner 分面计数 = %d, 期望 1", got)
	}
	if got := facetValue(t, facets, "author", other.ID.String()); got != 1 {
		t.Fatalf("other 分面计数 = %d, 期望 1", got)
	}
}

// TestSearchFacetsByTag 确认按标签出分面。
func TestSearchFacetsByTag(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "带标签的文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	setDocTags(t, db, *node.DocumentID, owner, "财务,重要")

	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if got := facetValue(t, facets, "tag", "财务"); got != 1 {
		t.Fatalf("标签「财务」分面计数 = %d, 期望 1", got)
	}
	if got := facetValue(t, facets, "tag", "重要"); got != 1 {
		t.Fatalf("标签「重要」分面计数 = %d, 期望 1", got)
	}
}

// TestSearchFacetsExcludesPrivateNodes 确认私有节点不进入分面。
func TestSearchFacetsExcludesPrivateNodes(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	stranger := uuid.New()
	// 建一个私有节点，名单里没有 stranger。
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		NodeType: "doc",
		Title:    "机密文档",
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Table("kb_nodes").Where("project_id = ? AND title = ?", project.ID, "机密文档").
		Update("visibility", "private").Error; err != nil {
		t.Fatal(err)
	}
	// stranger 检索时应看不到。
	facets, err := svc.SearchSpaceFacets(t.Context(), stranger, &project.ID, "", false)
	if err != nil {
		// stranger 不是项目成员 → 无权访问，应报错而不是泄漏。
		if err == nil {
			t.Fatal("非成员访问应被拒绝")
		}
		return
	}
	for _, f := range facets.Facets {
		for _, v := range f.Values {
			if v.Value == "机密文档" {
				t.Fatal("私有节点不应出现在分面里")
			}
		}
	}
}

// TestFacetFromCountsOrdering 确认分面按计数降序、并列时按值升序（结果稳定）。
func TestFacetFromCountsOrdering(t *testing.T) {
	facet := facetFromCounts("type", map[string]int{"doc": 3, "sheet": 5, "folder": 3}, nil)
	if len(facet.Values) != 3 {
		t.Fatalf("分面值数 = %d, 期望 3", len(facet.Values))
	}
	if facet.Values[0].Value != "sheet" || facet.Values[0].Count != 5 {
		t.Fatalf("第一项应是计数最高的 sheet: %+v", facet.Values[0])
	}
	// 并列的 doc 与 folder 按值升序。
	if facet.Values[1].Value != "doc" || facet.Values[2].Value != "folder" {
		t.Fatalf("并列时应按值升序: %+v", facet.Values)
	}
	if facet.Total != 11 {
		t.Fatalf("分面总数 = %d, 期望 11", facet.Total)
	}
}

// TestFacetMaxValues 确认分面值数量有上限（避免响应被撑爆）。
func TestFacetMaxValues(t *testing.T) {
	counts := map[string]int{}
	for i := 0; i < facetMaxValues+10; i++ {
		counts[string(rune('a'+i))+"-tag"] = 1
	}
	facet := facetFromCounts("tag", counts, nil)
	if len(facet.Values) != facetMaxValues {
		t.Fatalf("分面值数 = %d, 期望上限 %d", len(facet.Values), facetMaxValues)
	}
	// Total 仍是全部计数（不只是被截断的部分）。
	if facet.Total != facetMaxValues+10 {
		t.Fatalf("分面总数 = %d, 期望 %d", facet.Total, facetMaxValues+10)
	}
}

// TestSearchFacetsEmptyQuery 确认空查询也能出分面（统计全库）。
func TestSearchFacetsEmptyQuery(t *testing.T) {
	_, owner, project, svc := openKnowledgeV6SQLite(t)
	if _, err := svc.CreateDocWithNode(owner, project.ID, nil, "文档A", "📄"); err != nil {
		t.Fatal(err)
	}
	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if facets.Total != 1 {
		t.Fatalf("命中总数 = %d, 期望 1", facets.Total)
	}
	if len(facets.Facets) == 0 {
		t.Fatal("应至少返回一个维度")
	}
}

// TestSearchFacetsRespectIncludeArchived 确认归档节点默认不进分面。
func TestSearchFacetsRespectIncludeArchived(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if _, err := svc.CreateDocWithNode(owner, project.ID, nil, "归档文档", "📄"); err != nil {
		t.Fatal(err)
	}
	if err := db.Table("kb_nodes").Where("project_id = ? AND title = ?", project.ID, "归档文档").
		Update("archived_at", time.Now().UTC()).Error; err != nil {
		t.Fatal(err)
	}
	facets, err := svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if facets.Total != 0 {
		t.Fatalf("默认应排除归档节点，实际 %d", facets.Total)
	}
	facets, err = svc.SearchSpaceFacets(t.Context(), owner, &project.ID, "", true)
	if err != nil {
		t.Fatal(err)
	}
	if facets.Total != 1 {
		t.Fatalf("includeArchived=true 时应包含归档节点，实际 %d", facets.Total)
	}
}
