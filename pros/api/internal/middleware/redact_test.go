package middleware

import (
	"strings"
	"testing"
)

// TestRedactPathMasksShareToken 回归「分享 token 写进访问日志」。
//
// 分享 token（uuid + 8 位）在路径段里，日志原本原样记录，
// 拿到日志文件就等于拿到可直接打开的分享链接。
func TestRedactPathMasksShareToken(t *testing.T) {
	token := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaaxxxxxxxx"
	got := RedactPath("/knowledge/shares/" + token)
	if strings.Contains(got, token) {
		t.Fatalf("分享 token 不能原样进日志：%s", got)
	}
	if got != "/knowledge/shares/aaaaaa***" {
		t.Fatalf("脱敏结果不对：%s", got)
	}
	// 子路径（评论 / 导出 / 改内容）同样要脱敏。
	for _, tail := range []string{"/comments", "/export-attempt", "/content"} {
		sub := RedactPath("/knowledge/shares/" + token + tail)
		if strings.Contains(sub, token) {
			t.Fatalf("子路径 %s 泄漏 token：%s", tail, sub)
		}
		if !strings.HasSuffix(sub, tail) {
			t.Fatalf("子路径 %s 被破坏：%s", tail, sub)
		}
	}
}

// TestRedactPathMasksPublicFormToken 公开收集表单的 token 是 32 位 hex，
// 形态上和「32 位十六进制 ID」一样，必须按路由而不是按形态判断。
func TestRedactPathMasksPublicFormToken(t *testing.T) {
	token := "0123456789abcdef0123456789abcdef"
	got := RedactPath("/public/base-forms/" + token)
	if strings.Contains(got, token) {
		t.Fatalf("公开表单 token 不能原样进日志：%s", got)
	}
	if got != "/public/base-forms/012345***" {
		t.Fatalf("脱敏结果不对：%s", got)
	}
}

// TestRedactPathKeepsAuditIDs 记录 ID（分享记录 UUID、项目 ID、节点 ID）
// 必须留在日志里，否则排查「撤销了哪条分享」就无从下手。
func TestRedactPathKeepsAuditIDs(t *testing.T) {
	shareID := "8f14e45f-ceea-167a-5a36-dedd4bea2543"
	nodeID := "9a1b2c3d-4e5f-6789-abcd-ef0123456789"
	path := "/projects/dc81685b-08e1-43a6-babc-04194025c1fd/knowledge/nodes/" + nodeID + "/shares/" + shareID
	if got := RedactPath(path); got != path {
		t.Fatalf("记录 ID 不应被脱敏：\n got %s\nwant %s", got, path)
	}
	if got := RedactPath("/health"); got != "/health" {
		t.Fatalf("普通路径被改：%s", got)
	}
}

// TestRedactPathMasksUnknownLongSecrets 兜底：以后新增的公开 token 路由
// 只要 token 是 40 位以上的随机串，即使没登记前缀也会被打码。
func TestRedactPathMasksUnknownLongSecrets(t *testing.T) {
	secret := strings.Repeat("ab", 24) // 48 位 hex
	got := RedactPath("/public/whatever/" + secret)
	if strings.Contains(got, secret) {
		t.Fatalf("长随机串应被打码：%s", got)
	}
	// 32 位 hex（公开表单 token 形态）只在登记过的路由上脱敏，
	// 避免把正常的 32 位 ID 段也抹掉。
	id32 := "0123456789abcdef0123456789abcdef"
	if got := RedactPath("/things/" + id32); got != "/things/"+id32 {
		t.Fatalf("未登记路由上的 32 位 ID 不应被抹掉：%s", got)
	}
}

func TestRedactPathEmpty(t *testing.T) {
	if got := RedactPath(""); got != "" {
		t.Fatalf("空路径应原样返回：%q", got)
	}
	if got := RedactPath("/"); got != "/" {
		t.Fatalf("根路径应原样返回：%q", got)
	}
}
