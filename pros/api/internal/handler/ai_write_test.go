package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/ai"
	"metamatrix/api/internal/middleware"

	"github.com/cloudwego/hertz/pkg/common/config"
	"github.com/cloudwego/hertz/pkg/common/ut"
	"github.com/cloudwego/hertz/pkg/route"
	"github.com/google/uuid"
)

const aiWriteSecret = "ai-write-test-secret"

func newAiWriteEngine(client *ai.Client) *route.Engine {
	engine := route.NewEngine(config.NewOptions(nil))
	engine.Use(middleware.AuthRequired(aiWriteSecret))
	h := NewAiWriteHandler(client)
	engine.GET("/ai/status", h.Status)
	engine.POST("/ai/rewrite", h.Rewrite)
	return engine
}

func aiWriteToken(t *testing.T) string {
	t.Helper()
	token, err := middleware.SignToken(aiWriteSecret, uuid.New(), "tester@metamatrix.local", time.Hour)
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return token
}

func postAiWriteJSON(t *testing.T, engine *route.Engine, path, token, body string) *ut.ResponseRecorder {
	t.Helper()
	return ut.PerformRequest(engine, http.MethodPost, path, &ut.Body{Body: strings.NewReader(body), Len: len(body)},
		ut.Header{Key: "Authorization", Value: "Bearer " + token},
		ut.Header{Key: "Content-Type", Value: "application/json"})
}

func TestAiWriteStatusRequiresAuth(t *testing.T) {
	engine := newAiWriteEngine(nil)
	rec := ut.PerformRequest(engine, http.MethodGet, "/ai/status", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestAiWriteStatusReportsDisabledWithoutModel(t *testing.T) {
	engine := newAiWriteEngine(ai.New(ai.Config{}))
	rec := ut.PerformRequest(engine, http.MethodGet, "/ai/status", nil,
		ut.Header{Key: "Authorization", Value: "Bearer " + aiWriteToken(t)})
	if rec.Code != http.StatusOK {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
	var payload map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if payload["enabled"] != false {
		t.Fatalf("enabled = %v, want false", payload["enabled"])
	}
	if payload["mode"] != "local" {
		t.Fatalf("mode = %v, want local", payload["mode"])
	}
}

func TestAiWriteRewriteFallsBackWhenModelMissing(t *testing.T) {
	engine := newAiWriteEngine(ai.New(ai.Config{}))
	rec := postAiWriteJSON(t, engine, "/ai/rewrite", aiWriteToken(t), `{"text":"今天天气不错","mode":"polish"}`)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "本地规则") {
		t.Fatalf("body = %s, want fallback hint", rec.Body.String())
	}
}

func TestAiWriteRewriteRejectsUnknownMode(t *testing.T) {
	engine := newAiWriteEngine(ai.New(ai.Config{APIKey: "k", Model: "m"}))
	rec := postAiWriteJSON(t, engine, "/ai/rewrite", aiWriteToken(t), `{"text":"abc","mode":"nope"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestAiWriteRewriteRejectsEmptyText(t *testing.T) {
	engine := newAiWriteEngine(ai.New(ai.Config{APIKey: "k", Model: "m"}))
	rec := postAiWriteJSON(t, engine, "/ai/rewrite", aiWriteToken(t), `{"text":"   ","mode":"polish"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestAiWriteRewriteUsesModel(t *testing.T) {
	// 起一个假的 OpenAI 兼容端点，验证请求确实打到了模型并把结果回传。
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/chat/completions") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"改写后的正文"}}]}`))
	}))
	defer server.Close()

	engine := newAiWriteEngine(ai.New(ai.Config{
		BaseURL: server.URL + "/v1",
		APIKey:  "test-key",
		Model:   "test-model",
	}))
	rec := postAiWriteJSON(t, engine, "/ai/rewrite", aiWriteToken(t), `{"text":"今天天气不错","mode":"polish"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body.String())
	}
	var payload map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if payload["mode"] != "ai" {
		t.Fatalf("mode = %v, want ai", payload["mode"])
	}
	if payload["text"] != "改写后的正文" {
		t.Fatalf("text = %v", payload["text"])
	}
}
