package handler

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestTruncateRunesKeepsOneLineAndLimit(t *testing.T) {
	got := truncateRunes("第一行\n第二行"+strings.Repeat("字", 10), 8)
	if strings.Contains(got, "\n") {
		t.Fatalf("newline leaked: %q", got)
	}
	if !strings.HasSuffix(got, "…") {
		t.Fatalf("expected ellipsis: %q", got)
	}
	if short := truncateRunes("abc", 8); short != "abc" {
		t.Fatalf("short text changed: %q", short)
	}
}

func TestClientErrorRateLimitIsPerUserAndSlides(t *testing.T) {
	h := NewClientErrorHandler()
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	h.now = func() time.Time { return now }
	a, b := uuid.New(), uuid.New()

	if got := h.allow(a, 20); got != 20 {
		t.Fatalf("first batch accepted %d", got)
	}
	if got := h.allow(a, 20); got != 10 {
		t.Fatalf("second batch should be capped to 10, got %d", got)
	}
	if got := h.allow(a, 5); got != 0 {
		t.Fatalf("over limit should drop all, got %d", got)
	}
	if got := h.allow(b, 5); got != 5 {
		t.Fatalf("other user must be unaffected, got %d", got)
	}
	now = now.Add(61 * time.Second)
	if got := h.allow(a, 5); got != 5 {
		t.Fatalf("window should slide, got %d", got)
	}
}
