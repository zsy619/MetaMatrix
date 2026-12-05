package service

import (
	"fmt"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 失效引用（死链）检查。
//
// core_page_references 在每次保存时按正文里的 mention / canvasEmbed 重建，
// 但目标文档被删掉之后（进回收站或彻底删除），引用行还在、正文里的 data-id 也还在，
// 读者点进去就是 404。这里把这些引用捞出来挂进概览的「健康度检查」，
// 让「谁引用了一篇已经不存在的文档」能被看见并修掉。

// maxDanglingRefItems 是健康度里最多列出的条数，超出部分只给一个汇总提示。
const maxDanglingRefItems = 20

// 失效原因。
const (
	DanglingTargetMissing = "target_missing" // 目标文档行已不存在（彻底删除）
	DanglingTargetTrashed = "target_trashed" // 目标文档在回收站里
)

// DanglingRef 是一条失效引用。
type DanglingRef struct {
	SourceDocID uuid.UUID
	SourceTitle string
	TargetDocID uuid.UUID
	RefType     string // mention | embed
	TargetLabel string
	Reason      string
}

// DanglingReferences 返回作用域内（当前知识库 / 整个项目）的失效引用。
//
// 只看「源文档在作用域内」的引用：源文档本身已经删掉的引用行对用户不可见，
// 不在这里报（那属于数据清理，不是死链）。
func (s *KnowledgeService) DanglingReferences(projectID uuid.UUID, spaceID *uuid.UUID) ([]DanglingRef, error) {
	sourceIDs := s.scopeDocIDs(projectID, spaceID)
	if len(sourceIDs) == 0 {
		return nil, nil
	}
	var refs []model.PageReference
	if err := s.db.Where("source_doc_id IN ?", sourceIDs).
		Order("created_at DESC").Find(&refs).Error; err != nil {
		return nil, err
	}
	if len(refs) == 0 {
		return nil, nil
	}
	targetIDs := make([]uuid.UUID, 0, len(refs))
	seen := map[uuid.UUID]bool{}
	for _, ref := range refs {
		if seen[ref.TargetDocID] {
			continue
		}
		seen[ref.TargetDocID] = true
		targetIDs = append(targetIDs, ref.TargetDocID)
	}
	// Unscoped：软删除的目标也要查出来，才能区分「在回收站」与「彻底没了」。
	var targets []model.CanvasDocument
	if err := s.db.Unscoped().Where("id IN ?", targetIDs).Find(&targets).Error; err != nil {
		return nil, err
	}
	byID := make(map[uuid.UUID]model.CanvasDocument, len(targets))
	for _, doc := range targets {
		byID[doc.ID] = doc
	}
	var sources []model.CanvasDocument
	if err := s.db.Where("id IN ?", sourceIDs).Find(&sources).Error; err != nil {
		return nil, err
	}
	titleByID := make(map[uuid.UUID]string, len(sources))
	for _, doc := range sources {
		titleByID[doc.ID] = doc.Title
	}
	out := make([]DanglingRef, 0, len(refs))
	for _, ref := range refs {
		// 源文档已删（节点还在、文档行没了）时引用行对用户不可见，不算死链。
		sourceTitle, sourceAlive := titleByID[ref.SourceDocID]
		if !sourceAlive {
			continue
		}
		target, ok := byID[ref.TargetDocID]
		var reason string
		switch {
		case !ok:
			reason = DanglingTargetMissing
		case target.DeletedAt.Valid:
			reason = DanglingTargetTrashed
		default:
			continue
		}
		out = append(out, DanglingRef{
			SourceDocID: ref.SourceDocID,
			SourceTitle: sourceTitle,
			TargetDocID: ref.TargetDocID,
			RefType:     ref.RefType,
			TargetLabel: ref.TargetLabel,
			Reason:      reason,
		})
	}
	return out, nil
}

// danglingHealthItems 把失效引用转成健康度条目（带条数上限）。
func danglingHealthItems(refs []DanglingRef) []KnowledgeHealthItem {
	items := make([]KnowledgeHealthItem, 0, len(refs))
	for i, ref := range refs {
		if i >= maxDanglingRefItems {
			items = append(items, KnowledgeHealthItem{
				Kind:    "dangling_ref",
				DocID:   ref.SourceDocID.String(),
				Title:   ref.SourceTitle,
				Message: fmt.Sprintf("另有 %d 条失效引用没有列出", len(refs)-maxDanglingRefItems),
			})
			break
		}
		items = append(items, KnowledgeHealthItem{
			Kind:    "dangling_ref",
			DocID:   ref.SourceDocID.String(),
			Title:   ref.SourceTitle,
			Message: danglingMessage(ref),
		})
	}
	return items
}

func danglingMessage(ref DanglingRef) string {
	action := "@ 提到"
	if ref.RefType == "embed" {
		action = "嵌入"
	}
	label := strings.TrimSpace(ref.TargetLabel)
	switch {
	case ref.Reason == DanglingTargetTrashed && label != "":
		return fmt.Sprintf("%s的「%s」已进回收站，链接打不开", action, label)
	case ref.Reason == DanglingTargetTrashed:
		return fmt.Sprintf("%s的文档已进回收站，链接打不开", action)
	case label != "":
		return fmt.Sprintf("%s的「%s」已不存在，链接打不开", action, label)
	default:
		return fmt.Sprintf("%s的文档已不存在，链接打不开", action)
	}
}
