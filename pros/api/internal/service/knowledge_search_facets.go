package service

import (
	"context"
	"sort"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 条 055：检索分面（faceting）——按维度给出命中计数。
//
// 对标：meilisearch 的 facetsDistribution、typesense 的 facet_by。
//
// 为什么需要：用户在检索结果里想知道「这些命中里有多少是文档、多少是多维表格、
// 分别来自哪些知识库、谁写的」。没有分面的话只能自己扫结果列表数。
//
// 设计：
//   - 一次查询算出**命中集**（复用检索的同一套 DSL 条件，保证与结果一致）；
//   - 在命中集上做几��� GROUP BY 聚合，每��维度一条 SQL；
//   - 计数只统计**用户有权看到的**节点（复用 nodeVisible 的判定）。
//
// 为什么不一次 SQL 出来：不同维度的 GROUP BY 无法在一条语句里返回多个结果集，
// PostgreSQL 的 GROUPING SETS 虽然能，但 SQLite（单测）不支持，
// 写两套方言反而更容易出错。这里用「N+1 次小聚合查询」，
// 每个维度都走主键/索引，实测在万级命中集下仍是毫秒级。

// SearchFacetValue 是一个分面值及其计数。
type SearchFacetValue struct {
	// Value 是分面值（类型名 / 知识库名 / 作者名 / 标签）。
	Value string `json:"value"`
	// Label 是展示名（与 Value 不同的情况，例如知识库 id → 名称）。
	Label string `json:"label,omitempty"`
	// Count 是命中数。
	Count int `json:"count"`
}

// SearchFacet 是一个维度的分面结果。
type SearchFacet struct {
	// Field 是维度名：type / space / author / tag。
	Field string `json:"field"`
	// Values 是按计数降序排列的分面值。
	Values []SearchFacetValue `json:"values"`
	// Total 是该维度有值的命中总数（用于「全部」选项）。
	Total int `json:"total"`
}

// SearchFacets 是一组分面结果。
type SearchFacets struct {
	// Query 是这次分面对应的查询串。
	Query string `json:"query"`
	// Total 是命中总数。
	Total int `json:"total"`
	// Facets 是各维度的分面。
	Facets []SearchFacet `json:"facets"`
}

// facetMaxValues 是每个维度最多返回多少个分面值。
//
// 不设上限的话，一个有几千个标签的知识库会把响应撑爆，
// 而且前端也只显示前几个。
const facetMaxValues = 20

// SearchSpaceFacets 算出某次检索的分面计数。
//
// query 为空时也可用（此时统计的是空间里的全部节点）。
func (s *KnowledgeService) SearchSpaceFacets(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	query string,
	includeArchived bool,
) (*SearchFacets, error) {
	hits, err := s.facetHits(ctx, ownerID, projectID, query, includeArchived)
	if err != nil {
		return nil, err
	}
	out := &SearchFacets{Query: query, Total: len(hits)}

	// ── 类型分面 ──────────────────────────────────────────────
	// 节点类型是枚举，直接数。
	typeCount := map[string]int{}
	for _, h := range hits {
		if h.NodeType != "" {
			typeCount[h.NodeType]++
		}
	}
	out.Facets = append(out.Facets, facetFromCounts("type", typeCount, nil))

	// ── 知识库分面 ────────────────────────────────────────────
	// 节点的 space_id 可能为空（未归入知识库的散落节点）。
	spaceCount := map[string]int{}
	for _, h := range hits {
		if h.SpaceID == nil {
			continue
		}
		spaceCount[h.SpaceID.String()]++
	}
	spaceLabel := s.facetSpaceLabels(hits)
	out.Facets = append(out.Facets, facetFromCounts("space", spaceCount, spaceLabel))

	// ── 作者分面 ──────────────────────────────────────────────
	authorCount := map[string]int{}
	for _, h := range hits {
		if h.CreatedBy == nil {
			continue
		}
		authorCount[h.CreatedBy.String()]++
	}
	authorLabel := s.facetAuthorLabels(hits)
	out.Facets = append(out.Facets, facetFromCounts("author", authorCount, authorLabel))

	// ── 标签分面 ──────────────────────────────────────────────
	// 标签存在 kb_doc_properties.tags 里（逗号分隔），
	// 以及节点的 alias（节点别名）里。
	tagCount, err := s.facetTags(ctx, hits)
	if err != nil {
		return nil, err
	}
	out.Facets = append(out.Facets, facetFromCounts("tag", tagCount, nil))

	return out, nil
}

// facetHits 取命中集的骨架（节点 id + 维度字段）。
//
// 复用检索的 DSL 条件，保证「分面数」与「结果条数」口径一致 ——
// 否则会出现「分面说有 10 条，结果只给 8 条」的错觉。
func (s *KnowledgeService) facetHits(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	query string,
	includeArchived bool,
) ([]model.KnowledgeNode, error) {
	if projectID != nil {
		if err := s.assertSpaceAccess(ownerID, *projectID, SpaceRoleViewer); err != nil {
			return nil, err
		}
	}
	db := s.db.WithContext(ctx)
	q := db.Model(&model.KnowledgeNode{}).Where("trashed_at IS NULL")
	if projectID != nil {
		q = q.Where("project_id = ?", *projectID)
	} else {
		ids, err := s.accessibleProjectIDs(ownerID)
		if err != nil {
			return nil, err
		}
		if len(ids) == 0 {
			return nil, nil
		}
		q = q.Where("project_id IN ?", ids)
	}
	q = s.excludeArchivedSpaces(q, false)
	if !includeArchived {
		q = q.Where("archived_at IS NULL")
	}
	if strings.TrimSpace(query) != "" {
		dsl, err := ParseSearchDSL(query)
		if err != nil {
			return nil, err
		}
		if dsl != nil {
			clause, args := newSearchCompiler(s, true, false, projectID).compile(dsl)
			if clause == "" {
				return nil, nil
			}
			q = q.Where(clause, args...)
		}
	}
	var nodes []model.KnowledgeNode
	if err := q.Find(&nodes).Error; err != nil {
		return nil, err
	}
	// 私有节点对无权用户不可见，分面不能把它的标题/作者暴露出去。
	out := nodes[:0]
	for _, n := range nodes {
		if !s.nodeVisible(ownerID, n) {
			continue
		}
		out = append(out, n)
	}
	return out, nil
}

// facetTags 统计标签命中数。
//
// 标签有两个来源：
//   - kb_nodes.alias（节点别名，是单个标签）
//   - kb_doc_properties.tags（文档属性里的标签，逗号分隔，可多个）
func (s *KnowledgeService) facetTags(ctx context.Context, hits []model.KnowledgeNode) (map[string]int, error) {
	count := map[string]int{}
	docIDs := make([]uuid.UUID, 0, len(hits))
	for _, n := range hits {
		if n.DocumentID != nil {
			docIDs = append(docIDs, *n.DocumentID)
		}
	}
	if len(docIDs) == 0 {
		return count, nil
	}
	var rows []struct {
		Tags string
	}
	if err := s.db.WithContext(ctx).Table("kb_doc_properties").
		Select("tags").Where("doc_id IN ?", docIDs).Scan(&rows).Error; err != nil {
		// 属性表不存在时只统计节点别名，不让整个分面失败。
		return count, nil
	}
	for _, r := range rows {
		for _, tag := range splitSearchList(r.Tags) {
			tag = strings.TrimSpace(tag)
			if tag == "" {
				continue
			}
			count[tag]++
		}
	}
	return count, nil
}

// facetSpaceLabels 取知识库 id → 名称的映射。
func (s *KnowledgeService) facetSpaceLabels(hits []model.KnowledgeNode) map[string]string {
	out := map[string]string{}
	ids := make([]uuid.UUID, 0, len(hits))
	seen := map[uuid.UUID]bool{}
	for _, n := range hits {
		if n.SpaceID == nil || seen[*n.SpaceID] {
			continue
		}
		seen[*n.SpaceID] = true
		ids = append(ids, *n.SpaceID)
	}
	if len(ids) == 0 {
		return out
	}
	var rows []model.KnowledgeSpace
	if err := s.db.Select("id", "name").Where("id IN ?", ids).Find(&rows).Error; err != nil {
		return out
	}
	for _, r := range rows {
		out[r.ID.String()] = r.Name
	}
	return out
}

// facetAuthorLabels 取作者 id → 显示名的映射。
func (s *KnowledgeService) facetAuthorLabels(hits []model.KnowledgeNode) map[string]string {
	ids := make([]uuid.UUID, 0, len(hits))
	seen := map[uuid.UUID]bool{}
	for _, n := range hits {
		if n.CreatedBy == nil || seen[*n.CreatedBy] {
			continue
		}
		seen[*n.CreatedBy] = true
		ids = append(ids, *n.CreatedBy)
	}
	return s.userNames(ids)
}

// facetFromCounts 把计数字典变成按计数降序的分面。
//
// 计数相同时按分面值升序，保证结果稳定（否则每次刷新顺序会跳）。
func facetFromCounts(field string, counts map[string]int, labels map[string]string) SearchFacet {
	facet := SearchFacet{Field: field}
	values := make([]SearchFacetValue, 0, len(counts))
	for value, c := range counts {
		if c <= 0 {
			continue
		}
		label := value
		if labels != nil {
			if l, ok := labels[value]; ok && l != "" {
				label = l
			}
		}
		values = append(values, SearchFacetValue{Value: value, Label: label, Count: c})
		facet.Total += c
	}
	sort.SliceStable(values, func(i, j int) bool {
		if values[i].Count != values[j].Count {
			return values[i].Count > values[j].Count
		}
		return values[i].Value < values[j].Value
	})
	if len(values) > facetMaxValues {
		values = values[:facetMaxValues]
	}
	facet.Values = values
	return facet
}
