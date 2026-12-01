package service

import (
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 「当前知识库」作用域。
//
// 一个项目下可以有多个知识库（kb_spaces），而概览看板与知识图谱回答的是
// 「**这个**知识库有多少内容、谁写的、有哪些重复」，
// 所以统计口径必须跟着当前选中的知识库走，
// 不能把项目下所有知识库混在一起数——那样「我的知识库有多少文档」就没法回答了。
//
// 约定：spaceID 为 nil 表示「全部知识库」，即项目级口径，
// 保持历史行为不变（老客户端不传 spaceId 时看到的东西不变）。

// scopeNodes 返回按知识库过滤的节点查询。
//
// spaceID 为 nil 时不按知识库过滤（项目全部节点）。
func (s *KnowledgeService) scopeNodes(projectID uuid.UUID, spaceID *uuid.UUID) *gorm.DB {
	q := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL", projectID)
	if spaceID != nil {
		q = q.Where("space_id = ?", *spaceID)
	}
	return q
}

// scopeDocIDs 返回作用域内的文档 id 列表，供子查询使用。
//
// 文档（kb_documents）本身没有 space_id 列：归属关系体现在 kb_nodes.document_id 上，
// 文档被哪个知识库的节点引用，就属于哪个知识库。
//
// spaceID 为 nil 时退回项目级口径（按 kb_documents.project_id），
// 保证「全部知识库」的历史行为一字不变。
func (s *KnowledgeService) scopeDocIDs(projectID uuid.UUID, spaceID *uuid.UUID) []uuid.UUID {
	if spaceID == nil {
		return s.projectDocIDs(projectID)
	}
	var ids []uuid.UUID
	s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND space_id = ? AND trashed_at IS NULL AND document_id IS NOT NULL",
			projectID, *spaceID).
		Pluck("document_id", &ids)
	return ids
}

// scopeNodeIDs 返回作用域内的节点 id 列表。
func (s *KnowledgeService) scopeNodeIDs(projectID uuid.UUID, spaceID *uuid.UUID) []uuid.UUID {
	q := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL", projectID)
	if spaceID != nil {
		q = q.Where("space_id = ?", *spaceID)
	}
	var ids []uuid.UUID
	q.Pluck("id", &ids)
	return ids
}

// scopeDocs 返回作用域内的文档查询。
//
// spaceID 为 nil 时按项目取全部 doc 类型文档（历史口径）；
// 有 spaceId 时只取被该知识库节点引用的文档。
func (s *KnowledgeService) scopeDocs(projectID uuid.UUID, spaceID *uuid.UUID) *gorm.DB {
	if spaceID == nil {
		return s.db.Model(&model.CanvasDocument{}).
			Where("project_id = ? AND canvas_type = ? AND deleted_at IS NULL", projectID, DocCanvasType)
	}
	return s.db.Model(&model.CanvasDocument{}).
		Where("id IN (?) AND canvas_type = ? AND deleted_at IS NULL",
			s.scopeDocIDs(projectID, spaceID), DocCanvasType)
}

// ResolveScopeSpace 校验 spaceID 属于该项目，返回规范化后的指针。
//
// 传了不属于本项目的 spaceId 时回 404：不能拿别的项目的知识库 id
// 探查数据。spaceID 为 nil 表示「全部知识库」，返回 nil。
func (s *KnowledgeService) ResolveScopeSpace(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) (*uuid.UUID, error) {
	if spaceID == nil {
		return nil, nil
	}
	if _, err := s.loadSpace(ownerID, projectID, *spaceID); err != nil {
		return nil, err
	}
	return spaceID, nil
}
