package service

import (
	"fmt"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// maxGuardReferencingBlocks 限制返回的引用来源数量，避免大文档把响应撑爆。
const maxGuardReferencingBlocks = 20

// CheckBlockDeletable 体检：删除该块会影响哪些引用与评论。
//
// 只统计**仍存活**的来源块：来源块自己已被删的引用不算牵连。
func (s *DocBlockService) CheckBlockDeletable(
	actorID, docID, blockID uuid.UUID,
) (*model.BlockDeleteGuard, error) {
	if err := authorizeKnowledgeDocRead(s.db, actorID, docID); err != nil {
		return nil, err
	}
	var block model.DocBlock
	err := s.db.Where("id = ? AND document_id = ?", blockID, docID).First(&block).Error
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}

	guard := &model.BlockDeleteGuard{
		ReferencingBlocks: []string{},
		CanDelete:         true,
	}

	// 引用反查：来源块仍存活的才算「还在用」。
	var refs []model.DocBlockRef
	if err := s.db.Where("document_id = ? AND target_block_id = ?", docID, blockID).
		Order("created_at ASC").Find(&refs).Error; err != nil {
		return nil, err
	}
	if len(refs) > 0 {
		var alive []model.DocBlock
		if err := s.db.Where("id IN ? AND deleted_at IS NULL", blockSourceIDs(refs)).Find(&alive).Error; err != nil {
			return nil, err
		}
		aliveSet := make(map[uuid.UUID]bool, len(alive))
		for _, row := range alive {
			aliveSet[row.ID] = true
		}
		for _, ref := range refs {
			if aliveSet[ref.SourceBlockID] {
				guard.InboundRefs++
				if len(guard.ReferencingBlocks) < maxGuardReferencingBlocks {
					guard.ReferencingBlocks = append(guard.ReferencingBlocks, ref.SourceBlockID.String())
				}
			}
		}
	}

	// 未解决评论：删块会带走讨论记录。
	var openComments int64
	if err := s.db.Model(&model.DocComment{}).
		Where("doc_id = ? AND block_id = ? AND resolved = ?", docID, blockID, false).
		Count(&openComments).Error; err != nil {
		return nil, err
	}
	guard.OpenComments = int(openComments)

	if guard.InboundRefs > 0 || guard.OpenComments > 0 {
		guard.CanDelete = false
		guard.Reason = guardReason(guard)
	}
	return guard, nil
}

func guardReason(guard *model.BlockDeleteGuard) string {
	switch {
	case guard.InboundRefs > 0 && guard.OpenComments > 0:
		return fmt.Sprintf("该块被 %d 处引用，且有 %d 条未解决评论；删除后引用会变成失效链接。",
			guard.InboundRefs, guard.OpenComments)
	case guard.InboundRefs > 0:
		return fmt.Sprintf("该块被 %d 处引用；删除后引用会变成失效链接。", guard.InboundRefs)
	default:
		return fmt.Sprintf("该块还有 %d 条未解决评论；删除后讨论会失锚，但批注会保留在失效归档里。", guard.OpenComments)
	}
}

func blockSourceIDs(refs []model.DocBlockRef) []uuid.UUID {
	seen := make(map[uuid.UUID]bool, len(refs))
	out := make([]uuid.UUID, 0, len(refs))
	for _, ref := range refs {
		if seen[ref.SourceBlockID] {
			continue
		}
		seen[ref.SourceBlockID] = true
		out = append(out, ref.SourceBlockID)
	}
	return out
}
