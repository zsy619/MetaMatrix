package service

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// 分享口令：长度下限（防爆破）+ 解锁行为。

func TestCreateShareRejectsShortPassword(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "短口令文档", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	for _, pwd := range []string{"1", "12345"} {
		if _, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
			Role:     "view",
			Password: pwd,
		}); err != ErrValidation {
			t.Fatalf("口令 %q 应当被拒，得到 %v", pwd, err)
		}
	}
	// 超长口令同样被拒。
	if _, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:     "view",
		Password: strings.Repeat("a", maxSharePasswordRunes+1),
	}); err != ErrValidation {
		t.Fatalf("超长口令应当被拒，得到 %v", err)
	}
}

func TestSharePasswordUnlockFlow(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "口令文档", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>口令正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:     "view",
		Password: "s3cret",
	})
	if err != nil {
		t.Fatalf("6 位口令应当允许创建：%v", err)
	}
	if !share.HasPassword {
		t.Fatal("应当标记为有口令")
	}
	// 不带口令：只返回「需要口令」标记，不泄露正文。
	doc, err := svc.ResolveShareWithPassword(share.Token, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !doc.RequiresPassword {
		t.Fatal("应当标记为需要口令")
	}
	if doc.HTML != "" {
		t.Fatal("未解锁时不应返回正文")
	}
	// 口令错误。
	if _, err := svc.ResolveShareWithPassword(share.Token, "wrongpw", nil); err != ErrValidation {
		t.Fatalf("错误口令应当被拒，得到 %v", err)
	}
	// 口令正确：返回正文。
	doc, err = svc.ResolveShareWithPassword(share.Token, "s3cret", nil)
	if err != nil {
		t.Fatalf("正确口令应当能解锁：%v", err)
	}
	if doc.HTML == "" {
		t.Fatal("解锁后应当返回正文")
	}
	if doc.RequiresPassword {
		t.Fatal("解锁后不应再要求口令")
	}
}

// 改口令：token 不变、旧口令立刻失效、新口令可解锁、清空后不再要口令。
func TestUpdateSharePasswordRotates(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "改口令文档", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>轮换正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:     "view",
		Password: "oldpass",
	})
	if err != nil {
		t.Fatal(err)
	}
	updated, err := svc.UpdateSharePassword(owner, share.ID, "newpass1")
	if err != nil {
		t.Fatalf("改口令失败: %v", err)
	}
	if updated.Token != share.Token {
		t.Fatal("改口令不应更换 token：已发出去的链接必须继续可用")
	}
	if !updated.HasPassword {
		t.Fatal("改完仍应有口令")
	}
	// 旧口令立刻失效。
	if _, err := svc.ResolveShareWithPassword(share.Token, "oldpass", nil); err != ErrValidation {
		t.Fatalf("旧口令应当失效，得到 %v", err)
	}
	// 新口令可解锁。
	doc, err := svc.ResolveShareWithPassword(share.Token, "newpass1", nil)
	if err != nil {
		t.Fatalf("新口令应当能解锁：%v", err)
	}
	if doc.HTML == "" {
		t.Fatal("新口令解锁后应当返回正文")
	}
	// 长度下限同样约束改口令，不能成为绕过下限的后门。
	if _, err := svc.UpdateSharePassword(owner, share.ID, "123"); err != ErrValidation {
		t.Fatalf("过短口令应当被拒，得到 %v", err)
	}
	// 非创建者改不了。
	if _, err := svc.UpdateSharePassword(uuid.New(), share.ID, "hijack1"); err != ErrDocumentNotFound {
		t.Fatalf("非创建者应当按「不存在」处理，得到 %v", err)
	}
	// 清空口令：分享页不再要求口令。
	cleared, err := svc.UpdateSharePassword(owner, share.ID, "")
	if err != nil {
		t.Fatalf("清空口令失败: %v", err)
	}
	if cleared.HasPassword {
		t.Fatal("清空后不应再标记有口令")
	}
	doc, err = svc.ResolveShareWithPassword(share.Token, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if doc.RequiresPassword || doc.HTML == "" {
		t.Fatal("清空口令后应当直接返回正文")
	}
}

// 已撤销的分享是终态，不允许再改口令。
func TestUpdateSharePasswordRejectsRevoked(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "撤销后改口令", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view"})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.RevokeShare(owner, share.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateSharePassword(owner, share.ID, "newpass1"); err != ErrDocumentNotFound {
		t.Fatalf("已撤销的分享不应当能改口令，得到 %v", err)
	}
}

func TestSharePasswordStrength(t *testing.T) {
	cases := []struct {
		in   string
		want int
	}{
		{"", 0},
		{"123456", 0},
		{"abcdefghij", 1},
		{"Abcdefghij", 2},
		{"Abcdefghij1234", 3},
	}
	for _, tc := range cases {
		if got := SharePasswordStrength(tc.in); got != tc.want {
			t.Fatalf("SharePasswordStrength(%q) = %d, want %d", tc.in, got, tc.want)
		}
	}
}
