package service

// 条 50 续：检索结果不能把 hidden 块正文漏给非所有者/管理员。
//
// SQL 仍可能因 content_text 含隐藏段而召回文档；这里在返回前：
//  1. 用 hidden 块的 content_text 从正文剔除后再生成 Snippet / Words；
//  2. 若关键词只出现在隐藏段（标题/摘要/标签/可见正文均无），则丢掉该命中。
// 评论锚点命中（CommentID 非空）保留：评论本身不是块权限对象。
// 所有者与空间 admin 保持原样。

import (
	"sort"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// loadHiddenBlockTextsByDoc 批量取各文档 permission=hidden 且未删除块的正文。
func loadHiddenBlockTextsByDoc(db *gorm.DB, docIDs []uuid.UUID) map[string][]string {
	out := map[string][]string{}
	if db == nil || len(docIDs) == 0 {
		return out
	}
	var rows []model.DocBlock
	if err := db.Select("document_id", "content_text", "permission").
		Where("document_id IN ? AND deleted_at IS NULL", docIDs).
		Find(&rows).Error; err != nil {
		return out
	}
	for _, row := range rows {
		if NormalizeBlockPermissionOrInherit(row.Permission) != BlockPermHidden {
			continue
		}
		text := strings.TrimSpace(row.ContentText)
		if text == "" {
			continue
		}
		key := row.DocumentID.String()
		out[key] = append(out[key], text)
	}
	return out
}

// stripHiddenBlockTexts 从文档 content_text 里去掉隐藏块正文（按长到短替换，减少互相包含误伤）。
func stripHiddenBlockTexts(body string, hiddenTexts []string) string {
	if body == "" || len(hiddenTexts) == 0 {
		return body
	}
	texts := append([]string(nil), hiddenTexts...)
	sort.Slice(texts, func(i, j int) bool { return len(texts[i]) > len(texts[j]) })
	out := body
	for _, t := range texts {
		if t == "" {
			continue
		}
		out = strings.ReplaceAll(out, t, " ")
	}
	return out
}

func searchTermsHitText(text string, terms []string) bool {
	if text == "" || len(terms) == 0 {
		return false
	}
	lower := strings.ToLower(text)
	for _, t := range terms {
		t = strings.TrimSpace(t)
		if t == "" {
			continue
		}
		if strings.Contains(lower, strings.ToLower(t)) {
			return true
		}
	}
	return false
}

// redactSearchHitsForHiddenBlocks 按角色剥离检索摘要，并丢掉「仅因隐藏块正文命中」的结果。
func (s *KnowledgeService) redactSearchHitsForHiddenBlocks(
	userID uuid.UUID,
	hits []KnowledgeSearchHit,
	matchTerms []string,
) []KnowledgeSearchHit {
	if len(hits) == 0 {
		return hits
	}
	ids := make([]uuid.UUID, 0, len(hits))
	seen := map[uuid.UUID]bool{}
	for _, hit := range hits {
		if hit.DocumentID == "" {
			continue
		}
		id, err := uuid.Parse(hit.DocumentID)
		if err != nil || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return hits
	}

	var docs []model.CanvasDocument
	if err := s.db.Select("id", "owner_user_id", "project_id", "content_text").
		Where("id IN ?", ids).Find(&docs).Error; err != nil {
		return hits
	}
	docByID := make(map[uuid.UUID]model.CanvasDocument, len(docs))
	for _, doc := range docs {
		docByID[doc.ID] = doc
	}
	hiddenByDoc := loadHiddenBlockTextsByDoc(s.db, ids)
	roleCache := map[uuid.UUID]string{}

	out := make([]KnowledgeSearchHit, 0, len(hits))
	for _, hit := range hits {
		if hit.DocumentID == "" {
			out = append(out, hit)
			continue
		}
		id, err := uuid.Parse(hit.DocumentID)
		if err != nil {
			continue
		}
		doc, ok := docByID[id]
		if !ok {
			// 权限过滤应已剔除幽灵；这里保守保留节点形态命中。
			out = append(out, hit)
			continue
		}

		role := "owner"
		if doc.OwnerUserID != userID {
			role = ""
			if doc.ProjectID != nil {
				if r, cached := roleCache[*doc.ProjectID]; cached {
					role = r
				} else {
					role = lookupSpaceRole(s.db, userID, *doc.ProjectID)
					roleCache[*doc.ProjectID] = role
				}
			}
		}
		if CanViewBlockContent(BlockPermHidden, role) {
			out = append(out, hit)
			continue
		}

		hiddenTexts := hiddenByDoc[hit.DocumentID]
		fullBody := doc.ContentText
		visibleBody := stripHiddenBlockTexts(fullBody, hiddenTexts)
		hit.Snippet = snippetFromTerms(visibleBody, matchTerms)
		hit.Words = len([]rune(strings.TrimSpace(stripHTML(visibleBody))))

		// 评论命中保留：评论不走块级 hidden。
		if hit.CommentID != "" {
			out = append(out, hit)
			continue
		}
		if len(matchTerms) == 0 {
			out = append(out, hit)
			continue
		}

		meta := hit.Title + "\n" + hit.Summary + "\n" + hit.Tags
		metaHit := searchTermsHitText(meta, matchTerms)
		visibleHit := searchTermsHitText(stripHTML(visibleBody), matchTerms)
		fullHit := searchTermsHitText(stripHTML(fullBody), matchTerms)
		if !metaHit && fullHit && !visibleHit {
			// 关键词只出现在隐藏块：对当前角色不算正文命中。
			continue
		}
		out = append(out, hit)
	}
	return out
}
