package service

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// PermMatrixRow 是「内部角色 / 外部分享」能力对照表的一行。
type PermMatrixRow struct {
	Role    string `json:"role"`
	Action  string `json:"action"`
	Allowed bool   `json:"allowed"`
	Scope   string `json:"scope"` // internal | share
	Note    string `json:"note"`
}

// PermissionMatrix 返回静态能力矩阵，供设置页自检展示。
func PermissionMatrix() []PermMatrixRow {
	base := []PermMatrixRow{
		{Role: "owner/admin", Action: "manage_members", Allowed: true, Scope: "internal", Note: "管理成员与角色"},
		{Role: "owner/admin", Action: "edit_docs", Allowed: true, Scope: "internal", Note: "读写文档"},
		{Role: "owner/admin", Action: "export", Allowed: true, Scope: "internal", Note: "导出子树"},
		{Role: "editor", Action: "manage_members", Allowed: false, Scope: "internal", Note: "不可改成员"},
		{Role: "editor", Action: "edit_docs", Allowed: true, Scope: "internal", Note: "读写文档"},
		{Role: "editor", Action: "export", Allowed: true, Scope: "internal", Note: "导出子树"},
		{Role: "viewer", Action: "manage_members", Allowed: false, Scope: "internal", Note: "只读"},
		{Role: "viewer", Action: "edit_docs", Allowed: false, Scope: "internal", Note: "只读；评论视 ViewerCanComment"},
		{Role: "viewer", Action: "export", Allowed: true, Scope: "internal", Note: "可见范围内可导出"},
		{Role: "share_viewer", Action: "edit_docs", Allowed: false, Scope: "share", Note: "外部分享链接默认只读"},
		{Role: "share_viewer", Action: "copy_export", Allowed: false, Scope: "share", Note: "AllowCopy=false 时服务端拒绝导出"},
		{Role: "share_commenter", Action: "comment", Allowed: true, Scope: "share", Note: "分享可评论角色"},
		{Role: "share_editor", Action: "edit_docs", Allowed: true, Scope: "share", Note: "分享可编辑角色（若开启）"},
	}
	// 条 56：嵌入/分享角色 × 行可见范围拒绝语义对照表。
	return append(base, SheetRowShareCrossMatrix()...)
}

// PermSelfCheckRow 是当前用户对照矩阵的自检结果。
type PermSelfCheckRow struct {
	Action  string `json:"action"`
	Expect  bool   `json:"expect"`
	Actual  bool   `json:"actual"`
	OK      bool   `json:"ok"`
	Detail  string `json:"detail"`
}

// SelfCheckPermissionMatrix 用当前用户在项目内的角色，对若干写入口做一次实跑自检。
func (s *KnowledgeService) SelfCheckPermissionMatrix(userID, projectID uuid.UUID) (role string, rows []PermSelfCheckRow, err error) {
	role = "none"
	if e := s.assertSpaceAccess(userID, projectID, SpaceRoleAdmin); e == nil {
		role = "admin"
	} else if e := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); e == nil {
		role = "editor"
	} else if e := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); e == nil {
		role = "viewer"
	} else {
		return role, nil, e
	}
	canEdit := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor) == nil
	canAdmin := s.assertSpaceAccess(userID, projectID, SpaceRoleAdmin) == nil
	expectEdit := role == "admin" || role == "editor"
	expectAdmin := role == "admin"
	rows = []PermSelfCheckRow{
		{Action: "edit_docs", Expect: expectEdit, Actual: canEdit, OK: expectEdit == canEdit, Detail: "assertSpaceAccess(editor)"},
		{Action: "manage_members", Expect: expectAdmin, Actual: canAdmin, OK: expectAdmin == canAdmin, Detail: "assertSpaceAccess(admin)"},
	}
	return role, rows, nil
}

// NotifySavedSearchSubscribers 文档变更后，按已订阅的保存搜索通知所有者（简单标题包含匹配）。
func NotifySavedSearchSubscribers(db *gorm.DB, actorID, projectID, docID uuid.UUID, title string) {
	if db == nil || docID == uuid.Nil {
		return
	}
	var views []model.KnowledgeCatalogView
	if err := db.Where("project_id = ? AND subscribed = ?", projectID, true).Find(&views).Error; err != nil {
		return
	}
	title = strings.TrimSpace(title)
	now := time.Now().UTC()
	for _, v := range views {
		if v.UserID == actorID {
			continue
		}
		q := strings.TrimSpace(v.Query)
		if q == "" {
			continue
		}
		needle := q
		if i := strings.IndexByte(q, ':'); i > 0 && i < 12 {
			needle = strings.TrimSpace(q[i+1:])
		}
		if needle == "" {
			continue
		}
		if title != "" && !strings.Contains(strings.ToLower(title), strings.ToLower(needle)) {
			continue
		}
		doc := docID
		n := model.UserNotification{
			ID:        uuid.New(),
			UserID:    v.UserID,
			ActorID:   actorID,
			DocID:     &doc,
			Kind:      "saved_search",
			Title:     "保存的搜索有更新",
			Body:      "「" + v.Name + "」匹配到文档变更",
			CreatedAt: now,
		}
		_ = db.Create(&n).Error
	}
}

// FireSpaceWebhook 异步向知识库配置的 WebhookURL POST 事件（失败静默）。
func (s *KnowledgeService) FireSpaceWebhook(spaceID uuid.UUID, event string, payload map[string]any) {
	if s == nil || s.db == nil {
		return
	}
	FireSpaceWebhookDB(s.db, spaceID, event, payload)
}

// FireSpaceWebhookDB 供 DocumentService 等只有 *gorm.DB 的路径调用。
func FireSpaceWebhookDB(db *gorm.DB, spaceID uuid.UUID, event string, payload map[string]any) {
	if db == nil || spaceID == uuid.Nil {
		return
	}
	var sp model.KnowledgeSpace
	if err := db.Select("id", "project_id", "webhook_url").Where("id = ?", spaceID).First(&sp).Error; err != nil {
		return
	}
	url := strings.TrimSpace(sp.WebhookURL)
	if url == "" || utf8.RuneCountInString(url) > 512 {
		return
	}
	if !strings.HasPrefix(url, "https://") && !strings.HasPrefix(url, "http://") {
		return
	}
	body := map[string]any{
		"event":     event,
		"spaceId":   sp.ID.String(),
		"projectId": sp.ProjectID.String(),
		"at":        time.Now().UTC().Format(time.RFC3339),
	}
	for k, v := range payload {
		body[k] = v
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return
	}
	go func(u string, data []byte) {
		client := &http.Client{Timeout: 4 * time.Second}
		req, err := http.NewRequest(http.MethodPost, u, bytes.NewReader(data))
		if err != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("User-Agent", "MetaMatrix-KB-Webhook/1")
		resp, err := client.Do(req)
		if err != nil {
			return
		}
		_ = resp.Body.Close()
	}(url, raw)
}
