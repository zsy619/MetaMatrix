package service

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
)

// 分享失效的三种原因必须能被区分（清单 v3 #61）：
// 访客看到的是「为什么打不开」，而不是笼统的「链接无效」。

func shareFixtureDoc(t *testing.T, svc *KnowledgeService, owner, projectID uuid.UUID, title string) uuid.UUID {
	t.Helper()
	node, err := svc.CreateDocWithNode(owner, projectID, nil, title, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	return *node.DocumentID
}

func TestRevokedShareIsDistinguishable(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	docID := shareFixtureDoc(t, svc, owner, project.ID, "撤销分享文档")
	share, err := svc.CreateShareWith(owner, docID, CreateShareInput{Role: "view"})
	if err != nil {
		t.Fatal(err)
	}
	// 撤销前可以打开。
	if _, err := svc.ResolveShareWithPassword(share.Token, "", nil); err != nil {
		t.Fatalf("撤销前应当能打开：%v", err)
	}
	if err := svc.RevokeShare(owner, share.ID); err != nil {
		t.Fatal(err)
	}
	// 撤销后：明确的「已撤销」，不是「不存在」。
	if _, err := svc.ResolveShareWithPassword(share.Token, "", nil); err != ErrShareRevoked {
		t.Fatalf("撤销后应当返回 ErrShareRevoked，得到 %v", err)
	}
	// 列表里不再出现这条分享。
	rows, err := svc.ListShares(owner, docID)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if row.ID == share.ID {
			t.Fatal("已撤销的分享不应出现在列表里")
		}
	}
	// 重复撤销返回「找不到」，不报错也不复活。
	if err := svc.RevokeShare(owner, share.ID); err != ErrDocumentNotFound {
		t.Fatalf("重复撤销应当返回未找到，得到 %v", err)
	}
}

func TestExpiredAndConsumedShareAreDistinguishable(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	docID := shareFixtureDoc(t, svc, owner, project.ID, "过期分享文档")
	past := time.Now().UTC().Add(-time.Hour)
	expired, err := svc.CreateShareWith(owner, docID, CreateShareInput{
		Role:      "view",
		ExpiresAt: &past,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ResolveShareWithPassword(expired.Token, "", nil); err != ErrShareExpired {
		t.Fatalf("过期分享应当返回 ErrShareExpired，得到 %v", err)
	}

	oneTime, err := svc.CreateShareWith(owner, docID, CreateShareInput{
		Role:    "view",
		OneTime: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ResolveShareWithPassword(oneTime.Token, "", nil); err != nil {
		t.Fatalf("一次性分享首次应当能打开：%v", err)
	}
	if _, err := svc.ResolveShareWithPassword(oneTime.Token, "", nil); err != ErrShareConsumed {
		t.Fatalf("一次性分享用掉后应当返回 ErrShareConsumed，得到 %v", err)
	}
}

func TestUnknownShareTokenStaysNotFound(t *testing.T) {
	_, _, _, svc := openKnowledgeV3SQLite(t)
	if _, err := svc.ResolveShareWithPassword("not-a-real-token", "", nil); err != ErrDocumentNotFound {
		t.Fatalf("不存在的链接应当返回未找到，得到 %v", err)
	}
}
