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
	share := &model.KnowledgeShare{
		ID:        uuid.New(),
		NodeID:    &nodeID,
		ProjectID: projectID,
		Token:     uuid.NewString() + uuid.NewString()[:8],
		Role:      role,
		Kind:      kind,
		CreatedBy: ownerID,
		ExpiresAt: in.ExpiresAt,
		AllowCopy: in.AllowCopy,
		CreatedAt: time.Now().UTC(),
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
		if live, ok := s.liveBaseSheet(*share.NodeID); ok {
			data = live
		}
	}
	return &SharedDoc{
		Token:     share.Token,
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

// liveBaseSheet 用节点上挂着的 Base 现查最多 200 行，分享页打开时看到的是当前数据。
func (s *KnowledgeService) liveBaseSheet(nodeID uuid.UUID) ([]byte, bool) {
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
	var records []model.BaseRecord
	if err := s.db.Where("table_id = ? AND deleted_at IS NULL", table.ID).Order("sort_order ASC").Limit(200).Find(&records).Error; err != nil {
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
