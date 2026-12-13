package service

import (
	"context"
	"sort"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 条 005：标签聚合页（按标签反向列文档）。
//
// 现状：`kb_doc_properties.tags` 存逗号分隔的标签串，
// `kb_tags`（KnowledgeTagDict）是标签**词库**（分类 + 别名）。
// 但没有「按某个标签把相关文档都列出来」的入口 ——
// 用户只能一个标签一个标签地点，找不全同标签的文档。
//
// ── 标签匹配的一个坑 ──────────────────────────────────────────────
//
// tags 存的是 "财务,重要,2026Q1" 这样的逗号分隔串。
// 直接用 `tags LIKE '%财务%'` 会把标签「重要」误判成命中「要」，
// 也无法区分「财务」与「财务部」。
//
// 所以这里按**逗号切分后逐个精确比对**（忽略大小写与首尾空格），
// 语义与前端看到的标签完全一致。
//
// 词库里的**别名**（aliases）也能命中：用户搜「财务部」应能命中标签「财务」。

// TagAggregate 是某个标签下的文档聚合结果。
type TagAggregate struct {
	// Tag 是标签原文（properties.tags 里的写法）。
	Tag string `json:"tag"`
	// Count 是带这个标签的文档数。
	Count int `json:"count"`
	// Nodes 是命中的节点（按更新时间倒序）。
	Nodes []model.KnowledgeNode `json:"nodes"`
	// DocIDs 是命中的文档 id（可能没有对应节点，即散落文档）。
	DocIDs []uuid.UUID `json:"docIds"`
}

// TagAggregateResult 是一次标签聚合的完整结果。
type TagAggregateResult struct {
	// Tag 是查询的标签。
	Tag string `json:"tag"`
	// Total 是命中的文档总数。
	Total int `json:"total"`
	// Nodes 是命中的节点。
	Nodes []model.KnowledgeNode `json:"nodes"`
	// DocIDs 是命中的文档 id（散落文档，不在节点树里的）。
	DocIDs []uuid.UUID `json:"docIds"`
}

// ListProjectTags 列出项目里用过的标签及其文档数。
//
// 结果按「文档数降序 + 标签名升序」排列（并列时按名字，保证稳定）。
func (s *KnowledgeService) ListProjectTags(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID uuid.UUID,
) ([]TagAggregate, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	rows, err := s.tagRows(ctx, projectID)
	if err != nil {
		return nil, err
	}
	counts := map[string]int{}
	for _, r := range rows {
		for _, tag := range splitTagList(r.Tags) {
			counts[tag]++
		}
	}
	out := make([]TagAggregate, 0, len(counts))
	for tag, count := range counts {
		out = append(out, TagAggregate{Tag: tag, Count: count})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Tag < out[j].Tag
	})
	return out, nil
}

// AggregateByTag 列出某个标签下的全部文档（跨空间，按可见性过滤）。
//
// tag 可以是标签原文，也可以是词库里的别名。
func (s *KnowledgeService) AggregateByTag(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID uuid.UUID,
	tag string,
) (*TagAggregateResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	tag = strings.TrimSpace(tag)
	if tag == "" {
		return &TagAggregateResult{}, nil
	}
	// 别名 → 规范标签。
	matches := s.expandTagAliases(ownerID, projectID, tag)

	rows, err := s.tagRows(ctx, projectID)
	if err != nil {
		return nil, err
	}
	hitDocs := map[uuid.UUID]bool{}
	for _, r := range rows {
		for _, t := range splitTagList(r.Tags) {
			if matches[strings.ToLower(t)] {
				hitDocs[r.DocID] = true
				break
			}
		}
	}
	if len(hitDocs) == 0 {
		return &TagAggregateResult{Tag: tag}, nil
	}

	// 取这些文档对应的节点（挂进目录树的）。
	docIDs := make([]uuid.UUID, 0, len(hitDocs))
	for id := range hitDocs {
		docIDs = append(docIDs, id)
	}
	sort.Slice(docIDs, func(i, j int) bool { return docIDs[i].String() < docIDs[j].String() })

	var nodes []model.KnowledgeNode
	if err := s.db.WithContext(ctx).Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND document_id IN ? AND trashed_at IS NULL", projectID, docIDs).
		Order("updated_at DESC").
		Find(&nodes).Error; err != nil {
		return nil, err
	}
	// 私有节点对无权用户不可见 —— 标签聚合不能绕过可见性。
	visible := nodes[:0]
	seenDoc := map[uuid.UUID]bool{}
	for _, n := range nodes {
		if !s.nodeVisible(ownerID, n) {
			continue
		}
		visible = append(visible, n)
		if n.DocumentID != nil {
			seenDoc[*n.DocumentID] = true
		}
	}
	// 没挂进目录树的文档（散落文档）单独列出。
	loose := make([]uuid.UUID, 0)
	for id := range hitDocs {
		if !seenDoc[id] {
			loose = append(loose, id)
		}
	}
	sort.Slice(loose, func(i, j int) bool { return loose[i].String() < loose[j].String() })

	return &TagAggregateResult{
		Tag:    tag,
		Total:  len(hitDocs),
		Nodes:  visible,
		DocIDs: loose,
	}, nil
}

// tagRows 取项目里所有带标签的文档属性。
func (s *KnowledgeService) tagRows(ctx context.Context, projectID uuid.UUID) ([]model.DocProperty, error) {
	var rows []model.DocProperty
	err := s.db.WithContext(ctx).Model(&model.DocProperty{}).
		Select("doc_id, tags").
		Where("doc_id IN (SELECT id FROM kb_documents WHERE project_id = ? AND deleted_at IS NULL)", projectID).
		Find(&rows).Error
	return rows, err
}

// expandTagAliases 把查询词扩展成「它可能对应的标签集合（小写）」。
//
// 除了查询词本身，还会把词库里以该词为别名登记的所有标签加进来。
func (s *KnowledgeService) expandTagAliases(ownerID, projectID uuid.UUID, tag string) map[string]bool {
	out := map[string]bool{strings.ToLower(tag): true}
	dict, err := s.ListTagDict(ownerID, projectID)
	if err != nil {
		return out
	}
	low := strings.ToLower(tag)
	for _, d := range dict {
		for _, alias := range splitTagList(d.Aliases) {
			if strings.ToLower(alias) == low {
				out[strings.ToLower(d.Tag)] = true
				break
			}
		}
	}
	return out
}

// splitTagList 把逗号分隔的标签串切成标签列表。
//
// 与 splitSearchList 的区别：这里额外处理空段与首尾空格，
// 因为标签是「精确匹配」语义，不该把 "财务,,重要" 里的空段算成标签。
func splitTagList(tags string) []string {
	parts := strings.Split(tags, ",")
	out := make([]string, 0, len(parts))
	seen := map[string]bool{}
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		key := strings.ToLower(p)
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, p)
	}
	return out
}
