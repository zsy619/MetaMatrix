package base

import (
	"context"
	"net/http"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

func (h *Handler) AggregateTable(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	tableID, ok := pathUUID(c, "tableId")
	if !ok {
		return
	}
	var body struct {
		RowField string `json:"rowField"`
		ColField string `json:"colField"`
		ValField string `json:"valField"`
		Agg      string `json:"agg"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		fail(c, http.StatusBadRequest, "invalid body", "40001", err.Error())
		return
	}
	cells, err := h.svc.AggregateTable(ctx, uid, projectID, tableID, body.RowField, body.ColField, body.ValField, body.Agg)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]any{"cells": cells})
}

func (h *Handler) FillRecordSummary(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	recordID, ok := pathUUID(c, "recordId")
	if !ok {
		return
	}
	var body struct {
		FieldID string `json:"fieldId"`
	}
	if err := c.BindAndValidate(&body); err != nil || body.FieldID == "" {
		fail(c, http.StatusBadRequest, "invalid body", "40001", "fieldId required")
		return
	}
	fieldID, err := uuid.Parse(body.FieldID)
	if err != nil {
		fail(c, http.StatusBadRequest, "invalid fieldId", "40001", "fieldId")
		return
	}
	row, err := h.svc.FillRecordSummary(ctx, uid, projectID, recordID, fieldID)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) StatusDurations(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	recordID, ok := pathUUID(c, "recordId")
	if !ok {
		return
	}
	items, err := h.svc.StatusDurations(ctx, uid, projectID, recordID)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]any{"seconds": items})
}

func (h *Handler) IssueRecordShare(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	recordID, ok := pathUUID(c, "recordId")
	if !ok {
		return
	}
	row, err := h.svc.IssueRecordShare(ctx, uid, projectID, recordID)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) PublicRecord(ctx context.Context, c *app.RequestContext) {
	token := c.Param("token")
	row, err := h.svc.PublicRecord(ctx, token)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) SaveExternalSource(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	tableID, ok := pathUUID(c, "tableId")
	if !ok {
		return
	}
	var body struct {
		URL     string `json:"url"`
		Mapping string `json:"mapping"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		fail(c, http.StatusBadRequest, "invalid body", "40001", err.Error())
		return
	}
	row, err := h.svc.SaveExternalSource(ctx, uid, projectID, tableID, body.URL, body.Mapping)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) PullExternalSource(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	tableID, ok := pathUUID(c, "tableId")
	if !ok {
		return
	}
	count, err := h.svc.PullExternalSource(ctx, uid, projectID, tableID)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]any{"created": count})
}

func (h *Handler) TouchCellPresence(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	tableID, ok := pathUUID(c, "tableId")
	if !ok {
		return
	}
	var body struct {
		RecordID string `json:"recordId"`
		FieldID  string `json:"fieldId"`
		Name     string `json:"name"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		fail(c, http.StatusBadRequest, "invalid body", "40001", err.Error())
		return
	}
	recordID, err := uuid.Parse(body.RecordID)
	if err != nil {
		fail(c, http.StatusBadRequest, "invalid recordId", "40001", "recordId")
		return
	}
	fieldID, err := uuid.Parse(body.FieldID)
	if err != nil {
		fail(c, http.StatusBadRequest, "invalid fieldId", "40001", "fieldId")
		return
	}
	if err := h.svc.TouchCellPresence(ctx, uid, projectID, tableID, recordID, fieldID, body.Name); err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) ListCellPresence(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := projectID(c)
	if !ok {
		return
	}
	tableID, ok := pathUUID(c, "tableId")
	if !ok {
		return
	}
	rows, err := h.svc.ListCellPresence(ctx, uid, projectID, tableID)
	if err != nil {
		handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]any{"items": rows})
}
