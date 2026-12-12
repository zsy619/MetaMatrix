package service

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestNormalizeEmbedOrigins(t *testing.T) {
	got := NormalizeEmbedOrigins("https://a.com/path, http://b.com, ftp://x, https://a.com/other")
	if got != "https://a.com,http://b.com" {
		t.Fatalf("got %q", got)
	}
	if EmbedFrameAncestors("") != "'none'" {
		t.Fatalf("empty should none")
	}
	if EmbedCodeIfAllowed("/s/t", "") != "" {
		t.Fatalf("no origins => no embed code")
	}
	code := EmbedCodeIfAllowed("tok", "https://a.com")
	if code == "" || !strings.Contains(code, "/api/knowledge/shares/tok/frame") {
		t.Fatalf("origins => frame embed, got %q", code)
	}
	if !strings.Contains(code, `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"`) {
		t.Fatalf("embed iframe must include sandbox, got %q", code)
	}
}

func TestPublicWebOriginAndShareEmbedInnerURL(t *testing.T) {
	t.Setenv("WEB_ORIGIN", "")
	t.Setenv("PUBLIC_WEB_ORIGIN", "")
	t.Setenv("CORS_ORIGINS", "https://metamatrix.api.yy24365.online,https://metamatrix.yy24365.online")
	got := PublicWebOrigin()
	if got != "https://metamatrix.yy24365.online" {
		t.Fatalf("want non-api CORS origin, got %q", got)
	}
	u := ShareEmbedInnerURL("tok1")
	if u != "https://metamatrix.yy24365.online/share/tok1?embedded=1" {
		t.Fatalf("inner url must not carry proof query, got %q", u)
	}
	if strings.Contains(u, "ef=") || strings.Contains(u, "eexp=") {
		t.Fatalf("proof must not appear in inner URL: %q", u)
	}
	if ShareEmbedPostMessageTarget() != "https://metamatrix.yy24365.online" {
		t.Fatalf("postMessage target = %q", ShareEmbedPostMessageTarget())
	}
	t.Setenv("WEB_ORIGIN", "https://app.example")
	if PublicWebOrigin() != "https://app.example" {
		t.Fatalf("WEB_ORIGIN should win")
	}
}

func TestShareEmbedProofRoundTrip(t *testing.T) {
	t.Setenv("JWT_SECRET", "unit-test-secret")
	now := time.Unix(1_700_000_000, 0)
	proof, exp := MakeShareEmbedProof("tok-abc", now)
	if proof == "" || exp <= now.Unix() {
		t.Fatalf("proof=%q exp=%d", proof, exp)
	}
	if !VerifyShareEmbedProof("tok-abc", proof, strconv.FormatInt(exp, 10), now) {
		t.Fatal("valid proof rejected")
	}
	if VerifyShareEmbedProof("tok-abc", proof, strconv.FormatInt(exp, 10), now.Add(20*time.Minute)) {
		t.Fatal("expired proof should fail")
	}
	if VerifyShareEmbedProof("tok-abc", "deadbeef", strconv.FormatInt(exp, 10), now) {
		t.Fatal("tampered proof should fail")
	}
	if VerifyShareEmbedProof("other", proof, strconv.FormatInt(exp, 10), now) {
		t.Fatal("wrong token should fail")
	}
}

func TestShareEmbedEphemeralSecretNotPublicDefault(t *testing.T) {
	t.Setenv("JWT_SECRET", "")
	if !ShareEmbedUsesEphemeralSecret() {
		t.Fatal("empty JWT_SECRET should use ephemeral")
	}
	now := time.Unix(1_700_000_100, 0)
	proof, exp := MakeShareEmbedProof("tok-ephem", now)
	mac := hmac.New(sha256.New, []byte("mm-share-embed|metamatrix-dev-jwt-secret"))
	_, _ = mac.Write([]byte("tok-ephem\n" + strconv.FormatInt(exp, 10)))
	if proof == hex.EncodeToString(mac.Sum(nil)) {
		t.Fatal("ephemeral proof must not match publicly known default JWT secret")
	}
	if !VerifyShareEmbedProof("tok-ephem", proof, strconv.FormatInt(exp, 10), now) {
		t.Fatal("ephemeral proof should verify in-process")
	}
}

func TestShareEmbedPostMessageTargetNeverWildcard(t *testing.T) {
	t.Setenv("WEB_ORIGIN", "")
	t.Setenv("PUBLIC_WEB_ORIGIN", "")
	t.Setenv("CORS_ORIGINS", "")
	// CORS 为空时 ParseCORSOrigins 回落开发默认 http://localhost:5173，仍是具体源而非 "*"。
	if got := ShareEmbedPostMessageTarget(); got == "*" || got == "" {
		t.Fatalf("postMessage target must be a concrete origin, got %q", got)
	}
	if u := ShareEmbedInnerURL("tok2"); u != "http://localhost:5173/share/tok2?embedded=1" {
		t.Fatalf("inner url should be same-origin relative, got %q", u)
	}
}
