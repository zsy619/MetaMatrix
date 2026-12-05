package middleware

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

func TestParseCORSOrigins(t *testing.T) {
	got := ParseCORSOrigins("")
	if len(got) != 2 || got[0] != "http://localhost:5173" {
		t.Fatalf("defaults = %#v", got)
	}
	got = ParseCORSOrigins(" https://app.example , *, https://admin.example ")
	if len(got) != 2 || got[0] != "https://app.example" || got[1] != "https://admin.example" {
		t.Fatalf("parsed = %#v", got)
	}
	got = ParseCORSOrigins("*")
	if len(got) != 2 {
		t.Fatalf("wildcard should fall back, got %#v", got)
	}
}

func TestExpiredTokenRejected(t *testing.T) {
	secret := "test-secret"
	tok, err := SignToken(secret, uuid.New(), "demo@metamatrix.local", -time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	_, err = ParseToken(secret, tok)
	if err == nil || !strings.Contains(err.Error(), "expired") && !strings.Contains(strings.ToLower(err.Error()), "token") {
		t.Fatalf("expired token err = %v", err)
	}
}

// TestNoStoreSetsCacheHeaders 分享 / 公开表单的响应不允许被缓存。
func TestNoStoreSetsCacheHeaders(t *testing.T) {
	c := app.NewContext(0)
	h := NoStore()
	h(context.Background(), c)
	if got := string(c.Response.Header.Peek("Cache-Control")); !strings.Contains(got, "no-store") {
		t.Fatalf("Cache-Control 应当包含 no-store，得到 %q", got)
	}
	if got := string(c.Response.Header.Peek("Pragma")); got != "no-cache" {
		t.Fatalf("Pragma 应当是 no-cache，得到 %q", got)
	}
}
