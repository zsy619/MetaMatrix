package service

import (
	"errors"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 清单 014：引用原文被删后批注不级联删除，标记为 detached 并保留可重新钉住。

func TestCommentDetachesWhenQuoteRemovedByEdit(t *testing.T) {
	db := openDocumentsSQLite(t)
	if err := db.AutoMigrate(&docCommentSQLite{}); err != nil {
		t.Fatal(err)
	}
	svc, ownerID, doc := newDocumentFixture(t, db)
	id := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p data-block-id="` + id + `">hello 世界</p>`),
	}); err != nil {
		t.Fatal(err)
	}
	blockID := uuid.MustParse(id)
	now := time.Now()
	comment := model.DocComment{
		ID: uuid.New(), DocID: doc.ID, AuthorUserID: ownerID,
		Quote: "世界", Content: "改这里", Anchor: -1, AnchorFrom: 6, AnchorTo: 8,
		BlockID: &blockID, BlockOffset: 6, AnchorState: "live",
		ContextBefore: "hello ", ContextAfter: "",
		CreatedAt: now, UpdatedAt: now,
	}
	if err := db.Create(&comment).Error; err != nil {
		t.Fatal(err)
	}

	// 引用文字被删掉：批注保留，标记为失效（edit）。
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p data-block-id="` + id + `">hello 地球</p>`),
	}); err != nil {
		t.Fatal(err)
	}
	var got model.DocComment
	if err := db.Where("id = ?", comment.ID).First(&got).Error; err != nil {
		t.Fatalf("批注不应被删除: %v", err)
	}
	if got.AnchorState != "detached" || got.RemovedBy != "edit" {
		t.Fatalf("anchor state = %q/%q, want detached/edit", got.AnchorState, got.RemovedBy)
	}

	// 引用文字重新出现：恢复 live。
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p data-block-id="` + id + `">hello 世界</p>`),
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Where("id = ?", comment.ID).First(&got).Error; err != nil {
		t.Fatal(err)
	}
	if got.AnchorState != "live" || got.RemovedBy != "" {
		t.Fatalf("anchor state after restore = %q/%q, want live/empty", got.AnchorState, got.RemovedBy)
	}
	if got.BlockOffset != 6 {
		t.Fatalf("block offset = %d, want 6", got.BlockOffset)
	}
}

func TestCommentDetachesWhenBlockRemoved(t *testing.T) {
	db := openDocumentsSQLite(t)
	if err := db.AutoMigrate(&docCommentSQLite{}); err != nil {
		t.Fatal(err)
	}
	svc, ownerID, doc := newDocumentFixture(t, db)
	idA := "11111111-1111-4111-8111-111111111111"
	idB := "22222222-2222-4222-8222-222222222222"
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p data-block-id="` + idA + `">第一段</p><p data-block-id="` + idB + `">第二段</p>`),
	}); err != nil {
		t.Fatal(err)
	}
	blockB := uuid.MustParse(idB)
	now := time.Now()
	comment := model.DocComment{
		ID: uuid.New(), DocID: doc.ID, AuthorUserID: ownerID,
		Quote: "第二段", Content: "整段删掉了吗", Anchor: -1, AnchorFrom: -1, AnchorTo: -1,
		BlockID: &blockB, BlockOffset: 0, AnchorState: "live",
		CreatedAt: now, UpdatedAt: now,
	}
	if err := db.Create(&comment).Error; err != nil {
		t.Fatal(err)
	}

	// 整块删除：批注不级联删除，标记 detached/command。
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p data-block-id="` + idA + `">第一段</p>`),
	}); err != nil {
		t.Fatal(err)
	}
	var got model.DocComment
	if err := db.Where("id = ?", comment.ID).First(&got).Error; err != nil {
		t.Fatalf("批注不应被删除: %v", err)
	}
	if got.AnchorState != "detached" || got.RemovedBy != "command" {
		t.Fatalf("anchor state = %q/%q, want detached/command", got.AnchorState, got.RemovedBy)
	}
}

func TestAddCommentStoresContextAndReanchor(t *testing.T) {
	db, owner, project, svc := openKnowledgeV5SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "批注上下文", "📄")
	if err != nil {
		t.Fatal(err)
	}
	if node.DocumentID == nil {
		t.Fatal("node without document")
	}
	docID := *node.DocumentID
	blockID := "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	html := `<p data-block-id="` + blockID + `">前面的话 hello 世界 后面的话</p>`
	if err := db.Model(&model.CanvasDocument{}).Where("id = ?", docID).
		Update("current_data", docHTMLPayload(html)).Error; err != nil {
		t.Fatal(err)
	}

	comment, err := svc.AddCommentDetailed(owner, docID, nil, "世界", "这条批注带上下文", 12, 14, nil, nil, -1)
	if err != nil {
		t.Fatal(err)
	}
	if comment.AnchorState != "live" {
		t.Fatalf("anchor state = %q, want live", comment.AnchorState)
	}
	if comment.BlockID == nil || comment.BlockID.String() != blockID {
		t.Fatalf("block id = %v, want %s", comment.BlockID, blockID)
	}
	if comment.ContextBefore == "" || comment.ContextAfter == "" {
		t.Fatalf("context = %q | %q, want both sides", comment.ContextBefore, comment.ContextAfter)
	}

	// 手动置为失效后，重新钉住应恢复 live 且偏移正确。
	if err := db.Model(&model.DocComment{}).Where("id = ?", comment.ID).
		Updates(map[string]interface{}{"anchor_state": "detached", "removed_by": "edit"}).Error; err != nil {
		t.Fatal(err)
	}
	again, err := svc.ReanchorComment(owner, docID, comment.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.AnchorState != "live" || again.RemovedBy != "" {
		t.Fatalf("reanchor state = %q/%q, want live/empty", again.AnchorState, again.RemovedBy)
	}

	// 原文彻底消失：重新钉住应报校验错误，批注保持失效。
	if err := db.Model(&model.CanvasDocument{}).Where("id = ?", docID).
		Update("current_data", docHTMLPayload(`<p data-block-id="`+blockID+`">只剩下完全无关的文字</p>`)).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ReanchorComment(owner, docID, comment.ID); !errors.Is(err, ErrValidation) {
		t.Fatalf("reanchor err = %v, want ErrValidation", err)
	}
}
