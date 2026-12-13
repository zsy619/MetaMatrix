package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// 条 063：检索权限过滤后的回补。
//
// 背景：检索的权限判定分两层 ——
//  1. nodeVisible：节点级可见性（private 节点 + 名单），在取数时逐条判定；
//  2. filterSearchHitsByPermission：文档级二次过滤（密级 / 空间成员资格）。
//
// 第二层跑在 SQL 之后。修复前的顺序是「取 limit 条 → 过滤掉几条 → 结果不足
// limit 条且不回补」，用户看到的就是「明明有更多却搜不出来」。
//
// 本测试固定住修复后的行为：被权限过滤掉的命中不应导致结果条数变少。
func TestSearchRefillsAfterPermissionFilter(t *testing.T) {
	db, projectOwner, project, svc, _ := buildDSLFixture(t)

	// 检索者：空间里的 viewer 成员。
	// 不能用项目所有者 —— lookupSpaceRole 对项目 owner 直接返回 admin，
	// admin 对任何成员文档都可见，构造不出越权场景。
	searcher := uuid.New()
	addViewerMember(t, db, project.ID, projectOwner, searcher)
	// 文档作者：既不是检索者，也不属于这个空间 → 会被 not-member 拦掉。
	stranger := uuid.New()

	// 3 篇检索者可见的文档。
	for i := 0; i < 3; i++ {
		node, err := svc.CreateDocWithNodeInSpace(projectOwner, project.ID, nil, nil, "可见文档"+string(rune('A'+i)), "")
		if err != nil {
			t.Fatal(err)
		}
		if node.DocumentID == nil {
			t.Fatal("node must carry a document")
		}
		setDocBody(t, db, *node.DocumentID, "预算 专项 检索 用词")
	}

	// 2 篇「检索者看不见」的文档：owner 是空间外的 stranger。
	// nodeVisible 放行（节点 visibility 不是 private），越权发生在第二层。
	for i := 0; i < 2; i++ {
		doc := model.CanvasDocument{
			ID:          uuid.New(),
			OwnerUserID: stranger,
			ProjectID:   &project.ID,
			CanvasType:  "doc",
			Title:       "越权文档" + string(rune('A'+i)),
			ContentText: "预算 专项 检索 用词",
			CurrentData: datatypes.JSON([]byte(`{"type":"doc","content":[]}`)),
			CreatedAt:   time.Now(),
			UpdatedAt:   time.Now(),
		}
		if err := db.Create(&doc).Error; err != nil {
			t.Fatal(err)
		}
		node := model.KnowledgeNode{
			ID:         uuid.New(),
			ProjectID:  project.ID,
			NodeType:   "doc",
			DocumentID: &doc.ID,
			Title:      doc.Title,
			CreatedBy:  &stranger,
			SortOrder:  100,
			CreatedAt:  time.Now(),
			UpdatedAt:  time.Now(),
		}
		if err := db.Create(&node).Error; err != nil {
			t.Fatal(err)
		}
		// 密级 secret：空间里的 viewer 成员看不到，admin 才能看。
		// 这是第二层过滤（filterSearchHitsByPermission）唯一会拦的场景。
		policy := docPolicySQLite{
			ID:             uuid.New(),
			ProjectID:      project.ID,
			DocID:          doc.ID,
			Classification: "secret",
			UpdatedAt:      time.Now(),
		}
		if err := db.Create(&policy).Error; err != nil {
			t.Fatal(err)
		}
	}

	// limit=3：若不回补，越权的 2 条被剔掉后只剩 1 条。
	rows, err := svc.SearchSpaceDSL(searcher, project.ID, "预算", KnowledgeSearchFilter{Limit: 3})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 {
		t.Fatalf("rows = %d，期望 3（权限过滤后应回补到 limit）", len(rows))
	}
	for _, r := range rows {
		if strings.HasPrefix(r.Title, "越权文档") {
			t.Fatalf("越权文档出现在结果里: %q", r.Title)
		}
	}
}

// limit 大于可见文档数时，结果数应等于可见数。
func TestSearchAfterPermissionFilterKeepsVisibleCount(t *testing.T) {
	db, projectOwner, project, svc, _ := buildDSLFixture(t)

	searcher := uuid.New()
	addViewerMember(t, db, project.ID, projectOwner, searcher)
	stranger := uuid.New()

	node, err := svc.CreateDocWithNodeInSpace(projectOwner, project.ID, nil, nil, "唯一可见", "")
	if err != nil {
		t.Fatal(err)
	}
	setDocBody(t, db, *node.DocumentID, "专项 检索 关键词")

	doc := model.CanvasDocument{
		ID:          uuid.New(),
		OwnerUserID: stranger,
		ProjectID:   &project.ID,
		CanvasType:  "doc",
		Title:       "越权文档A",
		ContentText: "专项 检索 关键词",
		CurrentData: datatypes.JSON([]byte(`{"type":"doc","content":[]}`)),
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}
	if err := db.Create(&doc).Error; err != nil {
		t.Fatal(err)
	}
	n := model.KnowledgeNode{
		ID:         uuid.New(),
		ProjectID:  project.ID,
		NodeType:   "doc",
		DocumentID: &doc.ID,
		Title:      doc.Title,
		CreatedBy:  &stranger,
		SortOrder:  100,
		CreatedAt:  time.Now(),
		UpdatedAt:  time.Now(),
	}
	if err := db.Create(&n).Error; err != nil {
		t.Fatal(err)
	}
	policy := docPolicySQLite{
		ID:             uuid.New(),
		ProjectID:      project.ID,
		DocID:          doc.ID,
		Classification: "secret",
		UpdatedAt:      time.Now(),
	}
	if err := db.Create(&policy).Error; err != nil {
		t.Fatal(err)
	}

	rows, err := svc.SearchSpaceDSL(searcher, project.ID, "专项", KnowledgeSearchFilter{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 {
		t.Fatalf("rows = %d，期望 1（仅唯一可见文档）", len(rows))
	}
}

// 回补不能突破 limit 上限。
func TestSearchFetchLimitIsBounded(t *testing.T) {
	db, owner, project, svc, _ := buildDSLFixture(t)

	for i := 0; i < 6; i++ {
		node, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, nil, "批量"+string(rune('A'+i)), "")
		if err != nil {
			t.Fatal(err)
		}
		setDocBody(t, db, *node.DocumentID, "批量 检索 关键词")
	}

	rows, err := svc.SearchSpaceDSL(owner, project.ID, "批量", KnowledgeSearchFilter{Limit: 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 {
		t.Fatalf("rows = %d，期望恰好 2（limit 上限仍然生效）", len(rows))
	}
}


// addViewerMember 直接写一条空间成员行。
//
// 不用 svc.SetMemberRole：它要求目标用户已存在于 core_users，
// 而这个测试只需要「空间里有这么个人、角色是 viewer」。
func addViewerMember(t *testing.T, db *gorm.DB, projectID, createdBy, userID uuid.UUID) {
	t.Helper()
	now := time.Now().UTC()
	if err := db.AutoMigrate(&knowledgeMemberSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	member := knowledgeMemberSQLite{
		ID:        uuid.New(),
		ProjectID: projectID,
		UserID:    userID,
		Role:      SpaceRoleViewer,
		CreatedBy: createdBy,
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := db.Create(&member).Error; err != nil {
		t.Fatal(err)
	}
}
