package handler

import (
	"context"
	"net/http"
	"strings"

	"metamatrix/api/internal/ai"
	"metamatrix/api/internal/middleware"

	"github.com/cloudwego/hertz/pkg/app"
)

// AiWriteHandler 提供富文本编辑器的 AI 写作能力（对齐飞书的「改写 / 续写 / 总结」）。
//
// 说明：
// - 只在配置了 AI（AI_API_KEY + AI_MODEL）时可用；没配置时 Status 返回 enabled=false，
//   Rewrite 返回 503，前端据此回退到本地规则改写，不影响编辑。
// - 文本长度有上限，避免一次请求把大段正文塞给模型。
// - 模型只输出改写后的正文，前端直接替换选区。
type AiWriteHandler struct {
	client *ai.Client
}

func NewAiWriteHandler(client *ai.Client) *AiWriteHandler { return &AiWriteHandler{client: client} }

/** 单次改写允许的最大字符数。 */
const aiWriteMaxChars = 8000

/** 改写模式白名单。 */
var aiWriteModes = map[string]string{
	"polish":   "润色：保持原意，改写得更通顺、简洁，去掉口水话。",
	"shorten":  "缩写：保留核心信息，压缩到原来的三分之一左右。",
	"expand":   "扩写：保持原意不变，补充必要的解释与细节，不要编造事实。",
	"formal":   "正式：把口语表达改成书面表达，保持原意。",
	"bullets":  "要点：提炼成若干条要点，每行一条，以「- 」开头。",
	"continue": "续写：接着上文自然地写下去，一到两句，保持同样的语气。",
	"summary":  "总结：用两三句话概括这段内容的要点。",
	"translate": "翻译：翻译成英文，只输出译文。",
}

type aiWriteRequest struct {
	Text    string `json:"text"`
	Mode    string `json:"mode"`
	Context string `json:"context"`
}

// Status GET /ai/status
// 前端启动时问一次：AI 是否可用，决定菜单里给不给「AI 改写」。
func (h *AiWriteHandler) Status(ctx context.Context, c *app.RequestContext) {
	if _, ok := middleware.UserIDFromCtx(c); !ok {
		c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	enabled := h.client != nil && h.client.Enabled()
	mode := "local"
	if enabled {
		mode = "ai"
	}
	c.JSON(http.StatusOK, map[string]interface{}{
		"enabled": enabled,
		"mode":    mode,
		"modes":   aiWriteModeList(),
	})
}

// Rewrite POST /ai/rewrite
// 把选区文本按模式改写后返回；AI 未配置时返回 503（前端回退本地规则）。
func (h *AiWriteHandler) Rewrite(ctx context.Context, c *app.RequestContext) {
	if _, ok := middleware.UserIDFromCtx(c); !ok {
		c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req aiWriteRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		c.JSON(http.StatusBadRequest, map[string]string{"error": "没有可改写的文本"})
		return
	}
	if len([]rune(text)) > aiWriteMaxChars {
		c.JSON(http.StatusRequestEntityTooLarge, map[string]string{
			"error": "选区太长，请分段改写",
		})
		return
	}
	mode := strings.TrimSpace(req.Mode)
	instruction, ok := aiWriteModes[mode]
	if !ok {
	c.JSON(http.StatusBadRequest, map[string]string{"error": "不支持的改写模式"})
		return
	}
	if h.client == nil || !h.client.Enabled() {
		c.JSON(http.StatusServiceUnavailable, map[string]string{
			"error": "AI 服务未配置，已改用本地规则",
			"mode":  "local",
		})
		return
	}

	prompt := instruction + "\n\n只输出改写后的正文，不要解释、不要加引号、不要重复指令。\n\n原文：\n" + text
	if ctxText := strings.TrimSpace(req.Context); ctxText != "" {
		if len([]rune(ctxText)) > 2000 {
			ctxText = string([]rune(ctxText)[:2000])
		}
		prompt += "\n\n上文（仅供理解语气，不要重复输出）：\n" + ctxText
	}
	out, err := h.client.Complete(ctx, prompt, 1200)
	if err != nil || strings.TrimSpace(out) == "" {
		message := "AI 改写失败，已改用本地规则"
		if err != nil {
			message = "AI 改写失败：" + err.Error() + "，已改用本地规则"
		}
		c.JSON(http.StatusBadGateway, map[string]string{"error": message, "mode": "local"})
		return
	}
	c.JSON(http.StatusOK, map[string]interface{}{
		"mode": "ai",
		"text": strings.TrimSpace(out),
	})
}

/** 可用模式列表（前端菜单按这个渲染）。 */
func aiWriteModeList() []string {
	out := make([]string, 0, len(aiWriteModes))
	for key := range aiWriteModes {
		out = append(out, key)
	}
	return out
}
