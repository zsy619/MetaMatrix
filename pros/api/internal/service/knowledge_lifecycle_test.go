package service

import (
	"errors"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 读节点必须用新结构体：复用同一结构体时 GORM 会带上旧的非零值。
func readNode(t *testing.T, svc *KnowledgeService, id uuid.UUID) model.KnowledgeNode {
	t.Helper()
	var row model.KnowledgeNode
	if err := svc.db.Where("id = ?", id).First(&row).Error; err != nil {
		t.Fatal(err)
	}
	return row
}

// 父节点在回收站 / 归档里时，不能再往它下面挂子节点：
// 否则子节点在树上永远看不见（树接口会过滤掉失效父节点）。
func TestCreateRejectsInvalidParent(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "资料"})
	if err != nil {
		t.Fatal(err)
	}
	trashed := true
	if _, err := svc.UpdateNodeMeta(owner, project.ID, parent.ID, NodeMetaInput{Trashed: &trashed}); err != nil {
		t.Fatalf("trash parent: %v", err)
	}
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		ParentID: &parent.ID,
		NodeType: "doc",
		Title:    "子节点",
	}); err == nil || !errors.Is(err, ErrValidation) {
		t.Fatalf("want validation for trashed parent, got %v", err)
	}
}

// 软删 / 恢复都要级联到子孙：父节点不可见时子孙不能留在树外当幽灵数据。
func TestTrashAndRestoreCascadeToDescendants(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "父"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		ParentID: &parent.ID,
		NodeType: "doc",
		Title:    "子",
	})
	if err != nil {
		t.Fatal(err)
	}
	trashed := true
	if _, err := svc.UpdateNodeMeta(owner, project.ID, parent.ID, NodeMetaInput{Trashed: &trashed}); err != nil {
		t.Fatal(err)
	}
	if readNode(t, svc, child.ID).TrashedAt == nil {
		t.Fatalf("child should be trashed with its parent")
	}
	restored := false
	if _, err := svc.UpdateNodeMeta(owner, project.ID, parent.ID, NodeMetaInput{Trashed: &restored}); err != nil {
		t.Fatal(err)
	}
	if readNode(t, svc, parent.ID).TrashedAt != nil {
		t.Fatalf("parent should be restored")
	}
	if readNode(t, svc, child.ID).TrashedAt != nil {
		t.Fatalf("child should be restored with its parent")
	}
}

// 父级仍在回收站时单独恢复子节点：子节点要提升到根，否则恢复后树上仍看不见。
func TestRestorePromotesToRootWhenParentStillHidden(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "父"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		ParentID: &parent.ID,
		NodeType: "doc",
		Title:    "子",
	})
	if err != nil {
		t.Fatal(err)
	}
	trashed := true
	if _, err := svc.UpdateNodeMeta(owner, project.ID, parent.ID, NodeMetaInput{Trashed: &trashed}); err != nil {
		t.Fatal(err)
	}
	restored := false
	node, err := svc.UpdateNodeMeta(owner, project.ID, child.ID, NodeMetaInput{Trashed: &restored})
	if err != nil {
		t.Fatalf("restore child: %v", err)
	}
	if node.ParentID != nil {
		t.Fatalf("parent = %v, want nil (提升到根)", node.ParentID)
	}
}

// 彻底删除回收站节点时，连带清理没有其它节点引用的正文。
func TestPurgeNodeRemovesOrphanDocument(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "正文", "<p>hello</p>")
	if err != nil {
		t.Fatal(err)
	}
	if node.DocumentID == nil {
		t.Fatal("node has no document")
	}
	docID := *node.DocumentID
	trashed := true
	if _, err := svc.UpdateNodeMeta(owner, project.ID, node.ID, NodeMetaInput{Trashed: &trashed}); err != nil {
		t.Fatal(err)
	}
	if err := svc.PurgeNode(owner, project.ID, node.ID); err != nil {
		t.Fatalf("purge: %v", err)
	}
	var docs int64
	if err := svc.db.Model(&model.CanvasDocument{}).Where("id = ?", docID).Count(&docs).Error; err != nil {
		t.Fatal(err)
	}
	if docs != 0 {
		t.Fatalf("documents left = %d, want 0 (彻底删除应连带清理正文)", docs)
	}
}

// 私有节点不能出现在别人的搜索结果里。
func TestSearchHidesPrivateNodes(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := svc.db.AutoMigrate(&knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	stranger := uuid.New()
	if err := svc.db.Create(&model.User{ID: stranger, Email: "stranger@example.com", DisplayName: "别人"}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetMemberRole(owner, project.ID, stranger, SpaceRoleViewer); err != nil {
		t.Fatalf("add member: %v", err)
	}
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "机密"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetNodeAccess(owner, project.ID, folder.ID, NodeAccessInput{Visibility: "private"}); err != nil {
		t.Fatal(err)
	}
	hits, err := svc.searchSpaceExtended(stranger, &project.ID, KnowledgeSearchFilter{Query: "机密", Limit: 10})
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	for _, hit := range hits {
		if hit.NodeID == folder.ID.String() {
			t.Fatalf("private node leaked into another user's search results")
		}
	}
	ownerHits, err := svc.searchSpaceExtended(owner, &project.ID, KnowledgeSearchFilter{Query: "机密", Limit: 10})
	if err != nil {
		t.Fatalf("owner search: %v", err)
	}
	found := false
	for _, hit := range ownerHits {
		if hit.NodeID == folder.ID.String() {
			found = true
		}
	}
	if !found {
		t.Fatalf("owner should see own private node")
	}
}
