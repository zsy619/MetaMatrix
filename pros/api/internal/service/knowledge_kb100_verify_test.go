package service

import (
	"encoding/json"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

func TestCopySpaceCopiesNodeData(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}, &knowledgeNodeDataSQLite{})
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "源库"})
	if err != nil {
		t.Fatal(err)
	}
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		SpaceID: &space.ID, NodeType: "sheet", Title: "表A",
	})
	if err != nil {
		t.Fatal(err)
	}
	payload := json.RawMessage(`{"columns":["名称"],"rows":[["复制我"]]}`)
	if _, err := svc.SaveNodeData(owner, project.ID, node.ID, "sheet", payload); err != nil {
		t.Fatal(err)
	}
	copied, err := svc.CopySpace(owner, project.ID, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	tree, err := svc.TreeInSpace(owner, project.ID, &copied.ID)
	if err != nil {
		t.Fatal(err)
	}
	var dst *model.KnowledgeNode
	for i := range tree {
		if tree[i].Title == "表A" {
			dst = &tree[i]
			break
		}
	}
	if dst == nil {
		t.Fatal("copied sheet missing")
	}
	row, err := svc.GetNodeData(owner, project.ID, dst.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !containsBytes(row.Data, []byte("复制我")) {
		t.Fatalf("node data not deep-copied: %s", string(row.Data))
	}
}

func containsBytes(raw datatypes.JSON, needle []byte) bool {
	return len(raw) > 0 && (string(raw) != "" && (func() bool {
		for i := 0; i+len(needle) <= len(raw); i++ {
			ok := true
			for j := range needle {
				if raw[i+j] != needle[j] {
					ok = false
					break
				}
			}
			if ok {
				return true
			}
		}
		return false
	})())
}

func TestMoveNodeToSpaceUpdatesDescendants(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{})
	from, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "从"})
	if err != nil {
		t.Fatal(err)
	}
	to, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "到"})
	if err != nil {
		t.Fatal(err)
	}
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{SpaceID: &from.ID, NodeType: "folder", Title: "夹"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.CreateDocWithNodeInSpace(owner, project.ID, &folder.ID, &from.ID, "子文", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.MoveNodeToSpace(owner, project.ID, folder.ID, to.ID, nil); err != nil {
		t.Fatal(err)
	}
	var moved model.KnowledgeNode
	if err := db.Where("id = ?", child.ID).First(&moved).Error; err != nil {
		t.Fatal(err)
	}
	if moved.SpaceID == nil || *moved.SpaceID != to.ID {
		t.Fatalf("child space not followed: %+v", moved.SpaceID)
	}
}

func TestRecordShareExportBlockedWhenNoCopy(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{})
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "禁导出", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{AllowCopy: false})
	if err != nil {
		t.Fatal(err)
	}
	ok, err := svc.RecordShareExportAttempt(share.Token, "pdf", nil)
	if err != nil {
		t.Fatal(err)
	}
	if ok {
		t.Fatal("AllowCopy=false must block export")
	}
	_ = db
	_ = uuid.Nil
}

func TestSiblingTitleConflictOnRename(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{})
	a, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "同名"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "另一个"})
	if err != nil {
		t.Fatal(err)
	}
	title := "同名"
	if _, err := svc.Update(owner, project.ID, b.ID, &title, nil, nil, nil); err != ErrNodeTitleConflict {
		t.Fatalf("want title conflict, got %v (a=%s)", err, a.ID)
	}
}

func TestAccessibleProjectIDsIsolation(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeMemberSQLite{})
	other := model.Project{
		ID: uuid.New(), OwnerUserID: owner, Name: "其他库",
		CreatedAt: project.CreatedAt, UpdatedAt: project.UpdatedAt,
	}
	if err := db.Create(&other).Error; err != nil {
		t.Fatal(err)
	}
	member := editorDoc(t, owner, project.ID, svc, SpaceRoleViewer)
	ids, err := svc.accessibleProjectIDs(member)
	if err != nil {
		t.Fatal(err)
	}
	okShared, okOther := false, false
	for _, id := range ids {
		if id == project.ID {
			okShared = true
		}
		if id == other.ID {
			okOther = true
		}
	}
	if !okShared {
		t.Fatalf("member should access joined project, got %v", ids)
	}
	if okOther {
		t.Fatalf("member must not access unjoined project %s", other.ID)
	}
	stranger := uuid.New()
	strangerIDs, err := svc.accessibleProjectIDs(stranger)
	if err != nil {
		t.Fatal(err)
	}
	if len(strangerIDs) != 0 {
		t.Fatalf("stranger must see nothing, got %v", strangerIDs)
	}
	ownerIDs, err := svc.accessibleProjectIDs(owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(ownerIDs) < 2 {
		t.Fatalf("owner should see both projects, got %v", ownerIDs)
	}
}

func TestUpdateNodeTitleIfMatchVersionConflict(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "原名"})
	if err != nil {
		t.Fatal(err)
	}
	stale := node.UpdatedAt.Add(-time.Minute)
	if _, err := svc.UpdateNodeTitleIfMatch(owner, project.ID, node.ID, "新名", &stale); err != ErrNodeVersionConflict {
		t.Fatalf("want ErrNodeVersionConflict, got %v", err)
	}
}

