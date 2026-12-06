package handler

import (
	"context"
	"net/http"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
)

// LinkPreview 抓取链接卡片预览（标题 + 转存后的封面图）。
//
// 抓取在服务端完成并走 netguard：内网 / 云元数据地址一律拒绝，
// 前端不再直接访问用户填的第三方地址。
func (h *KnowledgeHandler) LinkPreview(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	var body struct {
		URL string `json:"url"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		Fail(c, http.StatusBadRequest, "invalid body", "validation_error")
		return
	}
	raw := strings.TrimSpace(body.URL)
	if raw == "" {
		Fail(c, http.StatusBadRequest, "url is required", "validation_error")
		return
	}
	preview, err := h.svc.FetchLinkPreview(ctx, uid, raw)
	if err != nil {
		if handleKnowledgeErr(c, err) {
			return
		}
		Fail(c, http.StatusBadGateway, "fetch link preview failed", "link_preview_failed")
		return
	}
	c.JSON(http.StatusOK, preview)
}
