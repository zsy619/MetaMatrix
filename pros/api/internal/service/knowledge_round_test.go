package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

func TestDigestLineCollapsesEvents(t *testing.T) {
	line := DigestLine([]model.KnowledgeEvent{
		{EventType: "edit"},
		{EventType: "edit"},
		{EventType: "comment"},
	})
	if line != "摘要：3 条更新（edit 2，comment 1）" {
		t.Fatalf("digest = %s", line)
	}
}

func TestSpaceCopyNotesListsWhatStaysBehind(t *testing.T) {
	notes := SpaceCopyNotes()
	if len(notes) < 2 {
		t.Fatal(notes)
	}
	joined := strings.Join(notes, " ")
	for _, part := range []string{"目录", "评论", "阅读进度", "物理"} {
		if !strings.Contains(joined, part) {
			t.Fatal(notes)
		}
	}
}

func TestSearchSkipsArchivedSpace(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&model.KnowledgeSpace{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	live := uuid.New()
	archived := uuid.New()
	past := now.Add(-time.Hour)
	if err := db.Create(&model.KnowledgeSpace{
		ID: live, ProjectID: project.ID, Name: "在用", Icon: "📚", CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.KnowledgeSpace{
		ID: archived, ProjectID: project.ID, Name: "归档库", Icon: "📚", ArchivedAt: &past, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	liveDoc := uuid.New()
	oldDoc := uuid.New()
	for _, item := range []searchDocSQLite{
		{ID: liveDoc, OwnerUserID: owner, CanvasType: "doc", Title: "可见预算", CurrentData: datatypes.JSON(`{}`), ContentText: "预算", ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now},
		{ID: oldDoc, OwnerUserID: owner, CanvasType: "doc", Title: "归档预算", CurrentData: datatypes.JSON(`{}`), ContentText: "预算", ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now},
	} {
		if err := db.Create(&item).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &live, NodeType: "doc", DocumentID: &liveDoc,
		Title: "可见预算", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &archived, NodeType: "doc", DocumentID: &oldDoc,
		Title: "归档预算", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "预算"})
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, hit := range hits {
		seen[hit.Title] = true
	}
	if !seen["可见预算"] || seen["归档预算"] {
		t.Fatalf("hits = %+v", hits)
	}
}

func TestCommentMakesOtherReadersUnread(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&docCommentSQLite{}, &readingStateSQLite{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "评论",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, SaveVersion: 4,
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	reader := uuid.New()
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: reader, DocID: docID, SeenVersion: 4, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AddComment(owner, docID, nil, "", "看一下"); err != nil {
		t.Fatal(err)
	}
	var state readingStateSQLite
	if err := db.Where("user_id = ? AND doc_id = ?", reader, docID).First(&state).Error; err != nil {
		t.Fatal(err)
	}
	if state.SeenVersion != 3 {
		t.Fatalf("seen = %d", state.SeenVersion)
	}
	rows, err := svc.ListCommented(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].Title != "评论" {
		t.Fatalf("commented = %+v", rows)
	}
}

func TestForgetOneSearchHistory(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&searchHistorySQLite{}); err != nil {
		t.Fatal(err)
	}
	if err := svc.RememberSearch(owner, project.ID, "预算"); err != nil {
		t.Fatal(err)
	}
	if err := svc.RememberSearch(owner, project.ID, "周报"); err != nil {
		t.Fatal(err)
	}
	if err := svc.ForgetSearch(owner, project.ID, "预算"); err != nil {
		t.Fatal(err)
	}
	left, err := svc.ListSearchHistory(owner, project.ID, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(left) != 1 || left[0] != "周报" {
		t.Fatalf("history = %+v", left)
	}
}

type memberRoundSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null"`
	UserID    uuid.UUID `gorm:"type:uuid;not null"`
	Role      string    `gorm:"type:varchar(16);not null"`
	CreatedBy uuid.UUID `gorm:"type:uuid;not null"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (memberRoundSQLite) TableName() string { return "kb_members" }

func TestApproveAccessGrantsEditor(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&accessRequestSQLite{}, &memberRoundSQLite{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "申请",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	requester := uuid.New()
	if err := db.Create(&backupUserSQLite{
		ID: requester, Email: "reader@example.com", DisplayName: "读者", PasswordHash: "x",
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&memberRoundSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: requester, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	if err := db.Create(&accessRequestSQLite{
		ID: requestID, ProjectID: project.ID, DocID: docID, RequesterID: requester,
		Status: "pending", CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.DecideAccess(owner, project.ID, requestID, true); err != nil {
		t.Fatal(err)
	}
	var role string
	if err := db.Table("kb_members").Where("project_id = ? AND user_id = ?", project.ID, requester).
		Limit(1).Pluck("role", &role).Error; err != nil {
		t.Fatal(err)
	}
	if role != SpaceRoleEditor {
		t.Fatalf("role = %s", role)
	}
}
