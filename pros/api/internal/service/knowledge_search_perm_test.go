package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// 检索结果的权限二次过滤。
//
// 检索 SQL 只保证「节点在空间里」，但成员资格与密级随时可能变，
// 命中里带着标题与正文片段，所以返回前必须再判一次权限。

// openSearchPermSQLite 准备带空间成员、文档与密级策略的库。
func openSearchPermSQLite(t *testing.T) (*gorm.DB, uuid.UUID, *model.Project, *KnowledgeService) {
	t.Helper()
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(
		&knowledgeNodeSQLite{},
		&searchDocSQLite{},
		&knowledgeMemberSQLite{},
		&docPolicySQLite{},
	); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "权限检索", "")
	if err != nil {
		t.Fatal(err)
	}
	return db, owner, project, NewKnowledgeService(db)
}

func seedSearchPermDoc(t *testing.T, db *gorm.DB, ownerID uuid.UUID, projectID uuid.UUID, title string) uuid.UUID {
	t.Helper()
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: ownerID, CanvasType: "doc", Title: title,
		CurrentData: datatypes.JSON(`{}`),
		ContentText: title + " 的正文内容",
		ProjectID:   &projectID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: projectID, NodeType: "doc",
		DocumentID: &docID, Title: title, CreatedBy: ownerID,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	return docID
}

// 空间成员能看到普通文档的命中。
func TestSearchPermissionKeepsMemberHits(t *testing.T) {
	db, owner, project, svc := openSearchPermSQLite(t)
	docID := seedSearchPermDoc(t, db, owner, project.ID, "预算说明")
	member := uuid.New()
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: member, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	hits := []KnowledgeSearchHit{{DocumentID: docID.String(), Title: "预算说明"}}
	kept, dropped := svc.filterSearchHitsByPermission(member, hits)
	if dropped != 0 || len(kept) != 1 {
		t.Fatalf("member hit dropped: kept=%d dropped=%d", len(kept), dropped)
	}
}

// 不是空间成员的人（刚被移除 / 从没加入）不能拿到命中。
func TestSearchPermissionDropsNonMemberHits(t *testing.T) {
	db, owner, project, svc := openSearchPermSQLite(t)
	docID := seedSearchPermDoc(t, db, owner, project.ID, "机密预算")
	stranger := uuid.New()
	hits := []KnowledgeSearchHit{{DocumentID: docID.String(), Title: "机密预算"}}
	kept, dropped := svc.filterSearchHitsByPermission(stranger, hits)
	if dropped != 1 || len(kept) != 0 {
		t.Fatalf("non-member hit kept: kept=%d dropped=%d", len(kept), dropped)
	}
}

// 密级文档：普通成员看不到，空间 admin 与所有者能看到。
func TestSearchPermissionHidesClassifiedFromMembers(t *testing.T) {
	db, owner, project, svc := openSearchPermSQLite(t)
	docID := seedSearchPermDoc(t, db, owner, project.ID, "绝密方案")
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID,
		Classification: "secret", ReviewStage: "draft",
		UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	member := uuid.New()
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: member, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	admin := uuid.New()
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: admin, Role: SpaceRoleAdmin,
		CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	hits := []KnowledgeSearchHit{{DocumentID: docID.String(), Title: "绝密方案"}}
	if kept, dropped := svc.filterSearchHitsByPermission(member, hits); dropped != 1 || len(kept) != 0 {
		t.Fatalf("classified visible to viewer: kept=%d dropped=%d", len(kept), dropped)
	}
	if kept, dropped := svc.filterSearchHitsByPermission(admin, hits); dropped != 0 || len(kept) != 1 {
		t.Fatalf("classified hidden from admin: kept=%d dropped=%d", len(kept), dropped)
	}
	if kept, dropped := svc.filterSearchHitsByPermission(owner, hits); dropped != 0 || len(kept) != 1 {
		t.Fatalf("classified hidden from owner: kept=%d dropped=%d", len(kept), dropped)
	}
}

// 文档已删除（幽灵命中）时也要剔除。
func TestSearchPermissionDropsGhostHits(t *testing.T) {
	_, _, _, svc := openSearchPermSQLite(t)
	hits := []KnowledgeSearchHit{{DocumentID: uuid.NewString(), Title: "已删除"}}
	kept, dropped := svc.filterSearchHitsByPermission(uuid.New(), hits)
	if dropped != 1 || len(kept) != 0 {
		t.Fatalf("ghost hit kept: kept=%d dropped=%d", len(kept), dropped)
	}
}

// 文件夹这类没有文档的命中不受过滤影响。
func TestSearchPermissionKeepsNodeOnlyHits(t *testing.T) {
	_, _, _, svc := openSearchPermSQLite(t)
	hits := []KnowledgeSearchHit{{NodeID: uuid.NewString(), Title: "目录"}}
	kept, dropped := svc.filterSearchHitsByPermission(uuid.New(), hits)
	if dropped != 0 || len(kept) != 1 {
		t.Fatalf("node-only hit dropped: kept=%d dropped=%d", len(kept), dropped)
	}
}


// 问答语料须与检索一致：私有节点与 secret 密级对普通成员不可见（条 77）。
func TestAskSpaceHidesPrivateAndSecret(t *testing.T) {
	db, owner, project, svc := openSearchPermSQLite(t)
	privateDoc := seedSearchPermDoc(t, db, owner, project.ID, "私有预算关键词")
	secretDoc := seedSearchPermDoc(t, db, owner, project.ID, "密级预算关键词")
	openDoc := seedSearchPermDoc(t, db, owner, project.ID, "公开预算关键词")

	// 把私有文档节点标为 private
	if err := db.Model(&knowledgeNodeSQLite{}).
		Where("document_id = ?", privateDoc).
		Updates(map[string]any{"visibility": "private", "allowed_users": ""}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: secretDoc,
		Classification: "secret", ReviewStage: "draft", UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	member := uuid.New()
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: member, Role: SpaceRoleViewer,
		CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	admin := uuid.New()
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: admin, Role: SpaceRoleAdmin,
		CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	// 直接测文档级过滤
	var docs []model.CanvasDocument
	if err := db.Where("id IN ?", []uuid.UUID{privateDoc, secretDoc, openDoc}).Find(&docs).Error; err != nil {
		t.Fatal(err)
	}
	kept := svc.filterAskDocsByPermission(member, docs)
	ids := map[string]bool{}
	for _, d := range kept {
		ids[d.ID.String()] = true
	}
	if ids[privateDoc.String()] || ids[secretDoc.String()] {
		t.Fatalf("viewer kept private/secret: %v", ids)
	}
	if !ids[openDoc.String()] {
		t.Fatalf("viewer lost open doc: %v", ids)
	}
	adminKept := svc.filterAskDocsByPermission(admin, docs)
	adminIDs := map[string]bool{}
	for _, d := range adminKept {
		adminIDs[d.ID.String()] = true
	}
	if !adminIDs[secretDoc.String()] {
		t.Fatalf("admin should see secret: %v", adminIDs)
	}
	if adminIDs[privateDoc.String()] {
		t.Fatalf("admin must not see private node without allow list: %v", adminIDs)
	}

	// askSpace 端到端：成员只能答到公开文档
	pid := project.ID
	answers, err := svc.askSpace(member, &pid, "预算关键词", 10)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range answers {
		if a.DocumentID == privateDoc.String() || a.DocumentID == secretDoc.String() {
			t.Fatalf("askSpace leaked %s title=%s", a.DocumentID, a.Title)
		}
	}
	foundOpen := false
	for _, a := range answers {
		if a.DocumentID == openDoc.String() {
			foundOpen = true
		}
	}
	if !foundOpen {
		t.Fatalf("askSpace missed open doc, answers=%d", len(answers))
	}

	// 跨项目：member 只能看到自己有权项目；secret/private 仍拦
	answersGlobal, err := svc.askSpace(member, nil, "预算关键词", 10)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range answersGlobal {
		if a.DocumentID == privateDoc.String() || a.DocumentID == secretDoc.String() {
			t.Fatalf("AskGlobal leaked %s", a.DocumentID)
		}
	}
}
