package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// dslFixture 是检索测试用的语料：
// A 在「产品手册」库里、标签「财务,重要」、正文讲预算；
// B 在默认库里、标签「法务」、正文讲合同；
// C 引用了 A。
type dslFixture struct {
	docA uuid.UUID
	docB uuid.UUID
	docC uuid.UUID
}

// buildDSLFixture 造好检索语料。
func buildDSLFixture(t *testing.T) (*gorm.DB, uuid.UUID, *model.Project, *KnowledgeService, dslFixture) {
	t.Helper()
	db, owner, project, svc := openSearchDSL(t)
	defaultSpace, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "默认知识库"})
	if err != nil {
		t.Fatal(err)
	}
	manualSpace, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品手册"})
	if err != nil {
		t.Fatal(err)
	}
	nodeA, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &manualSpace.ID, "季度预算", "")
	if err != nil {
		t.Fatal(err)
	}
	nodeB, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &defaultSpace.ID, "合同模板", "")
	if err != nil {
		t.Fatal(err)
	}
	nodeC, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &defaultSpace.ID, "会议纪要", "")
	if err != nil {
		t.Fatal(err)
	}
	if nodeA.DocumentID == nil || nodeB.DocumentID == nil || nodeC.DocumentID == nil {
		t.Fatal("nodes must carry documents")
	}
	setDocBody(t, db, *nodeA.DocumentID,
		"本季度预算超支 12 万元。需要在下周确认预算口径。会议纪要提到预算归属部门。")
	setDocBody(t, db, *nodeB.DocumentID, "合同模板由法务维护。签订前必须走审批流程。")
	setDocBody(t, db, *nodeC.DocumentID, "周会同步了交付进度。")
	setDocTags(t, db, *nodeA.DocumentID, owner, "财务,重要")
	setDocTags(t, db, *nodeB.DocumentID, owner, "法务")
	setDocTags(t, db, *nodeC.DocumentID, owner, "会议")
	// C 引用 A：用于相关文档的「被引用」判据。
	err = db.Exec(
		"INSERT INTO core_page_references (id, source_doc_id, target_doc_id, ref_type, created_at) VALUES (?, ?, ?, ?, ?)",
		uuid.New(), *nodeC.DocumentID, *nodeA.DocumentID, "mention", time.Now(),
	).Error
	if err != nil {
		t.Fatal(err)
	}
	fixture := dslFixture{docA: *nodeA.DocumentID, docB: *nodeB.DocumentID, docC: *nodeC.DocumentID}
	return db, owner, project, svc, fixture
}

// searchTitles 跑一次 DSL 检索，返回命中的文档标题集合。
func searchTitles(t *testing.T, svc *KnowledgeService, owner, projectID uuid.UUID, query string) []string {
	t.Helper()
	rows, err := svc.SearchSpaceDSL(owner, projectID, query, KnowledgeSearchFilter{Limit: 20})
	if err != nil {
		t.Fatalf("search %q: %v", query, err)
	}
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		out = append(out, row.Title)
	}
	return out
}

func TestSearchSpaceDSLKeywordAndTag(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "预算")
	if len(titles) != 1 || titles[0] != "季度预算" {
		t.Fatalf("titles = %v", titles)
	}

	titles = searchTitles(t, svc, owner, project.ID, "tag:财务")
	if len(titles) != 1 || titles[0] != "季度预算" {
		t.Fatalf("tag titles = %v", titles)
	}

	// 多值标签是「任一命中」。
	titles = searchTitles(t, svc, owner, project.ID, "tag:财务,法务")
	if len(titles) != 2 {
		t.Fatalf("multi tag titles = %v", titles)
	}
}

func TestSearchSpaceDSLBoolean(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "预算 OR 合同")
	if len(titles) != 2 {
		t.Fatalf("or titles = %v", titles)
	}

	titles = searchTitles(t, svc, owner, project.ID, "NOT tag:财务")
	for _, title := range titles {
		if title == "季度预算" {
			t.Fatalf("negation must drop 季度预算: %v", titles)
		}
	}
	if len(titles) == 0 {
		t.Fatal("negation must keep other docs")
	}

	// AND 语义：两个词都要命中。
	titles = searchTitles(t, svc, owner, project.ID, "预算 口径")
	if len(titles) != 1 || titles[0] != "季度预算" {
		t.Fatalf("and titles = %v", titles)
	}
}

func TestSearchSpaceDSLTypeAndSpace(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	titles := searchTitles(t, svc, owner, project.ID, "type:doc")
	if len(titles) != 3 {
		t.Fatalf("type titles = %v", titles)
	}

	titles = searchTitles(t, svc, owner, project.ID, "space:产品手册")
	if len(titles) != 1 || titles[0] != "季度预算" {
		t.Fatalf("space titles = %v", titles)
	}

	// 不存在的知识库名直接没有结果，不回退成全量。
	titles = searchTitles(t, svc, owner, project.ID, "space:不存在的库")
	if len(titles) != 0 {
		t.Fatalf("unknown space titles = %v", titles)
	}
}

func TestSearchSpaceDSLAuthorAndTimeRange(t *testing.T) {
	db, owner, project, svc, _ := buildDSLFixture(t)
	// 造一个作者，并把文档 A 的作者改成他。
	author := uuid.New()
	err := db.Exec(
		"INSERT INTO core_users (id, email, display_name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		author, "zhangsan@example.com", "张三", "x", time.Now(), time.Now(),
	).Error
	if err != nil {
		t.Fatal(err)
	}
	err = db.Exec("UPDATE kb_nodes SET created_by = ? WHERE title = ?", author, "季度预算").Error
	if err != nil {
		t.Fatal(err)
	}

	titles := searchTitles(t, svc, owner, project.ID, "author:张三")
	if len(titles) != 1 || titles[0] != "季度预算" {
		t.Fatalf("author titles = %v", titles)
	}

	// 时间范围：命中所有节点（都是刚建的）。
	titles = searchTitles(t, svc, owner, project.ID, "from:2000-01-01 to:2999-12-31")
	if len(titles) != 3 {
		t.Fatalf("range titles = %v", titles)
	}

	// 未来的时间范围应当没有结果。
	titles = searchTitles(t, svc, owner, project.ID, "from:2999-01-01")
	if len(titles) != 0 {
		t.Fatalf("future titles = %v", titles)
	}
}

func TestSearchSpaceDSLContext(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	rows, err := svc.SearchSpaceDSL(owner, project.ID, "口径", KnowledgeSearchFilter{Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 {
		t.Fatalf("rows = %d", len(rows))
	}
	row := rows[0]
	if !strings.Contains(row.Snippet, "口径") {
		t.Fatalf("snippet = %q", row.Snippet)
	}
	if !strings.Contains(row.ContextBefore, "预算超支") {
		t.Fatalf("contextBefore = %q", row.ContextBefore)
	}
	if !strings.Contains(row.ContextAfter, "会议纪要") {
		t.Fatalf("contextAfter = %q", row.ContextAfter)
	}
	if row.MatchEnd <= row.MatchStart {
		t.Fatalf("match range = %d..%d", row.MatchStart, row.MatchEnd)
	}
}
