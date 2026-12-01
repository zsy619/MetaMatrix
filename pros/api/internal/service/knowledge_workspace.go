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

// SearchSyntax 是从检索串里拆出的字段限定：title:xx tag:xx from:xx。
type SearchSyntax struct {
	Rest  string
	Title string
	Tag   string
	From  string
}

// ParseSearchSyntax 解析 `title:` / `tag:` / `from:` 前缀（也认全角冒号），
// 其余文本原样留在 Rest。值里有空格时用英文或中文双引号包起来。
func ParseSearchSyntax(raw string) SearchSyntax {
	var out SearchSyntax
	rest := make([]string, 0, 4)
	for _, tok := range splitSearchTokens(raw) {
		key, val, ok := cutSearchField(tok)
		if !ok {
			rest = append(rest, tok)
			continue
		}
		switch key {
		case "title":
			out.Title = val
		case "tag":
			out.Tag = val
		case "from":
			out.From = val
		}
	}
	out.Rest = strings.TrimSpace(strings.Join(rest, " "))
	return out
}

func cutSearchField(tok string) (key, val string, ok bool) {
	tok = strings.ReplaceAll(tok, "：", ":")
	i := strings.Index(tok, ":")
	if i <= 0 {
		return "", "", false
	}
	key = strings.ToLower(tok[:i])
	if key != "title" && key != "tag" && key != "from" {
		return "", "", false
	}
	val = strings.Trim(tok[i+1:], "\"“”")
	if val == "" {
		return "", "", false
	}
	return key, val, true
}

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
