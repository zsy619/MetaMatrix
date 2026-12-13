package service

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// ErrWorkspaceVersionConflict 表示写入时带的版本号落后于服务端。
var ErrWorkspaceVersionConflict = errors.New("workspace state version conflict")

// workspaceStateMaxBytes 是单份个人工作台状态的体积上限。
const workspaceStateMaxBytes = 512 * 1024

// WorkspaceState 是对外返回的个人工作台状态。
type WorkspaceState struct {
	State     json.RawMessage `json:"state"`
	Version   int             `json:"version"`
	UpdatedAt *time.Time      `json:"updatedAt,omitempty"`
}

// GetWorkspaceState 读取用户在空间里的个人状态；从未保存过时返回空对象与版本 0。
func (s *KnowledgeService) GetWorkspaceState(userID, projectID uuid.UUID) (*WorkspaceState, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var row model.KnowledgeWorkspaceState
	err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &WorkspaceState{State: json.RawMessage(`{}`), Version: 0}, nil
	}
	if err != nil {
		return nil, err
	}
	updated := row.UpdatedAt
	return &WorkspaceState{State: json.RawMessage(row.State), Version: row.Version, UpdatedAt: &updated}, nil
}

// PutWorkspaceState 保存个人状态。baseVersion 必须等于服务端当前版本（首次保存为 0）。
// 版本不一致时返回 ErrWorkspaceVersionConflict 与服务端最新状态，由调用方决定如何合并。
func (s *KnowledgeService) PutWorkspaceState(userID, projectID uuid.UUID, state json.RawMessage, baseVersion int) (*WorkspaceState, *WorkspaceState, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, nil, err
	}
	if len(state) == 0 || len(state) > workspaceStateMaxBytes {
		return nil, nil, ErrValidation
	}
	var probe map[string]json.RawMessage
	if err := json.Unmarshal(state, &probe); err != nil {
		return nil, nil, ErrValidation
	}
	now := time.Now().UTC()
	if baseVersion <= 0 {
		row := model.KnowledgeWorkspaceState{
			ID: uuid.New(), UserID: userID, ProjectID: projectID,
			State: datatypes.JSON(state), Version: 1, CreatedAt: now, UpdatedAt: now,
		}
		if err := s.db.Create(&row).Error; err != nil {
			latest, gerr := s.GetWorkspaceState(userID, projectID)
			if gerr == nil && latest.Version > 0 {
				return nil, latest, ErrWorkspaceVersionConflict
			}
			return nil, nil, err
		}
		return &WorkspaceState{State: state, Version: 1, UpdatedAt: &now}, nil, nil
	}
	res := s.db.Model(&model.KnowledgeWorkspaceState{}).
		Where("user_id = ? AND project_id = ? AND version = ?", userID, projectID, baseVersion).
		Updates(map[string]any{
			"state":      datatypes.JSON(state),
			"version":    baseVersion + 1,
			"updated_at": now,
		})
	if res.Error != nil {
		return nil, nil, res.Error
	}
	if res.RowsAffected == 0 {
		latest, err := s.GetWorkspaceState(userID, projectID)
		if err != nil {
			return nil, nil, err
		}
		return nil, latest, ErrWorkspaceVersionConflict
	}
	return &WorkspaceState{State: state, Version: baseVersion + 1, UpdatedAt: &now}, nil, nil
}

// OpenComment 是跨文档的未解决评论条目。
type OpenComment struct {
	ID        string    `json:"id"`
	DocID     string    `json:"docId"`
	DocTitle  string    `json:"docTitle"`
	AuthorID  string    `json:"authorId"`
	Author    string    `json:"author"`
	Quote     string    `json:"quote"`
	Content   string    `json:"content"`
	Replies   int       `json:"replies"`
	CreatedAt time.Time `json:"createdAt"`
}

// ListOpenComments 列出空间内所有未解决的顶层评论，按创建时间倒序。
func (s *KnowledgeService) ListOpenComments(userID, projectID uuid.UUID, limit int) ([]OpenComment, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	var rows []model.DocComment
	err := s.db.
		Where("resolved = ? AND parent_id IS NULL", false).
		Where("doc_id IN (SELECT id FROM kb_documents WHERE project_id = ?)", projectID).
		Order("created_at DESC").Limit(limit).Find(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]OpenComment, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	docIDs := make([]uuid.UUID, 0, len(rows))
	authorIDs := make([]uuid.UUID, 0, len(rows))
	parentIDs := make([]uuid.UUID, 0, len(rows))
	for _, c := range rows {
		docIDs = append(docIDs, c.DocID)
		authorIDs = append(authorIDs, c.AuthorUserID)
		parentIDs = append(parentIDs, c.ID)
	}
	titles := map[uuid.UUID]string{}
	var docs []model.CanvasDocument
	if err := s.db.Select("id", "title").Where("id IN ?", docIDs).Find(&docs).Error; err == nil {
		for _, d := range docs {
			titles[d.ID] = d.Title
		}
	}
	replyCount := map[uuid.UUID]int{}
	var replies []model.DocComment
	if err := s.db.Select("id", "parent_id").Where("parent_id IN ?", parentIDs).Find(&replies).Error; err == nil {
		for _, r := range replies {
			if r.ParentID != nil {
				replyCount[*r.ParentID]++
			}
		}
	}
	names := s.userNames(authorIDs)
	for _, c := range rows {
		out = append(out, OpenComment{
			ID: c.ID.String(), DocID: c.DocID.String(), DocTitle: titles[c.DocID],
			AuthorID: c.AuthorUserID.String(), Author: names[c.AuthorUserID.String()],
			Quote: c.Quote, Content: c.Content, Replies: replyCount[c.ID], CreatedAt: c.CreatedAt,
		})
	}
	return out, nil
}

// 条 051：这里的第二套检索语法解析器（title:/tag:/from:）已经删除。
//
// 原因：项目内检索走 ParseSearchDSL（knowledge_search_query.go），
// 而全局检索曾经走这里的一套独立解析器 —— 同一个检索串在两个入口
// 有两种语义，正是这次「OR 搜不出结果」这类问题的根源。
// 现在两个入口统一用 ParseSearchDSL，字段限定也由它负责
// （title: / tag: / type: / author: / space: / folder: / from: / to:）。
//
// splitSearchTokens 仍被 knowledge_expand.go 的旧布尔过滤使用，保留。

func splitSearchTokens(raw string) []string {
	var toks []string
	var cur strings.Builder
	quoted := false
	flush := func() {
		if cur.Len() > 0 {
			toks = append(toks, cur.String())
			cur.Reset()
		}
	}
	for _, r := range raw {
		switch {
		case r == '"' || r == '“' || r == '”':
			quoted = !quoted
			cur.WriteRune(r)
		case (r == ' ' || r == '\t' || r == '\n' || r == '　') && !quoted:
			flush()
		default:
			cur.WriteRune(r)
		}
	}
	flush()
	return toks
}
