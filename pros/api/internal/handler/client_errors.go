package handler

import (
	"context"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"

	"metamatrix/api/internal/middleware"
)

const (
	clientErrorMaxPerMinute = 30
	clientErrorMaxBatch     = 20
)

// ClientError 是前端上报的一条运行时错误。字段都会被截断，避免日志被灌满。
type ClientError struct {
	Message string `json:"message"`
	Stack   string `json:"stack"`
	URL     string `json:"url"`
	Source  string `json:"source"`
	Count   int    `json:"count"`
}

type clientErrorBatch struct {
	Errors []ClientError `json:"errors"`
}

// ClientErrorHandler 接收前端错误并写进后端日志，便于和请求日志放在一起排查。
type ClientErrorHandler struct {
	mu     sync.Mutex
	window map[uuid.UUID][]time.Time
	now    func() time.Time
	logf   func(format string, args ...interface{})
}

func NewClientErrorHandler() *ClientErrorHandler {
	return &ClientErrorHandler{
		window: map[uuid.UUID][]time.Time{},
		now:    time.Now,
		logf:   log.Printf,
	}
}

func truncateRunes(s string, max int) string {
	s = strings.ReplaceAll(strings.ReplaceAll(s, "\n", "\\n"), "\r", "")
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max]) + "…"
}

// allow 滑动窗口限流：每个用户每分钟最多 30 条，防止前端死循环报错把日志打满。
func (h *ClientErrorHandler) allow(uid uuid.UUID, n int) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	kept := h.window[uid][:0]
	for _, t := range h.window[uid] {
		if now.Sub(t) < time.Minute {
			kept = append(kept, t)
		}
	}
	room := clientErrorMaxPerMinute - len(kept)
	if room < 0 {
		room = 0
	}
	if n > room {
		n = room
	}
	for i := 0; i < n; i++ {
		kept = append(kept, now)
	}
	h.window[uid] = kept
	return n
}

// Report 接收：POST /client-errors  {"errors":[{message,stack,url,source,count}]}
func (h *ClientErrorHandler) Report(ctx context.Context, c *app.RequestContext) {
	uid, ok := middleware.UserIDFromCtx(c)
	if !ok {
		Fail(c, http.StatusUnauthorized, "unauthorized", "unauthorized")
		return
	}
	var body clientErrorBatch
	if err := c.BindJSON(&body); err != nil || len(body.Errors) == 0 {
		BadRequest(c, "errors is required")
		return
	}
	if len(body.Errors) > clientErrorMaxBatch {
		body.Errors = body.Errors[:clientErrorMaxBatch]
	}
	accepted := h.allow(uid, len(body.Errors))
	for _, e := range body.Errors[:accepted] {
		h.logf("client error user=%s source=%s count=%d url=%s message=%s stack=%s",
			uid, truncateRunes(e.Source, 24), e.Count, truncateRunes(e.URL, 200),
			truncateRunes(e.Message, 300), truncateRunes(e.Stack, 1200))
	}
	c.JSON(http.StatusOK, map[string]interface{}{
		"accepted": accepted,
		"dropped":  len(body.Errors) - accepted,
	})
}
