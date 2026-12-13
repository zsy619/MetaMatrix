package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// datatypesJSON 造一个 JSON 列值。
func datatypesJSON(raw string) datatypes.JSON { return datatypes.JSON([]byte(raw)) }

// 条 005：标签聚合。
//
// 关键不变量：标签是**精确匹配**语义。
// 直接 `tags LIKE '%财务%'` 会把标签「重要」误判成命中「要」，
// 也会把「财务部」误判成命中「财务」。

// TestSplitTagList 确认标签串的切分：去空格、去空段、去重（忽略大小写）。
func TestSplitTagList(t *testing.T) {
	got := splitTagList(" 财务 , 重要 ,,财务 , ")
	if len(got) != 2 {
		t.Fatalf("切分结果 = %+v, 期望 2 项", got)
	}
	if got[0] != "财务" || got[1] != "重要" {
		t.Fatalf("切分结果错误: %+v", got)
	}
	if len(splitTagList("")) != 0 {
		t.Fatal("空串应切出空列表")
	}
	if len(splitTagList(",,,")) != 0 {
		t.Fatal("全逗号应切出空列表")
	}
}

// TestListProjectTagsCounts 确认标签清单与计数正确。
func TestListProjectTagsCounts(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	mk := func(title, tags string) uuid.UUID {
		node, err := svc.CreateDocWithNode(owner, project.ID, nil, title, "📄")
		if err != nil {
			t.Fatal(err)
		}
		setDocTags(t, db, *node.DocumentID, owner, tags)
		return *node.DocumentID
	}
	mk("文档A", "财务,重要")
	mk("文档B", "财务")
	mk("文档C", "研发")

	tags, err := svc.ListProjectTags(t.Context(), owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(tags) != 3 {
		t.Fatalf("标签数 = %d, 期望 3: %+v", len(tags), tags)
	}
	// 按文档数降序：财务(2) → 重要(1)/研发(1)，并列按名字升序。
	if tags[0].Tag != "财务" || tags[0].Count != 2 {
		t.Fatalf("第一项应是「财务」2 条: %+v", tags[0])
	}
	// 并列项按标签名的**字节序**升序（Go 的字符串比较，不是拼音序）：
	// "研发"(U+7814) < "重要"(U+91CD)。
	if tags[1].Tag != "研发" || tags[2].Tag != "重要" {
		t.Fatalf("并列项应按标签名升序: %+v", tags)
	}
}

// TestAggregateByTagExactMatch 确认标签按精确匹配（不被子串误伤）。
func TestAggregateByTagExactMatch(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	// 标签「要」和「重要」：搜「要」不该命中「重要」。
	mk := func(title, tags string) {
		node, err := svc.CreateDocWithNode(owner, project.ID, nil, title, "📄")
		if err != nil {
			t.Fatal(err)
		}
		setDocTags(t, db, *node.DocumentID, owner, tags)
	}
	mk("文档A", "要,财务")
	mk("文档B", "重要")

	result, err := svc.AggregateByTag(t.Context(), owner, project.ID, "要")
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 1 {
		t.Fatalf("「要」应只命中 1 篇，实际 %d", result.Total)
	}
	if len(result.Nodes) != 1 || result.Nodes[0].Title != "文档A" {
		t.Fatalf("命中节点错误: %+v", result.Nodes)
	}
}

// TestAggregateByTagNotPrefix 确认「财务」不该命中「财务部」。
func TestAggregateByTagNotPrefix(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "文档A", "📄")
	if err != nil {
		t.Fatal(err)
	}
	setDocTags(t, db, *node.DocumentID, owner, "财务部")

	result, err := svc.AggregateByTag(t.Context(), owner, project.ID, "财务")
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 0 {
		t.Fatalf("「财务」不该命中「财务部」，实际 %d", result.Total)
	}
}

// TestAggregateByTagAlias 确认词库里的别名也能命中。
func TestAggregateByTagAlias(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "文档A", "📄")
	if err != nil {
		t.Fatal(err)
	}
	setDocTags(t, db, *node.DocumentID, owner, "财务")
	// 词库里登记：财务 的别名是「财务部」「finance」。
	if _, err := svc.AddTagDict(owner, project.ID, "财务", "部门", "财务部,finance"); err != nil {
		t.Fatal(err)
	}

	for _, alias := range []string{"财务部", "finance"} {
		result, err := svc.AggregateByTag(t.Context(), owner, project.ID, alias)
		if err != nil {
			t.Fatal(err)
		}
		if result.Total != 1 {
			t.Fatalf("别名 %q 应命中 1 篇，实际 %d", alias, result.Total)
		}
	}
}

// TestAggregateByTagRespectsVisibility 确认私有节点不会被标签聚合泄漏。
func TestAggregateByTagRespectsVisibility(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	stranger := uuid.New()
	if err := db.AutoMigrate(&knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	// SetMemberRole 要求目标用户存在于 core_users。
	if err := db.Create(&model.User{
		ID:          stranger,
		Email:       "stranger@metamatrix.local",
		DisplayName: "陌生人",
	}).Error; err != nil {
		t.Fatal(err)
	}
	// stranger 得是项目成员才能建节点。
	if _, err := svc.SetMemberRole(owner, project.ID, stranger, SpaceRoleEditor); err != nil {
		t.Fatal(err)
	}
	// stranger 建一个私有节点并打标签。
	node, err := svc.CreateDocWithNode(stranger, project.ID, nil, "机密文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	setDocTags(t, db, *node.DocumentID, stranger, "机密")
	// 把它设成 private（stranger 不是 owner，看不到）。
	if err := db.Table("kb_nodes").Where("id = ?", node.ID).
		Update("visibility", "private").Error; err != nil {
		t.Fatal(err)
	}

	// owner 检索时应看不到（private + 名单里没有 owner）。
	result, err := svc.AggregateByTag(t.Context(), owner, project.ID, "机密")
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range result.Nodes {
		if n.Title == "机密文档" {
			t.Fatal("私有节点不应出现在标签聚合结果里")
		}
	}
}

// TestAggregateByTagEmpty 确认空标签返回空结果而不是报错。
func TestAggregateByTagEmpty(t *testing.T) {
	_, owner, project, svc := openKnowledgeV6SQLite(t)
	result, err := svc.AggregateByTag(t.Context(), owner, project.ID, "   ")
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 0 || len(result.Nodes) != 0 {
		t.Fatalf("空标签应返回空结果: %+v", result)
	}
}

// TestAggregateByTagLooseDocs 确认没挂进目录树的文档也会被列出。
func TestAggregateByTagLooseDocs(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	// 直接造一个没有节点行的文档。
	docID := uuid.New()
	if err := db.Create(&model.CanvasDocument{
		ID:          docID,
		OwnerUserID: owner,
		ProjectID:   &project.ID,
		CanvasType:  "doc",
		Title:       "散落文档",
		ContentText: "正文",
		CurrentData: datatypesJSON(`{"type":"doc","content":[]}`),
		CreatedAt:   time.Now().UTC(),
		UpdatedAt:   time.Now().UTC(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	setDocTags(t, db, docID, owner, "散落")

	result, err := svc.AggregateByTag(t.Context(), owner, project.ID, "散落")
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 1 {
		t.Fatalf("应命中 1 篇，实际 %d", result.Total)
	}
	if len(result.Nodes) != 0 {
		t.Fatalf("散落文档不应出现在节点列表里: %+v", result.Nodes)
	}
	if len(result.DocIDs) != 1 || result.DocIDs[0] != docID {
		t.Fatalf("散落文档应在 docIds 里: %+v", result.DocIDs)
	}
}
