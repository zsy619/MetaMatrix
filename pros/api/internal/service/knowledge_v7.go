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

// 知识库 7.0：结构化内容（思维导图 / 多维表格）的分享链接。
//
// 分享面板与文档分享完全一致（权限 / 口令 / 有效期 / 允许复制 / 白名单），
// 差别只在分享页的渲染方式：文档下发 HTML，导图与表格下发结构化 JSON。

// shareKindForNode 把目录节点类型映射成分享内容类型。
//
// 画布节点带 documentId，走文档分享路径（分享对象仍是画布文档）；
// 导图与表格没有文档，单独挂在节点上。
func shareKindForNode(node *model.KnowledgeNode) string {
	switch node.NodeType {
	case "mindmap":
		return "mindmap"
	case "sheet":
		return "sheet"
	default:
		return ""
	}
}

// CreateShareForNode 给知识库节点创建分享链接（导图 / 表格）。
func (s *KnowledgeService) CreateShareForNode(ownerID, projectID, nodeID uuid.UUID, in CreateShareInput) (*model.KnowledgeShare, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	kind := shareKindForNode(node)
	if kind == "" {
		return nil, ErrValidation
	}
	if node.DocumentID != nil {
		if err := s.rejectClassifiedShare(*node.DocumentID); err != nil {
			return nil, err
		}
	}
	role := strings.TrimSpace(in.Role)
	switch role {
	case "", "view", "comment", "edit":
		// 结构化内容没有在线编辑与评论落地，统一按只读处理。
		role = "view"
	default:
		return nil, ErrValidation
	}
	allow, aerr := resolveShareAllowUsers(in)
	if aerr != nil {
		return nil, aerr
	}
	share := &model.KnowledgeShare{
		ID:                uuid.New(),
		NodeID:            &nodeID,
		ProjectID:         projectID,
		Token:             uuid.NewString() + uuid.NewString()[:8],
		Role:              role,
		Kind:              kind,
		CreatedBy:         ownerID,
		ExpiresAt:         in.ExpiresAt,
		AllowCopy:         in.AllowCopy,
		OneTime:           in.OneTime,
		MaxViews:          in.MaxViews,
		PasswordFailLimit: in.PasswordFailLimit,
		AllowUsers:        allow,
		CreatedAt:         time.Now().UTC(),
	}
	if in.Password != "" {
		share.PasswordHash = SharePasswordDigest(in.Password)
	}
	share.HasPassword = in.Password != ""
	if err := s.db.Create(share).Error; err != nil {
		return nil, err
	}
	// GORM 对带 default 标签的零值字段会跳过插入，这里显式补写一次 false。
	if !in.AllowCopy {
		if err := s.db.Model(&model.KnowledgeShare{}).Where("id = ?", share.ID).
			Update("allow_copy", false).Error; err != nil {
			return nil, err
		}
	}
	return share, nil
}

// ListNodeShares 返回知识库节点的分享链接。
func (s *KnowledgeService) ListNodeShares(ownerID, projectID, nodeID uuid.UUID) ([]model.KnowledgeShare, error) {
	if _, err := s.getOwnedNode(ownerID, projectID, nodeID); err != nil {
		return nil, err
	}
	var rows []model.KnowledgeShare
	err := s.db.Where("node_id = ? AND revoked_at IS NULL", nodeID).Order("created_at DESC").Find(&rows).Error
	for i := range rows {
		rows[i].HasPassword = rows[i].PasswordHash != ""
	}
	for i := range rows {
		rows[i].HasPassword = rows[i].PasswordHash != ""
		rows[i].Embed = EmbedCodeIfAllowed("/s/"+rows[i].Token, rows[i].EmbedOrigins)
	}
	return rows, err
}

// resolveNodeShare 取导图 / 表格内容（公开访问，不需要登录态）。
//
// unlocked 表示口令已校验通过：没解锁时只回「需要口令」标记，不泄露正文。
func (s *KnowledgeService) resolveNodeShare(share *model.KnowledgeShare, unlocked bool) (*SharedDoc, error) {
	if share.NodeID == nil {
		return nil, ErrDocumentNotFound
	}
	var node model.KnowledgeNode
	if err := s.db.Where("id = ?", share.NodeID).First(&node).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	// 有口令的分享：没有口令就不返回正文，只提示需要口令。
	if share.PasswordHash != "" && !unlocked {
		return &SharedDoc{
			Token:            share.Token,
			ProjectID:        share.ProjectID.String(),
			EmbedOrigins:     share.EmbedOrigins,
			Role:             share.Role,
			Kind:             shareKind(share),
			Title:            node.Title,
			ExpiresAt:        share.ExpiresAt,
			AllowCopy:        share.AllowCopy,
			RequiresPassword: true,
		}, nil
	}
	var row model.KnowledgeNodeData
	if err := s.db.Where("node_id = ?", *share.NodeID).First(&row).Error; err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
		// 节点还没保存过内容：下发默认结构，分享页展示空表格而不是 404。
		row = model.KnowledgeNodeData{
			NodeID: *share.NodeID,
			Kind:   shareKindForNode(&node),
			Data:   datatypes.JSON(defaultNodeData(shareKindForNode(&node))),
		}
	}
	data := json.RawMessage(row.Data)
	if shareKind(share) == "sheet" {
		if live, ok := s.liveBaseSheet(nil, share.ProjectID, *share.NodeID); ok {
			data = live
		} else {
			// 条 56：纯知识表公开分享不返回 restricted 行。
			data = s.scopePublicPureSheet(*share.NodeID, row.Data)
		}
	}
	return &SharedDoc{
		Token:     share.Token,
		ProjectID: share.ProjectID.String(),
			EmbedOrigins: share.EmbedOrigins,
		Role:      share.Role,
		Kind:      shareKind(share),
		Title:     node.Title,
		Data:      data,
		ExpiresAt: share.ExpiresAt,
		AllowCopy: share.AllowCopy,
		AllowedExports: ParseAllowedExports(share.AllowedExports),
		ExportsBlocked: ShareExportBlocked(share.AllowedExports),
	}, nil
}

// liveBaseSheet 用节点上挂着的 Base 现查最多 200 行（条 56）。
// viewer 为空时只返回 visibility=space 的记录（公开分享/嵌入访客；对齐 SheetRowActorShareAnon，
// 分享 edit 角色同样走此路径，不见 restricted）。
// 有登录态时按记录级可见范围过滤（空间管理员看全部）。
func (s *KnowledgeService) liveBaseSheet(viewer *uuid.UUID, projectID, nodeID uuid.UUID) ([]byte, bool) {
	var app model.BaseApp
	if err := s.db.Where("node_id = ? AND status = 1 AND deleted_at IS NULL", nodeID).First(&app).Error; err != nil {
		return nil, false
	}
	var table model.BaseTable
	if err := s.db.Where("base_id = ? AND status = 1 AND deleted_at IS NULL", app.ID).Order("sort_order ASC").First(&table).Error; err != nil {
		return nil, false
	}
	var fields []model.BaseField
	if err := s.db.Where("table_id = ? AND status = 1", table.ID).Order("sort_order ASC").Find(&fields).Error; err != nil || len(fields) == 0 {
		return nil, false
	}
	q := s.db.Where("table_id = ? AND deleted_at IS NULL", table.ID).Order("sort_order ASC").Limit(200)
	q = s.scopeBaseRecordsQuery(q, viewer, projectID)
	var records []model.BaseRecord
	if err := q.Find(&records).Error; err != nil {
		return nil, false
	}
	type sheetField struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Type string `json:"type"`
	}
	type sheetRow struct {
		ID    string         `json:"id"`
		Cells map[string]any `json:"cells"`
	}
	outFields := make([]sheetField, 0, len(fields))
	for _, field := range fields {
		kind := "text"
		switch field.Type {
		case "number", "currency", "percent", "rating":
			kind = "number"
		case "date", "datetime":
			kind = "date"
		case "single_select":
			kind = "select"
		case "multi_select":
			kind = "multiSelect"
		case "checkbox":
			kind = "checkbox"
		case "link":
			kind = "link"
		case "user", "user_group":
			kind = "person"
		}
		outFields = append(outFields, sheetField{ID: field.ID.String(), Name: field.Name, Type: kind})
	}
	outRows := make([]sheetRow, 0, len(records))
	for _, rec := range records {
		cells := map[string]any{}
		_ = json.Unmarshal(rec.Data, &cells)
		outRows = append(outRows, sheetRow{ID: rec.ID.String(), Cells: cells})
	}
	raw, err := json.Marshal(map[string]any{
		"fields": outFields,
		"rows":   outRows,
		"views": []map[string]any{{
			"id": "live", "name": table.Name, "type": "grid",
			"filters": []any{}, "sortBy": nil, "sortOrder": "asc", "groupBy": nil,
		}},
		"live": true,
	})
	if err != nil {
		return nil, false
	}
	return raw, true
}

// scopeBaseRecordsQuery 对齐 Base applyRecordScope（条 56）：space / 本人创建 / user·department·group grants。
func (s *KnowledgeService) scopeBaseRecordsQuery(q *gorm.DB, viewer *uuid.UUID, projectID uuid.UUID) *gorm.DB {
	if q == nil {
		return q
	}
	if viewer != nil && s.assertSpaceAccess(*viewer, projectID, SpaceRoleAdmin) == nil {
		return q
	}
	if viewer == nil {
		return q.Where("visibility = ?", "space")
	}
	uid := *viewer
	now := time.Now().UTC()
	department := s.knowledgeUserDepartment(uid)
	grantCond := "((g.subject_type = 'user' AND g.user_id = ?) OR (g.subject_type = 'department' AND g.subject_id = ?))"
	args := []any{"space", uid, now, uid, department}
	if groupIDs := s.knowledgeUserGroupIDs(uid, projectID); len(groupIDs) > 0 {
		grantCond = "(" + grantCond + " OR (g.subject_type = 'group' AND g.subject_id IN ?))"
		args = append(args, groupIDs)
	}
	return q.Where(
		"(visibility = ? OR created_by = ? OR id IN (SELECT g.record_id FROM base_record_grants g WHERE (g.expires_at IS NULL OR g.expires_at > ?) AND "+grantCond+"))",
		args...,
	)
}

func (s *KnowledgeService) knowledgeUserDepartment(userID uuid.UUID) string {
	if userID == uuid.Nil {
		return ""
	}
	var u model.User
	if err := s.db.Select("department").Where("id = ?", userID).First(&u).Error; err != nil {
		return ""
	}
	return strings.TrimSpace(u.Department)
}

func (s *KnowledgeService) knowledgeUserGroupIDs(userID, projectID uuid.UUID) []string {
	if userID == uuid.Nil {
		return nil
	}
	if !s.db.Migrator().HasTable(&model.BaseUserGroup{}) {
		return nil
	}
	var rows []model.BaseUserGroup
	if err := s.db.
		Where("project_id = ? AND status = 1", projectID).
		Where("members @> ?::jsonb", `"`+userID.String()+`"`).
		Find(&rows).Error; err != nil {
		return nil
	}
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		out = append(out, row.ID.String())
	}
	return out
}


