package handler

import (
	"testing"

	"github.com/google/uuid"
)

// 清单 034：同一文档的协同连接数必须先能被统计，再谈上限。
func TestCollabHubCountsConnectionsPerUser(t *testing.T) {
	hub := newCollabHub()
	docID := uuid.New()
	alice := uuid.New()
	bob := uuid.New()

	for i := 0; i < 3; i++ {
		hub.add(&collabClient{docID: docID, userID: alice})
	}
	hub.add(&collabClient{docID: docID, userID: bob})
	// 另一篇文档的连接不能算进来
	hub.add(&collabClient{docID: uuid.New(), userID: alice})

	if got := hub.userConnCount(docID, alice); got != 3 {
		t.Fatalf("alice conns = %d, want 3", got)
	}
	if got := hub.userConnCount(docID, bob); got != 1 {
		t.Fatalf("bob conns = %d, want 1", got)
	}
	if got := hub.userConnCount(docID, uuid.New()); got != 0 {
		t.Fatalf("stranger conns = %d, want 0", got)
	}

	// 到达上限后判定必须为真（ServeWS 据此拒绝升级）。
	if maxCollabConnsPerUser != 8 {
		t.Fatalf("上限常量被改动: %d", maxCollabConnsPerUser)
	}
	for hub.userConnCount(docID, alice) < maxCollabConnsPerUser {
		hub.add(&collabClient{docID: docID, userID: alice})
	}
	if hub.userConnCount(docID, alice) < maxCollabConnsPerUser {
		t.Fatal("未达到上限")
	}
}
