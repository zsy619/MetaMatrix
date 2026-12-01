package service

import (
	"errors"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// editorDoc 建一个"空间编辑者"账号并加入空间。
func editorDoc(t *testing.T, owner, projectID uuid.UUID, svc *KnowledgeService, role string) uuid.UUID {
	t.Helper()
	if err := svc.db.AutoMigrate(&knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	uid := uuid.New()
	if err := svc.db.Create(&model.User{ID: uid, Email: uid.String() + "@example.com", DisplayName: "成员"}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetMemberRole(owner, projectID, uid, role); err != nil {
		t.Fatalf("add member: %v", err)
	}
	return uid
}

// TestResolveSpaceAccessLevels 空间角色到档位的映射。
func TestResolveSpaceAccessLevels(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	viewer := editorDoc(t, owner, project.ID, svc, SpaceRoleViewer)
	editor := editorDoc(t, owner, project.ID, svc, SpaceRoleEditor)

	if d, err := svc.ResolveSpaceAccess(owner, project.ID, AccessAdmin); err != nil || d.Level != AccessAdmin {
		t.Fatalf("owner should be admin: %+v %v", d, err)
	}
	if d, err := svc.ResolveSpaceAccess(viewer, project.ID, AccessRead); err != nil || d.Level != AccessRead {
		t.Fatalf("viewer should read: %+v %v", d, err)
	}
	if _, err := svc.ResolveSpaceAccess(viewer, project.ID, AccessWrite); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("viewer must not write, got %v", err)
	}
	if d, err := svc.ResolveSpaceAccess(editor, project.ID, AccessWrite); err != nil || d.Level != AccessWrite {
		t.Fatalf("editor should write: %+v %v", d, err)
	}
	stranger := uuid.New()
	if _, err := svc.ResolveSpaceAccess(stranger, project.ID, AccessRead); !errors.Is(err, ErrProjectMissing) {
		t.Fatalf("stranger must be rejected, got %v", err)
	}
}

// TestResolveNodeAccessHonoursPrivate 私有节点对空间成员等同不存在。
func TestResolveNodeAccessHonoursPrivate(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	editor := editorDoc(t, owner, project.ID, svc, SpaceRoleEditor)
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "机密"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetNodeAccess(owner, project.ID, node.ID, NodeAccessInput{Visibility: "private"}); err != nil {
		t.Fatal(err)
	}
	fresh := readNode(t, svc, node.ID)
	if _, err := svc.ResolveNodeAccess(editor, &fresh, AccessRead); !errors.Is(err, ErrNodeNotFound) {
		t.Fatalf("private node must not be readable by editor, got %v", err)
	}
	if _, err := svc.getWritableNode(editor, project.ID, node.ID); err == nil {
		t.Fatalf("private node must not be writable by editor")
	}
}

// TestResolveNodeAccessHonoursLock 锁定节点：只有创建者与管理员可写。
func TestResolveNodeAccessHonoursLock(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	editor := editorDoc(t, owner, project.ID, svc, SpaceRoleEditor)
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "被锁定"})
	if err != nil {
		t.Fatal(err)
	}
	locked := true
	if _, err := svc.UpdateNodeMeta(owner, project.ID, node.ID, NodeMetaInput{Locked: &locked}); err != nil {
		t.Fatal(err)
	}
	fresh := readNode(t, svc, node.ID)
	if _, err := svc.ResolveNodeAccess(editor, &fresh, AccessWrite); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("locked node must not be writable by editor, got %v", err)
	}
	if _, err := svc.ResolveNodeAccess(owner, &fresh, AccessWrite); err != nil {
		t.Fatalf("owner must be able to write locked node: %v", err)
	}
}

// TestResolveDocAccess 文档权限：所有者最高，空间成员按角色。
func TestResolveDocAccess(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	viewer := editorDoc(t, owner, project.ID, svc, SpaceRoleViewer)
	docID := uuid.New()
	if err := db.Create(&model.CanvasDocument{
		ID:          docID,
		OwnerUserID: owner,
		CanvasType:  "doc",
		Title:       "文档",
		CurrentData: []byte(`{"html":""}`),
		ProjectID:   &project.ID,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, d, err := svc.ResolveDocAccess(owner, docID, AccessAdmin); err != nil || d.Role != "owner" {
		t.Fatalf("owner decision: %+v %v", d, err)
	}
	if _, d, err := svc.ResolveDocAccess(viewer, docID, AccessRead); err != nil || d.Level != AccessRead {
		t.Fatalf("viewer decision: %+v %v", d, err)
	}
	if _, _, err := svc.ResolveDocAccess(viewer, docID, AccessWrite); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("viewer must not write doc, got %v", err)
	}
	stranger := uuid.New()
	if _, _, err := svc.ResolveDocAccess(stranger, docID, AccessRead); !errors.Is(err, ErrDocumentNotFound) {
		t.Fatalf("stranger must see document not found, got %v", err)
	}
}
