package middleware

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

// TestCollabTicketRoundTrip 票据应能换回用户，且绑定同一文档。
func TestCollabTicketRoundTrip(t *testing.T) {
	issuer := NewCollabTicketIssuer("secret")
	uid := uuid.New()
	docID := uuid.New()
	ticket, ttl := issuer.Issue(uid, docID)
	if ticket == "" || ttl <= 0 {
		t.Fatalf("ticket not issued: %q %d", ticket, ttl)
	}
	got, ok := issuer.Verify(ticket, docID)
	if !ok || got != uid {
		t.Fatalf("verify failed: %v %v", got, ok)
	}
}

// TestCollabTicketIsSingleUse 票据用过即废。
func TestCollabTicketIsSingleUse(t *testing.T) {
	issuer := NewCollabTicketIssuer("secret")
	uid := uuid.New()
	docID := uuid.New()
	ticket, _ := issuer.Issue(uid, docID)
	if _, ok := issuer.Verify(ticket, docID); !ok {
		t.Fatalf("first verify should pass")
	}
	if _, ok := issuer.Verify(ticket, docID); ok {
		t.Fatalf("ticket reused")
	}
}

// TestCollabTicketBoundToDocument 票据不能用于别的文档。
func TestCollabTicketBoundToDocument(t *testing.T) {
	issuer := NewCollabTicketIssuer("secret")
	ticket, _ := issuer.Issue(uuid.New(), uuid.New())
	if _, ok := issuer.Verify(ticket, uuid.New()); ok {
		t.Fatalf("ticket accepted for another document")
	}
}

// TestCollabTicketRejectsTampered 篡改的票据必须无效。
func TestCollabTicketRejectsTampered(t *testing.T) {
	issuer := NewCollabTicketIssuer("secret")
	docID := uuid.New()
	ticket, _ := issuer.Issue(uuid.New(), docID)
	tampered := "x" + ticket[1:]
	if _, ok := issuer.Verify(tampered, docID); ok {
		t.Fatalf("tampered ticket accepted")
	}
	other := NewCollabTicketIssuer("other-secret")
	if _, ok := other.Verify(ticket, docID); ok {
		t.Fatalf("ticket accepted by other issuer")
	}
}

// TestCollabTicketExpires 过期票据无效。
func TestCollabTicketExpires(t *testing.T) {
	issuer := NewCollabTicketIssuer("secret")
	issuer.ttl = -time.Minute
	docID := uuid.New()
	ticket, _ := issuer.Issue(uuid.New(), docID)
	if _, ok := issuer.Verify(ticket, docID); ok {
		t.Fatalf("expired ticket accepted")
	}
}

// TestCheckCollabOrigin 握手来源校验规则。
func TestCheckCollabOrigin(t *testing.T) {
	allowed := []string{"http://localhost:5173"}
	cases := []struct {
		name   string
		origin string
		host   string
		want   bool
	}{
		{"empty origin allowed", "", "api.local", true},
		{"whitelist", "http://localhost:5173", "api.local", true},
		{"same host", "http://api.local", "api.local", true},
		{"foreign origin", "https://evil.com", "api.local", false},
	}
	for _, tc := range cases {
		if got := CheckCollabOrigin(tc.origin, tc.host, allowed); got != tc.want {
			t.Fatalf("%s: got %v want %v", tc.name, got, tc.want)
		}
	}
}
