package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestTextDiffAndForgetSideData(t *testing.T) {
	if got := TextDiff("甲\n乙", "甲\n丙"); got != "- 乙\n+ 丙" {
		t.Fatalf("diff = %q", got)
	}
	if plainText("<p>甲</p>") != "甲" {
		t.Fatal(plainText("<p>甲</p>"))
	}
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&readingStateSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	docID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: uuid.New(), UserID: uuid.New(), DocID: docID, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: uuid.New(), DocID: docID, Classification: "public",
		ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.forgetDocSideData(docID); err != nil {
		t.Fatal(err)
	}
	var n int64
	if err := db.Model(&readingStateSQLite{}).Where("doc_id = ?", docID).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("reading left = %d err=%v", n, err)
	}
}

func TestPresenceSplitsViewersAndEditors(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgePresenceSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	viewer := uuid.New()
	editor := uuid.New()
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: viewer, Name: "看的人", LastSeen: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: editor, Name: "改的人", Editing: true, LastSeen: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: uuid.New(), Name: "走了", LastSeen: now.Add(-2 * time.Minute),
	}).Error; err != nil {
		t.Fatal(err)
	}
	rows, err := NewKnowledgeService(db).ListDocPresence(owner, project.ID, docID, now)
	if err != nil || len(rows) != 2 {
		t.Fatalf("presence = %+v err=%v", rows, err)
	}
	editing := 0
	for _, row := range rows {
		if row.Editing {
			editing++
		}
	}
	if editing != 1 {
		t.Fatalf("editing = %d", editing)
	}
}
