package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

type trashMarkSQLite struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null"`
	NodeID      uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_trash_marks_node"`
	DeletedBy   uuid.UUID `gorm:"type:uuid;not null"`
	ParentTitle string    `gorm:"type:varchar(255);not null;default:''"`
	CreatedAt   time.Time `gorm:"not null"`
}

func (trashMarkSQLite) TableName() string { return "kb_trash_marks" }

func TestTrashRemembersWhoAndWhere(t *testing.T) {
	db, owner, project, svc := openKnowledgeV2SQLite(t)
	if err := db.AutoMigrate(&trashMarkSQLite{}); err != nil {
		t.Fatal(err)
	}
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{Title: "产品", NodeType: "folder"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		Title: "说明", NodeType: "folder", ParentID: &parent.ID,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateNodeMeta(owner, project.ID, child.ID, NodeMetaInput{Trashed: boolPtr(true)}); err != nil {
		t.Fatal(err)
	}
	rows, err := svc.ListTrash(owner, project.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	var hit *struct{ actor, parent string }
	for _, row := range rows {
		if row.ID == child.ID {
			hit = &struct{ actor, parent string }{row.TrashActor, row.TrashParent}
		}
	}
	if hit == nil || hit.actor != owner.String() || hit.parent != "产品" {
		t.Fatalf("trash mark = %+v rows=%d", hit, len(rows))
	}
}
