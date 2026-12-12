package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"html"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"metamatrix/api/internal/kbabc"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// BlockZoom 返回某一块及其下属内容，供「聚焦这一节」使用。
func (s *KnowledgeService) BlockZoom(ownerID, docID, blockID uuid.UUID) ([]model.DocBlock, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.DocBlock
	if err := s.db.Where("document_id = ? AND deleted_at IS NULL", docID).Order("ordinal ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	snaps := make([]kbabc.BlockSnap, 0, len(rows))
	for _, row := range rows {
		parent := ""
		if row.ParentID != nil {
			parent = row.ParentID.String()
		}
		snaps = append(snaps, kbabc.BlockSnap{
			ID: row.ID.String(), ParentID: parent, BlockType: row.BlockType, Depth: row.Depth, Text: row.ContentText,
		})
	}
	kept := map[string]bool{}
	for _, snap := range kbabc.ZoomSubtree(snaps, blockID.String()) {
		kept[snap.ID] = true
	}
	out := make([]model.DocBlock, 0)
	for _, row := range rows {
		if kept[row.ID.String()] {
			out = append(out, row)
		}
	}
	return out, nil
}

// InboundBlockRefs 返回指向该块的引用，不限来源文档。
func (s *KnowledgeService) InboundBlockRefs(ownerID, docID, blockID uuid.UUID) ([]model.DocBlockRef, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var refs []model.DocBlockRef
	if err := s.db.Where("target_block_id = ?", blockID).Order("created_at ASC").Limit(50).Find(&refs).Error; err != nil {
		return nil, err
	}
	return refs, nil
}

// AddBlockRef 记录一条块到块的引用。
func (s *KnowledgeService) AddBlockRef(ownerID, sourceDoc, sourceBlock, targetDoc, targetBlock uuid.UUID, label string) (*model.DocBlockRef, error) {
	if _, err := s.accessDocument(ownerID, sourceDoc, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if _, err := s.accessDocument(ownerID, targetDoc, SpaceRoleViewer); err != nil {
		return nil, err
	}
	label = strings.TrimSpace(label)
	row := &model.DocBlockRef{
		ID: uuid.New(), DocumentID: sourceDoc, SourceBlockID: sourceBlock,
		TargetBlockID: &targetBlock, TargetDocID: &targetDoc,
		RefType: "block", TargetLabel: label, CreatedAt: time.Now().UTC(),
	}
	if err := s.db.Create(row).Error; err != nil {
		return nil, err
	}
	return row, nil
}

// SetBlockAttrs 合并块上的自定义属性。
func (s *KnowledgeService) SetBlockAttrs(ownerID, docID, blockID uuid.UUID, attrs map[string]string) (*model.DocBlock, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	var row model.DocBlock
	if err := s.db.Where("id = ? AND document_id = ? AND deleted_at IS NULL", blockID, docID).First(&row).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	current := map[string]string{}
	if len(row.Attrs) > 0 {
		_ = json.Unmarshal(row.Attrs, &current)
	}
	for key, value := range attrs {
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		if value == "" {
			delete(current, key)
			continue
		}
		current[key] = value
	}
	raw, err := json.Marshal(current)
	if err != nil {
		return nil, err
	}
	if err := s.db.Model(&row).Update("attrs", datatypes.JSON(raw)).Error; err != nil {
		return nil, err
	}
	row.Attrs = raw
	return &row, nil
}

// QueryBlockAttrs 在本项目文档块里按属性查找。
func (s *KnowledgeService) QueryBlockAttrs(ownerID, projectID uuid.UUID, key, value string) ([]model.DocBlock, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	key = strings.TrimSpace(key)
	if key == "" {
		return nil, ErrValidation
	}
	var docIDs []uuid.UUID
	if err := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND document_id IS NOT NULL AND trashed_at IS NULL", projectID).
		Limit(500).Pluck("document_id", &docIDs).Error; err != nil {
		return nil, err
	}
	if len(docIDs) == 0 {
		return []model.DocBlock{}, nil
	}
	var rows []model.DocBlock
	if err := s.db.Where("document_id IN ? AND deleted_at IS NULL", docIDs).Limit(2000).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]model.DocBlock, 0)
	for _, row := range rows {
		attrs := map[string]string{}
		_ = json.Unmarshal(row.Attrs, &attrs)
		if attrs[key] == value {
			out = append(out, row)
		}
	}
	return out, nil
}

// QueryKnowledgeNodes 执行文档内查询块。
func (s *KnowledgeService) QueryKnowledgeNodes(ownerID, projectID uuid.UUID, query kbabc.NodeQuery) ([]model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND trashed_at IS NULL", projectID).Limit(1000).Find(&nodes).Error; err != nil {
		return nil, err
	}
	refs := make([]kbabc.NodeRef, 0, len(nodes))
	byID := map[string]model.KnowledgeNode{}
	for _, node := range nodes {
		refs = append(refs, kbabc.NodeRef{ID: node.ID.String(), Title: node.Title, Alias: node.Alias, NodeType: node.NodeType, Summary: node.Summary})
		byID[node.ID.String()] = node
	}
	matched := kbabc.MatchNodes(refs, query)
	out := make([]model.KnowledgeNode, 0, len(matched))
	for _, item := range matched {
		out = append(out, byID[item.ID])
	}
	return out, nil
}

// UnlinkedMentions 对比正文和目录标题。
func (s *KnowledgeService) UnlinkedMentions(ownerID, projectID, docID uuid.UUID) ([]model.KnowledgeNode, error) {
	doc, err := s.accessDocument(ownerID, docID, SpaceRoleViewer)
	if err != nil {
		return nil, err
	}
	var payload map[string]any
	_ = json.Unmarshal(doc.CurrentData, &payload)
	text, _ := payload["html"].(string)
	var nodes []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND trashed_at IS NULL", projectID).Limit(1000).Find(&nodes).Error; err != nil {
		return nil, err
	}
	refs := make([]kbabc.NodeRef, 0, len(nodes))
	byID := map[string]model.KnowledgeNode{}
	for _, node := range nodes {
		refs = append(refs, kbabc.NodeRef{ID: node.ID.String(), Title: node.Title})
		byID[node.ID.String()] = node
	}
	out := make([]model.KnowledgeNode, 0)
	for _, item := range kbabc.UnlinkedMentions(text, refs) {
		out = append(out, byID[item.ID])
	}
	return out, nil
}

// EnsureDailyNote 取得或创建今天的日记。别名 daily-YYYY-MM-DD 在项目内唯一。
func (s *KnowledgeService) EnsureDailyNote(ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, day time.Time) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if day.IsZero() {
		day = time.Now()
	}
	alias := "daily-" + day.Format("2006-01-02")
	var existing model.KnowledgeNode
	err := s.db.Where("project_id = ? AND alias = ? AND trashed_at IS NULL", projectID, alias).First(&existing).Error
	if err == nil {
		return &existing, nil
	}
	node, err := s.CreateDocWithNodeInSpace(ownerID, projectID, parentID, spaceID, "日记 "+day.Format("2006-01-02"), "📔")
	if err != nil {
		return nil, err
	}
	updated, err := s.UpdateNodeMeta(ownerID, projectID, node.ID, NodeMetaInput{Alias: &alias})
	if err != nil {
		return node, nil
	}
	return updated, nil
}

// CloneNode 在另一个父级挂上指向同一篇内容的快捷方式。
func (s *KnowledgeService) CloneNode(ownerID, projectID, nodeID uuid.UUID, parentID *uuid.UUID) (*model.KnowledgeNode, error) {
	var src model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ? AND trashed_at IS NULL", nodeID, projectID).First(&src).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	title := src.Title
	if !strings.HasPrefix(title, "副本 ") {
		title = "副本 " + title
	}
	return s.CreateShortcut(ownerID, projectID, parentID, &nodeID, src.SpaceID, title)
}

// SetHoistRoot 把个人工作台的目录根临时换成某一文件夹。root 为空则恢复全树。
func (s *KnowledgeService) SetHoistRoot(userID, projectID uuid.UUID, rootID *uuid.UUID) (*WorkspaceState, error) {
	current, err := s.GetWorkspaceState(userID, projectID)
	if err != nil {
		return nil, err
	}
	state := map[string]any{}
	_ = json.Unmarshal(current.State, &state)
	if rootID == nil {
		delete(state, "hoistRootId")
	} else {
		state["hoistRootId"] = rootID.String()
	}
	raw, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	saved, _, err := s.PutWorkspaceState(userID, projectID, raw, current.Version)
	if err != nil {
		return nil, err
	}
	return saved, nil
}

// CreateFlashcard 从一段问答生成闪卡。
func (s *KnowledgeService) CreateFlashcard(ownerID, projectID uuid.UUID, docID, blockID *uuid.UUID, front, back string) (*model.KnowledgeFlashcard, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	front, back = strings.TrimSpace(front), strings.TrimSpace(back)
	if front == "" || back == "" {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	row := &model.KnowledgeFlashcard{
		ID: uuid.New(), ProjectID: projectID, UserID: ownerID, DocumentID: docID, BlockID: blockID,
		Front: front, Back: back, Stability: 1, Difficulty: 5, DueAt: now, CreatedAt: now, UpdatedAt: now,
	}
	if err := s.db.Create(row).Error; err != nil {
		return nil, err
	}
	return row, nil
}

// DueFlashcards 返回已到复习时间的卡片。
func (s *KnowledgeService) DueFlashcards(ownerID, projectID uuid.UUID, limit int) ([]model.KnowledgeFlashcard, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var rows []model.KnowledgeFlashcard
	err := s.db.Where("project_id = ? AND user_id = ? AND due_at <= ?", projectID, ownerID, time.Now().UTC()).
		Order("due_at ASC").Limit(limit).Find(&rows).Error
	return rows, err
}

// ReviewFlashcard 按 1–4 分更新排期并记下事件。
func (s *KnowledgeService) ReviewFlashcard(ownerID, cardID uuid.UUID, rating int) (*model.KnowledgeFlashcard, error) {
	var row model.KnowledgeFlashcard
	if err := s.db.Where("id = ? AND user_id = ?", cardID, ownerID).First(&row).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	now := time.Now().UTC()
	next := kbabc.ReviewCard(kbabc.Card{
		Stability: row.Stability, Difficulty: row.Difficulty, Reps: row.Reps, Lapses: row.Lapses, DueAt: row.DueAt,
	}, rating, now)
	row.Stability, row.Difficulty, row.Reps, row.Lapses, row.DueAt = next.Stability, next.Difficulty, next.Reps, next.Lapses, next.DueAt
	row.UpdatedAt = now
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	_ = s.db.Create(&model.KnowledgeFlashcardReview{ID: uuid.New(), CardID: row.ID, UserID: ownerID, Rating: rating, ReviewedAt: now}).Error
	return &row, nil
}

// AddPDFAnnotation 在附件节点上记一条可回链的批注。
func (s *KnowledgeService) AddPDFAnnotation(ownerID, projectID, nodeID uuid.UUID, page int, quote, note string, blockID, docID *uuid.UUID) (*model.KnowledgePDFAnnotation, error) {
	if _, err := s.getWritableNode(ownerID, projectID, nodeID); err != nil {
		return nil, err
	}
	if page < 1 {
		page = 1
	}
	quote, note = strings.TrimSpace(quote), strings.TrimSpace(note)
	if quote == "" && note == "" {
		return nil, ErrValidation
	}
	row := &model.KnowledgePDFAnnotation{
		ID: uuid.New(), ProjectID: projectID, NodeID: nodeID, Page: page, Quote: quote, Note: note,
		BlockID: blockID, DocumentID: docID, CreatedBy: ownerID, CreatedAt: time.Now().UTC(),
	}
	if err := s.db.Create(row).Error; err != nil {
		return nil, err
	}
	return row, nil
}

// ListPDFAnnotations 列出某个附件上的批注。
func (s *KnowledgeService) ListPDFAnnotations(ownerID, projectID, nodeID uuid.UUID) ([]model.KnowledgePDFAnnotation, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgePDFAnnotation
	err := s.db.Where("project_id = ? AND node_id = ?", projectID, nodeID).Order("page ASC, created_at ASC").Find(&rows).Error
	return rows, err
}

// ClipURL 抓取公开网页，存成一篇文档。拒绝内网地址。
func (s *KnowledgeService) ClipURL(ctx context.Context, ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, rawURL string) (*model.KnowledgeNode, error) {
	if err := kbabc.RejectPrivateHost(rawURL); err != nil {
		return nil, ErrValidation
	}
	body, err := fetchPublicText(ctx, rawURL)
	if err != nil {
		return nil, ErrValidation
	}
	title, text := kbabc.ExtractHTML(body)
	if title == "" {
		title = "剪藏"
	}
	node, err := s.CreateDocWithNodeInSpace(ownerID, projectID, parentID, spaceID, title, "🔖")
	if err != nil {
		return nil, err
	}
	summary := rawURL
	_, _ = s.UpdateNodeMeta(ownerID, projectID, node.ID, NodeMetaInput{Summary: &summary})
	if node.DocumentID != nil {
		page := "<p>来源：<a href=\"" + html.EscapeString(rawURL) + "\">" + html.EscapeString(rawURL) + "</a></p><p>" + html.EscapeString(text) + "</p>"
		payload, _ := json.Marshal(map[string]any{"type": "doc", "html": page})
		_, _ = s.docs().Update(ownerID, *node.DocumentID, UpdateDocumentInput{CurrentData: payload})
	}
	return node, nil
}

func fetchPublicText(ctx context.Context, rawURL string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "MetaMatrixClip/1.0")
	client := &http.Client{
		Timeout: 8 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > 3 {
				return ErrValidation
			}
			return kbabc.RejectPrivateHost(req.URL.String())
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return "", ErrValidation
	}
	host := resp.Request.URL.Hostname()
	ips, err := net.LookupIP(host)
	if err != nil || len(ips) == 0 {
		return "", ErrValidation
	}
	for _, ip := range ips {
		if kbabc.IsPrivateIP(ip) {
			return "", ErrValidation
		}
	}
	limited := io.LimitReader(resp.Body, 1<<20)
	raw, err := io.ReadAll(limited)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

// GetDocSurface 读取文档的页面/白板模式。
func (s *KnowledgeService) GetDocSurface(ownerID, projectID, docID uuid.UUID) (*model.KnowledgeDocSurface, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var row model.KnowledgeDocSurface
	err := s.db.Where("document_id = ?", docID).First(&row).Error
	if err != nil {
		return &model.KnowledgeDocSurface{DocumentID: docID, ProjectID: projectID, Mode: "page", Frames: []byte("[]"), Scene: []byte("{}")}, nil
	}
	return &row, nil
}

// SaveDocSurface 保存白板模式、演示帧和手绘场景。
func (s *KnowledgeService) SaveDocSurface(ownerID, projectID, docID uuid.UUID, mode string, frames, scene json.RawMessage) (*model.KnowledgeDocSurface, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if mode != "edgeless" {
		mode = "page"
	}
	if len(frames) == 0 {
		frames = []byte("[]")
	}
	if len(scene) == 0 {
		scene = []byte("{}")
	}
	now := time.Now().UTC()
	row := model.KnowledgeDocSurface{DocumentID: docID, ProjectID: projectID, Mode: mode, Frames: datatypes.JSON(frames), Scene: datatypes.JSON(scene), UpdatedAt: now}
	err := s.db.Where("document_id = ?", docID).
		Assign(map[string]any{"mode": mode, "frames": datatypes.JSON(frames), "scene": datatypes.JSON(scene), "project_id": projectID, "updated_at": now}).
		FirstOrCreate(&row).Error
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// SaveNodeDataChecked 在期望的更新时间仍匹配时保存导图或表格。
func (s *KnowledgeService) SaveNodeDataChecked(ownerID, projectID, nodeID uuid.UUID, kind string, data json.RawMessage, expected string) (*model.KnowledgeNodeData, error) {
	if strings.TrimSpace(expected) != "" {
		var prev model.KnowledgeNodeData
		if err := s.db.Where("node_id = ?", nodeID).First(&prev).Error; err == nil {
			if !kbabc.SameInstant(prev.UpdatedAt, expected) {
				return nil, ErrNodeVersionConflict
			}
		}
	}
	return s.SaveNodeData(ownerID, projectID, nodeID, kind, data)
}

// MindmapOutline 把导图数据转成大纲文本。
func (s *KnowledgeService) MindmapOutline(ownerID, projectID, nodeID uuid.UUID) (string, error) {
	row, err := s.GetNodeData(ownerID, projectID, nodeID)
	if err != nil {
		return "", err
	}
	var payload struct {
		Nodes []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"nodes"`
		Edges []struct {
			Source string `json:"source"`
			Target string `json:"target"`
		} `json:"edges"`
	}
	if err := json.Unmarshal(row.Data, &payload); err != nil {
		return "", ErrValidation
	}
	refs := make([]kbabc.NodeRef, 0, len(payload.Nodes))
	parent := map[string]string{}
	for _, node := range payload.Nodes {
		refs = append(refs, kbabc.NodeRef{ID: node.ID, Title: node.Title})
	}
	for _, edge := range payload.Edges {
		parent[edge.Target] = edge.Source
	}
	return kbabc.FormatOutline(kbabc.OutlineFromMindmap(refs, parent)), nil
}

// ApplyMindmapOutline 用大纲覆盖导图结构。
func (s *KnowledgeService) ApplyMindmapOutline(ownerID, projectID, nodeID uuid.UUID, text string) (*model.KnowledgeNodeData, error) {
	lines := kbabc.ParseOutline(text)
	if len(lines) == 0 {
		return nil, ErrValidation
	}
	return s.SaveNodeData(ownerID, projectID, nodeID, "mindmap", kbabc.MindmapJSON(lines[0].Title, lines))
}

// ImportMindmapOPML 从 OPML 生成导图。
func (s *KnowledgeService) ImportMindmapOPML(ownerID, projectID, nodeID uuid.UUID, raw string) (*model.KnowledgeNodeData, error) {
	lines, err := kbabc.ParseOPML(raw)
	if err != nil || len(lines) == 0 {
		return nil, ErrValidation
	}
	return s.SaveNodeData(ownerID, projectID, nodeID, "mindmap", kbabc.MindmapJSON(lines[0].Title, lines))
}

// ExportMindmapOPML 把导图导出为 OPML。
func (s *KnowledgeService) ExportMindmapOPML(ownerID, projectID, nodeID uuid.UUID) (string, error) {
	text, err := s.MindmapOutline(ownerID, projectID, nodeID)
	if err != nil {
		return "", err
	}
	return kbabc.FormatOPML(kbabc.ParseOutline(text)), nil
}

// TouchNodePresence 记录谁正在看这张导图或表格。DocID 复用节点 ID。
func (s *KnowledgeService) TouchNodePresence(ownerID, projectID, nodeID uuid.UUID, name string, editing bool) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	now := time.Now().UTC()
	row := model.KnowledgePresence{DocID: nodeID, UserID: ownerID, Name: name, Editing: editing, LastSeen: now}
	return s.db.Where("doc_id = ? AND user_id = ?", nodeID, ownerID).
		Assign(map[string]any{"name": name, "editing": editing, "last_seen": now}).
		FirstOrCreate(&row).Error
}

// ListNodePresence 返回两分钟内仍在线的人。
func (s *KnowledgeService) ListNodePresence(ownerID, projectID, nodeID uuid.UUID) ([]model.KnowledgePresence, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgePresence
	err := s.db.Where("doc_id = ? AND last_seen > ?", nodeID, time.Now().UTC().Add(-2*time.Minute)).Find(&rows).Error
	return rows, err
}

// UpdateShareNodeData 允许「可编辑」分享改思维导图或多维表格的结构化数据。
func (s *KnowledgeService) UpdateShareNodeData(token, password string, data json.RawMessage, viewer *uuid.UUID) (*model.KnowledgeNodeData, error) {
	share, _, err := s.shareWithAccess(token, password, viewer)
	if err != nil {
		return nil, err
	}
	if share.Role != "edit" || share.NodeID == nil {
		return nil, ErrValidation
	}
	kind := shareKind(share)
	if kind != "mindmap" && kind != "sheet" {
		return nil, ErrValidation
	}
	return s.SaveNodeData(share.CreatedBy, share.ProjectID, *share.NodeID, kind, data)
}

func randomToken() string {
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}
