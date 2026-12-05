package middleware

import (
	"context"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
)

// SecurityHeaders sets baseline response headers. It does not log request bodies.
func SecurityHeaders() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "no-referrer")
		c.Header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		c.Next(ctx)
	}
}

// ParseCORSOrigins reads a comma-separated allowlist. A wildcard is ignored
// so credentials cannot be paired with an open origin.
func ParseCORSOrigins(raw string) []string {
	defaults := []string{"http://localhost:5173", "http://127.0.0.1:5173"}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return defaults
	}
	var out []string
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" || part == "*" {
			continue
		}
		out = append(out, part)
	}
	if len(out) == 0 {
		return defaults
	}
	return out
}

// NoStore 让响应不被浏览器 / 中间代理缓存。
//
// 分享接口的响应里是**按分享 token 授权**的正文：token 出现在 URL 里，
// 一旦被浏览器缓存或被 CDN 缓存，拿到链接的人（甚至拿到缓存副本的人）
// 在链接失效后仍能读到内容，撤销分享也撤不干净。
//
// 落地范围：所有「凭 URL 里的凭证返回内容」的公开接口（分享、公开表单）。
func NoStore() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		c.Header("Cache-Control", "no-store, no-cache, must-revalidate, private")
		c.Header("Pragma", "no-cache")
		c.Next(ctx)
	}
}
