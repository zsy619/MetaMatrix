package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

func seedKBMember(t *testing.T, db interface {
	AutoMigrate(dst ...interface{}) error
	Create(value interface{}) (tx interface{ Error() error })
}, projectID, userID, ownerID uuid.UUID, role string) {
	t.Helper()
}

func ensureKBMember(t *testing.T, db interface{}, projectID, userID, ownerID uuid.UUID, role string) {
	t.Helper()
}

func TestNotifyDocWatchersWritesNotification(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&DocWatch{}, &model.UserNotification{}, &knowledgeSpaceSQLite{}, &searchDocSQLite{}, &knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "被订阅", "")
	if err != nil || node.DocumentID == nil {
		t.Fatalf("create: %v", err)
	}
	watcher := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&model.KnowledgeMember{
		ID: uuid.New(), ProjectID: project.ID, UserID: watcher, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		// sqlite stub may differ; fall back to table insert via AutoMigrate model
		if err2 := db.AutoMigrate(&model.KnowledgeMember{}); err2 != nil {
			t.Fatal(err2)
		}
		if err := db.Create(&model.KnowledgeMember{
			ID: uuid.New(), ProjectID: project.ID, UserID: watcher, Role: SpaceRoleViewer,
			CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
		}).Error; err != nil {
			t.Fatalf("member: %v", err)
		}
	}
	if err := svc.WatchDocument(watcher, project.ID, *node.DocumentID); err != nil {
		t.Fatalf("watch: %v", err)
	}
	NotifyDocWatchers(db, owner, *node.DocumentID)
	var n int64
	if err := db.Model(&model.UserNotification{}).Where("user_id = ? AND kind = ?", watcher, "doc_change").Count(&n).Error; err != nil {
		t.Fatal(err)
	}
	if n < 1 {
		t.Fatalf("expected doc_change notification, got %d", n)
	}
}

func TestSharePasswordFailLimitLocks(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&SharePasswordAttempt{}, &knowledgeSpaceSQLite{}, &searchDocSQLite{})
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "口令", "")
	if err != nil || node.DocumentID == nil {
		t.Fatalf("create: %v", err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Password: "secret12", AllowCopy: true, PasswordFailLimit: 3,
	})
	if err != nil {
		t.Fatalf("share: %v", err)
	}
	// 确认失败上限已落库（实现问题的回归点）。
	var stored model.KnowledgeShare
	if err := db.Where("id = ?", share.ID).First(&stored).Error; err != nil {
		t.Fatal(err)
	}
	if stored.PasswordFailLimit != 3 {
		t.Fatalf("PasswordFailLimit not persisted: %d", stored.PasswordFailLimit)
	}
	key := "10.0.0.1"
	var last error
	for i := 0; i < 3; i++ {
		_, last = svc.ResolveShareWithPasswordClient(share.Token, "wrong-pass", nil, key)
	}
	if last != ErrSharePasswordLocked {
		t.Fatalf("3rd fail want locked, got %v", last)
	}
	if _, err := svc.ResolveShareWithPasswordClient(share.Token, "wrong-pass", nil, key); err != ErrSharePasswordLocked {
		t.Fatalf("4th fail want locked, got %v", err)
	}
}

func TestShareMaxViews(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{})
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "次数", "")
	if err != nil || node.DocumentID == nil {
		t.Fatalf("create: %v", err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		AllowCopy: true, MaxViews: 1,
	})
	if err != nil {
		t.Fatalf("share: %v", err)
	}
	if _, err := svc.ResolveShareWithPasswordClient(share.Token, "", nil, "a"); err != nil {
		t.Fatalf("first open: %v", err)
	}
	if _, err := svc.ResolveShareWithPasswordClient(share.Token, "", nil, "a"); err != ErrShareMaxViews {
		t.Fatalf("want max views, got %v", err)
	}
}

func TestSpaceQuotaBlocksNewDoc(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{})
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "配额库", Icon: "📚"})
	if err != nil {
		t.Fatal(err)
	}
	one := 1
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{MaxDocs: &one}); err != nil {
		t.Fatalf("quota set: %v", err)
	}
	if _, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "第一篇", ""); err != nil {
		t.Fatalf("first: %v", err)
	}
	if _, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "第二篇", ""); err != ErrSpaceQuota {
		t.Fatalf("want quota, got %v", err)
	}
}

func TestExportSubtreeSkipsInvisible(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}, &knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	other := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&model.KnowledgeMember{
		ID: uuid.New(), ProjectID: project.ID, UserID: other, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		if err := db.AutoMigrate(&model.KnowledgeMember{}); err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&model.KnowledgeMember{
			ID: uuid.New(), ProjectID: project.ID, UserID: other, Role: SpaceRoleViewer,
			CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
		}).Error; err != nil {
			t.Fatalf("member: %v", err)
		}
	}
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "根"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateDocWithNode(owner, project.ID, &folder.ID, "公开", ""); err != nil {
		t.Fatal(err)
	}
	priv, err := svc.CreateDocWithNode(owner, project.ID, &folder.ID, "私密文档XYZ", "")
	if err != nil {
		t.Fatal(err)
	}
	_ = db.Model(&model.KnowledgeNode{}).Where("id = ?", priv.ID).Updates(map[string]any{
		"visibility": "private", "allowed_users": owner.String(),
	}).Error
	md, err := svc.ExportSubtreeMarkdown(other, project.ID, folder.ID)
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	if strings.Contains(md, "私密文档XYZ") {
		t.Fatalf("private title leaked:\n%s", md)
	}
	if !strings.Contains(md, "公开") {
		t.Fatalf("public missing:\n%s", md)
	}
}
