package service

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
)

// 分享页评论的作者归属：登录访客记本人，匿名访客记分享创建者。
func TestShareCommentAuthorAttribution(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&docCommentSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "分享评论归属", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, *node.DocumentID, UpdateDocumentInput{
		CurrentData: json.RawMessage(`{"type":"doc","html":"<p>正文</p>"}`),
	}); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "comment"})
	if err != nil {
		t.Fatal(err)
	}
	viewer := uuid.New()
	comment, err := svc.AddShareComment(share.Token, "", "登录访客的评论", &viewer)
	if err != nil {
		t.Fatal(err)
	}
	if comment.AuthorUserID != viewer {
		t.Fatalf("登录访客的评论应当记在访客名下，得到 %s", comment.AuthorUserID)
	}
	anonymous, err := svc.AddShareComment(share.Token, "", "匿名访客的评论", nil)
	if err != nil {
		t.Fatal(err)
	}
	if anonymous.AuthorUserID != owner {
		t.Fatalf("匿名访客的评论应当记在分享创建者名下，得到 %s", anonymous.AuthorUserID)
	}
}
