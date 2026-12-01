package service

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

type searchHistorySQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null"`
	UserID    uuid.UUID `gorm:"type:uuid;not null"`
	Query     string    `gorm:"type:varchar(255);not null"`
	CreatedAt time.Time `gorm:"not null"`
}

func (searchHistorySQLite) TableName() string { return "kb_search_histories" }

func TestSearchHistoryUnreadEvidenceAndTransfer(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(
		&searchDocSQLite{},
		&docCommentSQLite{},
		&readingStateSQLite{},
		&searchHistorySQLite{},
		&knowledgeEventSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	if err := svc.RememberSearch(owner, project.ID, "周报"); err != nil {
		t.Fatal(err)
	}
	if err := svc.RememberSearch(owner, project.ID, "周报"); err != nil {
		t.Fatal(err)
	}
	history, err := svc.ListSearchHistory(owner, project.ID, 10)
	if err != nil || len(history) != 1 || history[0] != "周报" {
		t.Fatalf("history = %+v err=%v", history, err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "周报",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, SaveVersion: 3,
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: owner, DocID: docID,
		SeenVersion: 1, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	unread, err := svc.ListUnread(owner, project.ID)
	if err != nil || len(unread) != 1 || unread[0].Current != 3 || unread[0].Seen != 1 {
		t.Fatalf("unread = %+v err=%v", unread, err)
	}
	if err := db.Create(&docCommentSQLite{
		ID: uuid.New(), DocID: docID, AuthorUserID: owner, Content: "请补充",
		Anchor: -1, AnchorFrom: -1, AnchorTo: -1, BlockOffset: -1,
		Reactions: datatypes.JSON(`{}`), CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	text, err := svc.EvidenceText(owner, project.ID, docID)
	if err != nil || !strings.Contains(text, "周报") || !strings.Contains(text, "请补充") {
		t.Fatalf("evidence = %s err=%v", text, err)
	}
	next := uuid.New()
	if err := svc.TransferDocument(owner, docID, next); err != nil {
		t.Fatal(err)
	}
	if err := svc.TransferDocument(owner, docID, uuid.New()); err != ErrSpaceForbidden {
		t.Fatalf("second transfer = %v", err)
	}
	if err := svc.RecordEditSummary(owner, project.ID, docID, "补了结论"); err != nil {
		t.Fatal(err)
	}
}
