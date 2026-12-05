package db

import (
	"strings"
	"testing"
)

// TestRedactSQLMasksShareToken 回归「GORM 把分享 token 写进日志」。
//
// 访问日志已按路径脱敏，但 GORM 在 Warn 级别下会打印
// `SELECT * FROM "kb_shares" WHERE token = '<明文>'`（record not found 就是 error 级）。
func TestRedactSQLMasksShareToken(t *testing.T) {
	token := "798ee1d9-e7d4-48fb-875f-d0c0038015c03259e376"
	sql := `SELECT * FROM "kb_shares" WHERE token = '` + token + `' ORDER BY "kb_shares"."id" LIMIT 1`
	got := RedactSQL(sql)
	if strings.Contains(got, token) {
		t.Fatalf("分享 token 不能进日志：%s", got)
	}
	if !strings.Contains(got, `token = '***'`) {
		t.Fatalf("脱敏结果不对：%s", got)
	}
}

func TestRedactSQLMasksOtherCredentials(t *testing.T) {
	cases := []string{
		`SELECT * FROM "kb_base_views" WHERE "form_token" = '0123456789abcdef0123456789abcdef'`,
		`SELECT * FROM "core_password_reset_tokens" WHERE session_hash = '978146158d4436a7cfdb7581ad9a38b8a0f9be613868f622d3e125d53b7ddac0'`,
		`SELECT * FROM "core_users" WHERE password_hash = 'abcdef0123456789abcdef'`,
		`SELECT * FROM "kb_shares" WHERE token IN ('798ee1d9-e7d4-48fb-875f-d0c0038015c03259e376')`,
	}
	for _, sql := range cases {
		got := RedactSQL(sql)
		if strings.Contains(got, "0123456789abcdef0123456789abcdef") ||
			strings.Contains(got, "978146158d4436a7cfdb7581ad9a38b8a0f9be613868f622d3e125d53b7ddac0") ||
			strings.Contains(got, "abcdef0123456789abcdef") ||
			strings.Contains(got, "798ee1d9-e7d4-48fb-875f-d0c0038015c03259e376") {
			t.Fatalf("凭证泄漏：%s", got)
		}
	}
}

// TestRedactSQLKeepsDebuggableIDs 普通 UUID / 短值要留在日志里，否则排查无从下手。
func TestRedactSQLKeepsDebuggableIDs(t *testing.T) {
	id := "8f14e45f-ceea-167a-5a36-dedd4bea2543"
	sql := `SELECT * FROM "kb_nodes" WHERE "id" = '` + id + `' AND "title" = '季度复盘'`
	if got := RedactSQL(sql); got != sql {
		t.Fatalf("普通 ID 被误伤：\n got %s\nwant %s", got, sql)
	}
	if got := RedactSQL(""); got != "" {
		t.Fatalf("空 SQL 应原样返回：%q", got)
	}
}

// TestRedactSQLLongSecretFallback 没落在凭证列上的长随机串也要打码。
func TestRedactSQLLongSecretFallback(t *testing.T) {
	secret := strings.Repeat("ab", 24) // 48 位 hex
	sql := `SELECT * FROM "t" WHERE "blob" = '` + secret + `'`
	if got := RedactSQL(sql); strings.Contains(got, secret) {
		t.Fatalf("长随机串应被打码：%s", got)
	}
}
