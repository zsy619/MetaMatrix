package service

import (
	"encoding/json"
	"strings"
	"testing"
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
