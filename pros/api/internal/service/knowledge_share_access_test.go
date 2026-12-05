package service

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
)

// 分享访问控制：白名单必须先于一次性分享的「消费」。

func TestShareAllowListBlocksBeforeOneTimeConsume(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "白名单文档", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>白名单正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:    "view",
		OneTime: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	allowed := uuid.New()
	if _, err := svc.SetShareAllowList(owner, share.ID, allowed.String()); err != nil {
		t.Fatal(err)
	}

	// 未在白名单里的访问者：被拒，而且**不能**把一次性分享用掉。
	if _, err := svc.ResolveShareWithPassword(share.Token, "", nil); err != ErrShareForbidden {
		t.Fatalf("白名单外访问应当被拒，得到 %v", err)
	}
	other := uuid.New()
	if _, err := svc.ResolveShareWithPassword(share.Token, "", &other); err != ErrShareForbidden {
		t.Fatalf("白名单外登录用户应当被拒，得到 %v", err)
	}

	// 白名单内的用户仍能正常打开，并且一次性分享正主是被他消费掉的。
	doc, err := svc.ResolveShareWithPassword(share.Token, "", &allowed)
	if err != nil {
		t.Fatalf("白名单内用户应当能打开：%v", err)
	}
	if doc.HTML == "" {
		t.Fatal("应当返回正文")
	}
	// 一次性分享已被消费，再来一次应当拿不到。
	if _, err := svc.ResolveShareWithPassword(share.Token, "", &allowed); err == nil {
		t.Fatal("一次性分享应当只能打开一次")
	}
}

func TestResolveSharePublicStillWorks(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "公开分享文档", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>公开正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view"})
	if err != nil {
		t.Fatal(err)
	}
	doc, err := svc.ResolveShare(share.Token)
	if err != nil {
		t.Fatalf("公开分享应当能打开：%v", err)
	}
	if doc.HTML == "" {
		t.Fatal("应当返回正文")
	}
}
