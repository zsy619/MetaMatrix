package service

// 相关文档推荐：基于「共现引用 + 同标签 + 同作者」算相关度。
//
// 之前有一个 RelatedDocsOf（internal/service/knowledge_v4.go），
// 但它是把项目里所有节点拉出来逐个比对，每篇文档还各查一次引用计数，
// 节点一多就是 N+1。这里改成聚合查询：三条 SQL 拿到引用与标签，再统一算分。

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// RelatedDoc 是一篇相关文档的推荐结果。
type RelatedDoc struct {
	DocID string `json:"docId"`
	Title string `json:"title"`
	// Score 是相关度分值（越大越相关）。
	Score float64 `json:"score"`
	// Reason 是中文理由短语，例如「被 3 篇文档引用」。
	Reason    string    `json:"reason"`
	NodeID    string    `json:"nodeId,omitempty"`
	SpaceID   string    `json:"spaceId,omitempty"`
	SpaceName string    `json:"spaceName,omitempty"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// relatedScore 是一篇候选文档的累计得分与理由。
type relatedScore struct {
	docID  uuid.UUID
	score  float64
	reasons []string
}

// RelatedDocs 给出与某篇文档相关的其它文档。
//
// 判据（权重从高到低）：
//  1. 共现引用：引用了同一批文档 → 3 分/篇；
//  2. 被引用：引用了这篇文档 → 4 分/篇；
//  3. 同标签 → 2 分/个；
//  4. 同作者 → 1 分。
func (s *KnowledgeService) RelatedDocs(
	ownerID uuid.UUID,
	projectID uuid.UUID,
	docID uuid.UUID,
	limit int,
) ([]RelatedDoc, error) {
	if limit <= 0 || limit > 20 {
		limit = 6
	}
	var doc model.CanvasDocument
	if err := s.db.Where("id = ? AND owner_user_id = ?", docID, ownerID).First(&doc).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	if doc.ProjectID == nil || *doc.ProjectID != projectID {
		return nil, ErrDocumentNotFound
	}

	candidates := map[uuid.UUID]*relatedScore{}
ensure := func(id uuid.UUID) *relatedScore {
	if id == docID {
		return nil
	}
	item, ok := candidates[id]
	if !ok {
		item = &relatedScore{docID: id}
		candidates[id] = item
	}
	return item
}

	// 1) 共现引用：与本文档引用了同一批目标的文档。
	type refCount struct {
		DocID uuid.UUID
		Count int64
	}
	var coRefs []refCount
	if err := s.db.Model(&model.PageReference{}).
		Select("source_doc_id AS doc_id, COUNT(*) AS count").
		Where("target_doc_id IN (SELECT target_doc_id FROM core_page_references WHERE source_doc_id = ?) AND source_doc_id <> ?", docID, docID).
		Group("source_doc_id").
		Scan(&coRefs).Error; err == nil {
		for _, row := range coRefs {
			item := ensure(row.DocID)
			if item == nil {
				continue
			}
			item.score += float64(row.Count) * 3
			item.reasons = append(item.reasons, fmt.Sprintf("与 %d 篇文档引用了相同内容", row.Count))
		}
	}

	// 2) 被引用：引用了这篇文档的其它文档。
	var citedBy []refCount
	if err := s.db.Model(&model.PageReference{}).
		Select("source_doc_id AS doc_id, COUNT(*) AS count").
		Where("target_doc_id = ? AND source_doc_id <> ?", docID, docID).
		Group("source_doc_id").
		Scan(&citedBy).Error; err == nil {
		for _, row := range citedBy {
			item := ensure(row.DocID)
			if item == nil {
				continue
			}
			item.score += float64(row.Count) * 4
			item.reasons = append(item.reasons, fmt.Sprintf("被 %d 篇文档引用", row.Count))
		}
	}

	// 3) 同标签：与本文档标签重合的文档。
	tags := s.docTags(docID)
	if len(tags) > 0 {
		shared := map[uuid.UUID]int{}
		for _, tag := range tags {
			like := "%" + strings.ToLower(tag) + "%"
			var rows []struct {
				DocID uuid.UUID
			}
			if err := s.db.Model(&model.DocProperty{}).
				Select("doc_id").
				Where(s.ilike("tags")+" ?", like).
				Scan(&rows).Error; err != nil {
				continue
			}
			for _, row := range rows {
				shared[row.DocID]++
			}
		}
		for id, count := range shared {
			item := ensure(id)
			if item == nil || count == 0 {
				continue
			}
			item.score += float64(count) * 2
			item.reasons = append(item.reasons, fmt.Sprintf("有 %d 个相同标签", count))
		}
	}

	// 4) 同作者。
	var sameAuthor []struct {
		ID uuid.UUID
	}
	if err := s.db.Model(&model.CanvasDocument{}).
		Select("id").
		Where("owner_user_id = ? AND project_id = ? AND id <> ?", ownerID, projectID, docID).
		Scan(&sameAuthor).Error; err == nil {
		for _, row := range sameAuthor {
			item := ensure(row.ID)
			if item == nil {
				continue
			}
			item.score += 1
			item.reasons = append(item.reasons, "同一作者")
		}
	}

	if len(candidates) == 0 {
		return []RelatedDoc{}, nil
	}

	// 统一取标题与更新时间（一条查询）。
	ids := make([]uuid.UUID, 0, len(candidates))
	for id := range candidates {
		ids = append(ids, id)
	}
	type docRow struct {
		ID        uuid.UUID
		Title     string
		UpdatedAt time.Time
	}
	var docRows []docRow
	if err := s.db.Model(&model.CanvasDocument{}).
		Select("id, title, updated_at").
		Where("id IN ? AND owner_user_id = ?", ids, ownerID).
		Scan(&docRows).Error; err != nil {
		return nil, err
	}
	titles := map[uuid.UUID]docRow{}
	for _, row := range docRows {
		titles[row.ID] = row
	}

	// 目录节点与知识库名：让前端能把推荐结果分组到知识库。
	nodeOf := map[uuid.UUID]model.KnowledgeNode{}
spaceNames := map[string]string{}
	var nodeRows []model.KnowledgeNode
	if err := s.db.Where("document_id IN ? AND trashed_at IS NULL", ids).
		Find(&nodeRows).Error; err == nil {
		for _, node := range nodeRows {
			if node.DocumentID == nil {
				continue
			}
			if _, ok := nodeOf[*node.DocumentID]; !ok {
				nodeOf[*node.DocumentID] = node
			}
		}
		for _, node := range nodeRows {
			if node.SpaceID == nil {
				continue
			}
			id := node.SpaceID.String()
			if _, ok := spaceNames[id]; ok {
				continue
			}
			var names []string
			if err := s.db.Table("kb_spaces").Where("id = ?", id).Limit(1).Pluck("name", &names).Error; err == nil && len(names) > 0 {
				spaceNames[id] = names[0]
			}
		}
	}

	out := make([]RelatedDoc, 0, len(candidates))
	for _, item := range candidates {
		row, ok := titles[item.docID]
		if !ok {
			continue
		}
		rel := RelatedDoc{
			DocID:     item.docID.String(),
			Title:     row.Title,
			Score:     item.score,
			Reason:    strings.Join(item.reasons, "、"),
			UpdatedAt: row.UpdatedAt,
		}
		if node, ok := nodeOf[item.docID]; ok {
			rel.NodeID = node.ID.String()
			if node.SpaceID != nil {
				rel.SpaceID = node.SpaceID.String()
				rel.SpaceName = spaceNames[rel.SpaceID]
			}
		}
		out = append(out, rel)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

// docTags 取一篇文档的标签列表（逗号分隔串拆开）。
func (s *KnowledgeService) docTags(docID uuid.UUID) []string {
	var props model.DocProperty
	if err := s.db.Select("tags").Where("doc_id = ?", docID).First(&props).Error; err != nil {
		return nil
	}
	return splitSearchList(props.Tags)
}
