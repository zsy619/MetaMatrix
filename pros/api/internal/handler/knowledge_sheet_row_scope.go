package handler

import (
	"context"
	"net/http"

	"github.com/cloudwego/hertz/pkg/app"
)

type sheetRowVisibilityBody struct {
	RowKey     string `json:"rowKey"`
	Visibility string `json:"visibility"`
}

// SetSheetRowVisibility 条 56：编辑者设置纯知识表某一行的可见范围。
// PUT /projects/:projectId/knowledge/nodes/:nodeId/data/row-visibility
func (h *KnowledgeHandler) SetSheetRowVisibility(ctx context.Context, c *app.RequestContext) {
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
	var body sheetRowVisibilityBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.SetSheetRowVisibility(uid, projectID, nodeID, body.RowKey, body.Visibility)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}
