package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"metamatrix/api/internal/kbabc"
	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

func (h *KnowledgeHandler) BlockZoom(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	blockID, ok := parseID(c, "blockId")
	if !ok {
		return
	}
	rows, err := h.svc.BlockZoom(uid, docID, blockID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) InboundBlockRefs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	blockID, ok := parseID(c, "blockId")
	if !ok {
		return
	}
	rows, err := h.svc.InboundBlockRefs(uid, docID, blockID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) AddBlockRef(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	var body struct {
		SourceBlockID string `json:"sourceBlockId"`
		TargetDocID   string `json:"targetDocId"`
		TargetBlockID string `json:"targetBlockId"`
		Label         string `json:"label"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	sourceBlock, err := uuid.Parse(body.SourceBlockID)
	if err != nil {
		BadRequest(c, "invalid sourceBlockId")
		return
	}
	targetDoc, err := uuid.Parse(body.TargetDocID)
	if err != nil {
		BadRequest(c, "invalid targetDocId")
		return
	}
	targetBlock, err := uuid.Parse(body.TargetBlockID)
	if err != nil {
		BadRequest(c, "invalid targetBlockId")
		return
	}
	row, err := h.svc.AddBlockRef(uid, docID, sourceBlock, targetDoc, targetBlock, body.Label)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, row)
}

func (h *KnowledgeHandler) SetBlockAttrs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	blockID, ok := parseID(c, "blockId")
	if !ok {
		return
	}
	var body struct {
		Attrs map[string]string `json:"attrs"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.SetBlockAttrs(uid, docID, blockID, body.Attrs)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) QueryNodes(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body kbabc.NodeQuery
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	rows, err := h.svc.QueryKnowledgeNodes(uid, projectID, body)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) QueryBlockAttrs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.QueryBlockAttrs(uid, projectID, c.Query("key"), c.Query("value"))
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) UnlinkedMentions(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	rows, err := h.svc.UnlinkedMentions(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) EnsureDailyNote(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body struct {
		ParentID string `json:"parentId"`
		SpaceID  string `json:"spaceId"`
		Day      string `json:"day"`
	}
	_ = c.BindAndValidate(&body)
	parentID := optUUID(body.ParentID)
	spaceID := optUUID(body.SpaceID)
	day, _ := time.Parse("2006-01-02", body.Day)
	node, err := h.svc.EnsureDailyNote(uid, projectID, parentID, spaceID, day)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, node)
}

func (h *KnowledgeHandler) CloneNode(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body struct {
		ParentID string `json:"parentId"`
	}
	_ = c.BindAndValidate(&body)
	parentID := optUUID(body.ParentID)
	node, err := h.svc.CloneNode(uid, projectID, nodeID, parentID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, node)
}

func (h *KnowledgeHandler) SetHoistRoot(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body struct {
		RootID string `json:"rootId"`
	}
	_ = c.BindAndValidate(&body)
	rootID := optUUID(body.RootID)
	state, err := h.svc.SetHoistRoot(uid, projectID, rootID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, state)
}

func (h *KnowledgeHandler) CreateFlashcard(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body struct {
		DocumentID string `json:"documentId"`
		BlockID    string `json:"blockId"`
		Front      string `json:"front"`
		Back       string `json:"back"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	docID := optUUID(body.DocumentID)
	blockID := optUUID(body.BlockID)
	row, err := h.svc.CreateFlashcard(uid, projectID, docID, blockID, body.Front, body.Back)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, row)
}

func (h *KnowledgeHandler) DueFlashcards(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.DueFlashcards(uid, projectID, 20)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) ReviewFlashcard(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	cardID, ok := parseID(c, "cardId")
	if !ok {
		return
	}
	var body struct {
		Rating int `json:"rating"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.ReviewFlashcard(uid, cardID, body.Rating)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) AddPDFAnnotation(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body struct {
		Page       int    `json:"page"`
		Quote      string `json:"quote"`
		Note       string `json:"note"`
		BlockID    string `json:"blockId"`
		DocumentID string `json:"documentId"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	blockID := optUUID(body.BlockID)
	docID := optUUID(body.DocumentID)
	row, err := h.svc.AddPDFAnnotation(uid, projectID, nodeID, body.Page, body.Quote, body.Note, blockID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, row)
}

func (h *KnowledgeHandler) ListPDFAnnotations(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	rows, err := h.svc.ListPDFAnnotations(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) ClipURL(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body struct {
		URL      string `json:"url"`
		ParentID string `json:"parentId"`
		SpaceID  string `json:"spaceId"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	parentID := optUUID(body.ParentID)
	spaceID := optUUID(body.SpaceID)
	node, err := h.svc.ClipURL(ctx, uid, projectID, parentID, spaceID, body.URL)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, node)
}

func (h *KnowledgeHandler) GetDocSurface(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	row, err := h.svc.GetDocSurface(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) SaveDocSurface(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	var body struct {
		Mode   string          `json:"mode"`
		Frames json.RawMessage `json:"frames"`
		Scene  json.RawMessage `json:"scene"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.SaveDocSurface(uid, projectID, docID, body.Mode, body.Frames, body.Scene)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) MindmapOutline(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	if string(c.Method()) == http.MethodGet {
		text, err := h.svc.MindmapOutline(uid, projectID, nodeID)
		if handleKnowledgeErr(c, err) {
			return
		}
		c.JSON(http.StatusOK, map[string]string{"outline": text})
		return
	}
	var body struct {
		Outline string `json:"outline"`
		OPML    string `json:"opml"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	var err error
	if body.OPML != "" {
		_, err = h.svc.ImportMindmapOPML(uid, projectID, nodeID, body.OPML)
	} else {
		_, err = h.svc.ApplyMindmapOutline(uid, projectID, nodeID, body.Outline)
	}
	if handleKnowledgeErr(c, err) {
		return
	}
	text, err := h.svc.MindmapOutline(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"outline": text})
}

func (h *KnowledgeHandler) ExportMindmapOPML(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	text, err := h.svc.ExportMindmapOPML(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"opml": text})
}

func (h *KnowledgeHandler) TouchNodePresence(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body struct {
		Name    string `json:"name"`
		Editing bool   `json:"editing"`
	}
	_ = c.BindAndValidate(&body)
	if err := h.svc.TouchNodePresence(uid, projectID, nodeID, body.Name, body.Editing); handleKnowledgeErr(c, err) {
		return
	}
	rows, err := h.svc.ListNodePresence(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) UpdateShareNodeData(ctx context.Context, c *app.RequestContext) {
	var body struct {
		Password string          `json:"password"`
		Data     json.RawMessage `json:"data"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	viewer, _ := h.optionalOwner(c)
	row, err := h.svc.UpdateShareNodeData(c.Param("token"), body.Password, body.Data, viewer)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// 编译期确认服务方法仍被处理器引用。
func optUUID(raw string) *uuid.UUID {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return nil
	}
	return &id
}

var _ = service.ErrValidation
