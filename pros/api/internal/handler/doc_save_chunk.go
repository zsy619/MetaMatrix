package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"

	"github.com/cloudwego/hertz/pkg/app"

	"metamatrix/api/internal/service"
)

type prepareDocSaveChunkBody struct {
	SizeBytes int64 `json:"sizeBytes"`
	PartSize  int64 `json:"partSize"`
}

func (h *DocumentsHandler) PrepareSaveChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var body prepareDocSaveChunkBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	meta, err := h.svc.PrepareDocSaveChunk(uid, id, body.SizeBytes, body.PartSize)
	if handleDocErr(c, err, nil) {
		return
	}
	c.JSON(http.StatusOK, meta)
}

func (h *DocumentsHandler) PutSaveChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	uploadID := c.Param("uploadId")
	index, err := service.ParseDocSaveChunkIndex(c.Query("index"))
	if err != nil {
		BadRequest(c, "invalid index")
		return
	}
	if err := h.svc.PutDocSaveChunk(uid, id, uploadID, index, bytes.NewReader(c.Request.Body())); err != nil {
		if handleDocErr(c, err, nil) {
			return
		}
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (h *DocumentsHandler) FinishSaveChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	uploadID := c.Param("uploadId")
	raw, err := h.svc.FinishDocSaveChunk(uid, id, uploadID)
	if handleDocErr(c, err, nil) {
		return
	}
	var body updateDocBody
	if err := json.Unmarshal(raw, &body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	hasExpected := false
	var probe map[string]json.RawMessage
	_ = json.Unmarshal(raw, &probe)
	if _, exists := probe["expectedHeadRevisionId"]; exists {
		hasExpected = true
	}
	doc, err := h.svc.Update(uid, id, service.UpdateDocumentInput{
		Title:                  body.Title,
		Notes:                  body.Notes,
		CurrentData:            body.CurrentData,
		ExpectedHeadRevisionID: body.ExpectedHeadRevisionID,
		HasExpected:            hasExpected,
		ExpectedSaveVersion:    body.ExpectedSaveVersion,
		Checkpoint:             body.Checkpoint,
		OperationID:            body.OperationID,
	})
	if handleDocErr(c, err, doc) {
		return
	}
	c.JSON(http.StatusOK, doc)
}
