package middleware

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// 协同通道的一次性票据。
//
// 浏览器发 WebSocket 握手时不能自定义请求头，只能把凭证放进 query。
// 直接放 JWT 会让凭证落进访问日志 / 代理日志 / Referer。
// 这里改成：先用 Bearer 换一个短时效、一次性的票据，再拿票据连 WS。

const (
	// DefaultCollabTicketTTL 票据有效期：够完成一次握手，不够被重放。
	DefaultCollabTicketTTL = 60 * time.Second
	// collabTicketTTLGrace 过期宽限：容忍两端时钟几秒偏差。
	collabTicketTTLGrace = 5 * time.Second
)

// CollabTicketIssuer 签发与校验协同票据。
type CollabTicketIssuer struct {
	secret []byte
	ttl    time.Duration

	mu   sync.Mutex
	used map[string]time.Time
}

// NewCollabTicketIssuer 创建签发器。
func NewCollabTicketIssuer(secret string) *CollabTicketIssuer {
	return &CollabTicketIssuer{
		secret: []byte(secret),
		ttl:    DefaultCollabTicketTTL,
		used:   make(map[string]time.Time),
	}
}

// Issue 签发一张绑定到用户与文档的一次性票据。
func (t *CollabTicketIssuer) Issue(uid, docID uuid.UUID) (string, int64) {
	if t == nil || len(t.secret) == 0 {
		return "", 0
	}
	exp := time.Now().Add(t.ttl)
	nonce, err := randomNonce()
	if err != nil {
		return "", 0
	}
	payload := fmt.Sprintf("%s|%s|%d|%s", uid.String(), docID.String(), exp.Unix(), nonce)
	encoded := base64.RawURLEncoding.EncodeToString([]byte(payload))
	sig := t.sign(encoded)
	return encoded + "." + sig, int64(t.ttl / time.Second)
}

// Verify 校验票据：签名有效、未过期、绑定同一文档、且未被使用过。
func (t *CollabTicketIssuer) Verify(ticket string, docID uuid.UUID) (uuid.UUID, bool) {
	if t == nil || len(t.secret) == 0 {
		return uuid.Nil, false
	}
	parts := strings.Split(strings.TrimSpace(ticket), ".")
	if len(parts) != 2 {
		return uuid.Nil, false
	}
	expected := t.sign(parts[0])
	if !hmac.Equal([]byte(expected), []byte(parts[1])) {
		return uuid.Nil, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return uuid.Nil, false
	}
	fields := strings.Split(string(raw), "|")
	if len(fields) != 4 {
		return uuid.Nil, false
	}
	uid, err := uuid.Parse(fields[0])
	if err != nil {
		return uuid.Nil, false
	}
	boundDoc, err := uuid.Parse(fields[1])
	if err != nil || boundDoc != docID {
		return uuid.Nil, false
	}
	expUnix, err := strconv.ParseInt(fields[2], 10, 64)
	if err != nil {
		return uuid.Nil, false
	}
	if time.Now().After(time.Unix(expUnix, 0).Add(collabTicketTTLGrace)) {
		return uuid.Nil, false
	}
	// 一次性：nonce 用过即作废。
	t.mu.Lock()
	defer t.mu.Unlock()
	now := time.Now()
	for key, at := range t.used {
		if now.Sub(at) > t.ttl+collabTicketTTLGrace {
			delete(t.used, key)
		}
	}
	if _, exists := t.used[fields[3]]; exists {
		return uuid.Nil, false
	}
	t.used[fields[3]] = now
	return uid, true
}

func (t *CollabTicketIssuer) sign(payload string) string {
	mac := hmac.New(sha256.New, t.secret)
	mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func randomNonce() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// CheckCollabOrigin 判断协同通道的握手来源是否合法。
//
// 规则：
//   - 没有 Origin（非浏览器客户端，如移动端 / 服务端）→ 放行；
//   - Origin 在白名单里 → 放行；
//   - Origin 的 host 与本次请求的 host 相同（同源部署）→ 放行；
//   - 其余一律拒绝。
func CheckCollabOrigin(origin, host string, allowed []string) bool {
	origin = strings.TrimSpace(origin)
	if origin == "" {
		return true
	}
	for _, item := range allowed {
		if strings.EqualFold(strings.TrimSpace(item), origin) {
			return true
		}
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Host, strings.TrimSpace(host))
}
