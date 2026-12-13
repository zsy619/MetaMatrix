package handler

import (
	"context"
	"net/http"
	"strconv"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"

	"metamatrix/api/internal/service"
)

// TreeChanges 条 12：目录树的增量变更集。
//
// 参数：
//   - cursor：位置游标（分页接口返回的 cursor）。带了就从该位置继续。
//     不带 = 从零开始，返回全部可见节点（当作 added）。
//   - limit：单组上限，默认 200。
//   - spaceId：可选，只看某个知识库。
//
// 响应：{added, updated, removed, cursor, hasMore}
func (h *KnowledgeHandler) TreeChanges(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var spaceID *uuid.UUID
	if raw := strings.TrimSpace(string(c.Query("spaceId"))); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid spaceId")
			return
		}
		spaceID = &parsed
	}

	cursor := strings.TrimSpace(string(c.Query("cursor")))
	if cursor != "" {
		// 提前校验游标格式，坏游标给 400 而不是 500。
		if _, err := service.DecodeTreeChangeCursor(cursor); err != nil {
			BadRequest(c, "invalid cursor")
			return
		}
	}
	limit, err := parseTreeLimit(string(c.Query("limit")))
	if err != nil {
		BadRequest(c, "invalid limit")
		return
	}
	changes, err := h.svc.TreeChangesSince(uid, projectID, spaceID, cursor, limit)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Has-More", strconv.FormatBool(changes.HasMore))
	c.JSON(http.StatusOK, changes)
}
