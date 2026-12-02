package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 块删除体检（清单 #91）：
//   - 被存活块引用时不可直接删除；
//   - 有未解决评论时不可直接删除；
//   - 引用来源块已软删时不再算牵连。
func TestCheckBlockDeletable(t *testing.T) {
	db := openDocumentsSQLite(t)
	_, ownerID, doc := newDocumentFixture(t, db)
	svc := NewDocBlockService(db)

	targetID := uuid.MustParse("44444444-4444-4444-8444-444444444444")
	sourceID := uuid.MustParse("55555555-5555-4555-8555-555555555555")
	now := time.Now()

	rows := []model.DocBlock{
		{ID: targetID, DocumentID: doc.ID, BlockType: "paragraph", ContentText: "被引用的块",
			CreatedAt: now, UpdatedAt: now},
		{ID: sourceID, DocumentID: doc.ID, BlockType: "paragraph", ContentText: "引用方",
			CreatedAt: now, UpdatedAt: now},
	}
	for i := range rows {
		if err := db.Create(&rows[i]).Error; err != nil {
			t.Fatal(err)
		}
	}

	// 初始：没有引用、没有评论 → 可直接删。
	guard, err := svc.CheckBlockDeletable(ownerID, doc.ID, targetID)
	if err != nil {
		t.Fatal(err)
	}
	if !guard.CanDelete || guard.InboundRefs != 0 || guard.OpenComments != 0 {
		t.Fatalf("guard = %+v, want deletable", guard)
	}

	// 加一条来源块存活的引用 → 不可直接删。
	ref := model.DocBlockRef{
		ID:            uuid.MustParse("66666666-6666-4666-8666-666666666666"),
		DocumentID:    doc.ID,
		SourceBlockID: sourceID,
		TargetBlockID: &targetID,
		RefType:       "link",
		CreatedAt:     now,
	}
	if err := db.Create(&ref).Error; err != nil {
		t.Fatal(err)
	}
	guard, err = svc.CheckBlockDeletable(ownerID, doc.ID, targetID)
	if err != nil {
		t.Fatal(err)
	}
	if guard.CanDelete || guard.InboundRefs != 1 {
		t.Fatalf("guard = %+v, want blocked by 1 ref", guard)
	}
	if len(guard.ReferencingBlocks) != 1 || guard.ReferencingBlocks[0] != sourceID.String() {
		t.Fatalf("referencingBlocks = %v", guard.ReferencingBlocks)
	}
	if guard.Reason == "" {
		t.Fatal("reason should not be empty when blocked")
	}

	// 来源块软删 → 不再算牵连。
	if err := db.Model(&model.DocBlock{}).Where("id = ?", sourceID).
		Update("deleted_at", now).Error; err != nil {
		t.Fatal(err)
	}
	guard, err = svc.CheckBlockDeletable(ownerID, doc.ID, targetID)
	if err != nil {
		t.Fatal(err)
	}
	if !guard.CanDelete || guard.InboundRefs != 0 {
		t.Fatalf("guard = %+v, want deletable after source removed", guard)
	}
}

// 未解决评论同样会拦住删除；解决后放行。
func TestCheckBlockDeletableOpenComments(t *testing.T) {
	db := openDocumentsSQLite(t)
	_, ownerID, doc := newDocumentFixture(t, db)
	svc := NewDocBlockService(db)

	targetID := uuid.MustParse("77777777-7777-4777-8777-777777777777")
	now := time.Now()
	block := model.DocBlock{
		ID: targetID, DocumentID: doc.ID, BlockType: "paragraph", ContentText: "有讨论的块",
		CreatedAt: now, UpdatedAt: now,
	}
	if err := db.Create(&block).Error; err != nil {
		t.Fatal(err)
	}
	comment := model.DocComment{
		ID:           uuid.MustParse("88888888-8888-4888-8888-888888888888"),
		DocID:        doc.ID,
		AuthorUserID: ownerID,
		BlockID:      &targetID,
		Content:      "这里要改",
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if err := db.Create(&comment).Error; err != nil {
		t.Fatal(err)
	}

	guard, err := svc.CheckBlockDeletable(ownerID, doc.ID, targetID)
	if err != nil {
		t.Fatal(err)
	}
	if guard.CanDelete || guard.OpenComments != 1 {
		t.Fatalf("guard = %+v, want blocked by open comment", guard)
	}

	if err := db.Model(&model.DocComment{}).Where("id = ?", comment.ID).
		Update("resolved", true).Error; err != nil {
		t.Fatal(err)
	}
	guard, err = svc.CheckBlockDeletable(ownerID, doc.ID, targetID)
	if err != nil {
		t.Fatal(err)
	}
	if !guard.CanDelete || guard.OpenComments != 0 {
		t.Fatalf("guard = %+v, want deletable after resolve", guard)
	}
}

// 块不存在时返回文档未找到（不泄露块是否存在）。
func TestCheckBlockDeletableMissing(t *testing.T) {
	db := openDocumentsSQLite(t)
	_, ownerID, doc := newDocumentFixture(t, db)
	svc := NewDocBlockService(db)
	_, err := svc.CheckBlockDeletable(ownerID, doc.ID, uuid.MustParse("99999999-9999-4999-8999-999999999999"))
	if err != ErrDocumentNotFound {
		t.Fatalf("err = %v, want ErrDocumentNotFound", err)
	}
}
