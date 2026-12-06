package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

type shareMoveSQLite struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey"`
	DocumentID *uuid.UUID `gorm:"type:uuid"`
	NodeID     *uuid.UUID `gorm:"type:uuid"`
	ProjectID  uuid.UUID  `gorm:"type:uuid;not null"`
	Token      string     `gorm:"type:varchar(64);not null"`
	Role       string     `gorm:"type:varchar(16);not null;default:'view'"`
	RevokedAt  *time.Time `gorm:"index"`
}

func (shareMoveSQLite) TableName() string { return "kb_shares" }

func TestSpaceMoveLockRejectsSavesWhileMoving(t *testing.T) {
	id := uuid.New()
	if spaceIsMoving(id) {
		t.Fatal("space should start idle")
	}
	unlock := lockSpaceMove(id)
	if !spaceIsMoving(id) {
		t.Fatal("space should be marked moving")
	}
	unlock()
	if spaceIsMoving(id) {
		t.Fatal("space should be idle after unlock")
	}
}

func TestMoveSpaceKeepsSourceFromBecomingEmpty(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}, &searchDocSQLite{}, &shareMoveSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	from, err := NewProjectsService(db).Create(owner, "来源", "")
	if err != nil {
		t.Fatal(err)
	}
	fromID := from.ID
	to, err := NewProjectsService(db).Create(owner, "目标", "")
	if err != nil {
		t.Fatal(err)
	}
	toID := to.ID
	svc := NewKnowledgeService(db)
	keep, err := svc.CreateSpace(owner, fromID, KnowledgeSpaceInput{Name: "留下"})
	if err != nil {
		t.Fatal(err)
	}
	move, err := svc.CreateSpace(owner, fromID, KnowledgeSpaceInput{Name: "搬走"})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "说明",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &fromID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	nodeID := uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: nodeID, ProjectID: fromID, SpaceID: &move.ID, NodeType: "doc",
		DocumentID: &docID, Title: "说明", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&shareMoveSQLite{
		ID: uuid.New(), DocumentID: &docID, ProjectID: fromID, Token: "doc-share", Role: "view",
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&shareMoveSQLite{
		ID: uuid.New(), NodeID: &nodeID, ProjectID: fromID, Token: "node-share", Role: "view",
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.MoveSpaceToProject(owner, fromID, move.ID, toID); err != nil {
		t.Fatalf("move: %v", err)
	}
	spaces, err := svc.ListSpaces(owner, toID)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, sp := range spaces {
		if sp.ID == move.ID {
			found = true
		}
	}
	if !found {
		t.Fatal("space missing in target project")
	}
	var doc searchDocSQLite
	if err := db.First(&doc, "id = ?", docID).Error; err != nil {
		t.Fatal(err)
	}
	if doc.ProjectID == nil || *doc.ProjectID != toID {
		t.Fatalf("doc project = %v", doc.ProjectID)
	}
	var shares []shareMoveSQLite
	if err := db.Find(&shares).Error; err != nil {
		t.Fatal(err)
	}
	if len(shares) != 2 {
		t.Fatalf("shares = %d", len(shares))
	}
	for _, share := range shares {
		if share.ProjectID != toID {
			t.Fatalf("share %s stayed in %s", share.Token, share.ProjectID)
		}
	}
	if err := svc.MoveSpaceToProject(owner, fromID, keep.ID, toID); err != ErrLastKnowledgeSpace {
		t.Fatalf("last space = %v", err)
	}
}

func TestPromoteScheduledAndSuggest(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeNodeSQLite{}, &searchDocSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	docID := uuid.New()
	past := time.Now().UTC().Add(-time.Hour)
	now := time.Now().UTC()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "周报",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc", DocumentID: &docID,
		Title: "周报", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID, Classification: "public",
		ReviewStage: "approve", PublishAt: &past, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	n, err := svc.PromoteScheduled(owner, project.ID, now)
	if err != nil || n != 1 {
		t.Fatalf("promote = %d err=%v", n, err)
	}
	got, err := svc.SuggestSearch(owner, project.ID, "周")
	if err != nil || got != "周报" {
		t.Fatalf("suggest = %q err=%v", got, err)
	}
}

func TestPurgeOrphanNodes(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	orphan := uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: orphan, NodeType: "folder", Title: "无主",
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	n, err := NewKnowledgeService(db).PurgeOrphanNodes()
	if err != nil || n != 1 {
		t.Fatalf("purge = %d err=%v", n, err)
	}
}
