package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
)

// GetWorkspaceState 读取当前用户在空间里的个人工作台状态。
func (h *KnowledgeHandler) GetWorkspaceState(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	state, err := h.svc.GetWorkspaceState(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, state)
}

type workspaceStateBody struct {
	State   json.RawMessage `json:"state"`
	Version int             `json:"version"`
}

// PutWorkspaceState 保存个人工作台状态；版本落后时返回 409 并带上服务端最新状态。
func (h *KnowledgeHandler) PutWorkspaceState(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body workspaceStateBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	saved, latest, err := h.svc.PutWorkspaceState(uid, projectID, body.State, body.Version)
	if errors.Is(err, service.ErrWorkspaceVersionConflict) {
		Conflict(c, "workspace state version conflict", map[string]interface{}{"latest": latest})
		return
	}
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, saved)
}

// ListOpenComments 列出空间内所有未解决的评论。
func (h *KnowledgeHandler) ListOpenComments(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(string(c.Query("limit")))
	rows, err := h.svc.ListOpenComments(uid, projectID, limit)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}
