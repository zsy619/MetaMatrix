package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// openSearchDSL SQLite 影子表：检索要同时看节点、文档、标签、引用与知识库。
func openSearchDSL(t *testing.T) (*gorm.DB, uuid.UUID, *model.Project, *KnowledgeService) {
	t.Helper()
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(
		&knowledgeNodeSQLite{},
		&docPropertySQLite{},
		&knowledgeSpaceSQLite{},
		&docCommentSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "检索 DSL", "")
	if err != nil {
		t.Fatal(err)
	}
	return db, owner, project, NewKnowledgeService(db)
}

// setDocBody 写正文（检索命中与上下文都靠它）。
func setDocBody(t *testing.T, db *gorm.DB, docID uuid.UUID, body string) {
	t.Helper()
	if err := db.Model(&model.CanvasDocument{}).
		Where("id = ?", docID).
		Update("content_text", body).Error; err != nil {
		t.Fatal(err)
	}
}

// setDocTags 写页面属性里的标签。
func setDocTags(t *testing.T, db *gorm.DB, docID, ownerID uuid.UUID, tags string) {
	t.Helper()
	err := db.Exec(
		"INSERT INTO kb_doc_properties (doc_id, owner_user_id, status, tags, created_at, updated_at) VALUES (?, ?, 'published', ?, ?, ?)",
		docID, ownerID, tags, time.Now(), time.Now(),
	).Error
	if err != nil {
		t.Fatal(err)
	}
}

func TestParseSearchDSLKeywords(t *testing.T) {
	node, err := ParseSearchDSL("预算")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpLeaf || node.Field != SearchFieldKeyword || node.Value != "预算" {
		t.Fatalf("node = %+v", node)
	}

	// 两个条件之间默认 AND。
	node, err = ParseSearchDSL("tag:财务 预算")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpAnd || len(node.Children) != 2 {
		t.Fatalf("node = %+v", node)
	}
	if node.Children[0].Field != SearchFieldTag || node.Children[0].Value != "财务" {
		t.Fatalf("first = %+v", node.Children[0])
	}
	if node.Children[1].Field != SearchFieldKeyword {
		t.Fatalf("second = %+v", node.Children[1])
	}
}

func TestParseSearchDSLBoolean(t *testing.T) {
	node, err := ParseSearchDSL("预算 OR 合同")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpOr || len(node.Children) != 2 {
		t.Fatalf("node = %+v", node)
	}

	node, err = ParseSearchDSL("NOT 草稿")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpNot || node.Children[0].Value != "草稿" {
		t.Fatalf("node = %+v", node)
	}

	// 括号改变优先级：(A OR B) AND C
	node, err = ParseSearchDSL("(预算 OR 合同) type:doc")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpAnd || node.Children[0].Op != SearchOpOr {
		t.Fatalf("node = %+v", node)
	}

	// 旧的取反写法 -tag:xxx 仍然认。
	node, err = ParseSearchDSL("-tag:草稿")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpNot || node.Children[0].Field != SearchFieldTag {
		t.Fatalf("node = %+v", node)
	}

	// 未知字段当普通关键词，不报错也不丢词。
	node, err = ParseSearchDSL("note:随手记")
	if err != nil {
		t.Fatal(err)
	}
	if node.Field != SearchFieldKeyword || node.Value != "note:随手记" {
		t.Fatalf("node = %+v", node)
	}

	// 落单的运算符不报错，等价于只有一个条件。
	node, err = ParseSearchDSL("预算 OR")
	if err != nil {
		t.Fatal(err)
	}
	if node.Op != SearchOpLeaf || node.Value != "预算" {
		t.Fatalf("node = %+v", node)
	}
}

func TestParseSearchDSLError(t *testing.T) {
	if _, err := ParseSearchDSL("(预算 OR 合同"); err == nil {
		t.Fatal("unbalanced parenthesis must fail")
	}
	if _, err := ParseSearchDSL("预算 \"未闭合"); err == nil {
		t.Fatal("unbalanced quote must fail")
	}
}

func TestParseSearchDSLFields(t *testing.T) {
	node, err := ParseSearchDSL("type:doc author:张三 space:产品手册 from:2026-01-01 to:2026-12-31 title:周报")
	if err != nil {
		t.Fatal(err)
	}
	fields := map[SearchField]string{}
	var walk func(*SearchNode)
	walk = func(n *SearchNode) {
		if n == nil {
			return
		}
		if n.Op == SearchOpLeaf {
			fields[n.Field] = n.Value
			return
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	walk(node)
	want := map[SearchField]string{
		SearchFieldType:   "doc",
		SearchFieldAuthor: "张三",
		SearchFieldSpace:  "产品手册",
		SearchFieldFrom:   "2026-01-01",
		SearchFieldTo:     "2026-12-31",
		SearchFieldTitle:  "周报",
	}
	for field, value := range want {
		if fields[field] != value {
			t.Fatalf("field %s = %q, want %q", field, fields[field], value)
		}
	}
}

func TestSearchCompilerProducesSQL(t *testing.T) {
	_, _, _, svc := openSearchDSL(t)
	node, err := ParseSearchDSL("tag:财务 type:doc")
	if err != nil {
		t.Fatal(err)
	}
	clause, args := newSearchCompiler(svc, true, false, nil).compile(node)
	if !strings.Contains(clause, "alias") || !strings.Contains(clause, "node_type IN") {
		t.Fatalf("clause = %s", clause)
	}
	if len(args) == 0 {
		t.Fatal("args must not be empty")
	}

	// NOT 一定要包住整个子表达式，否则只否定第一个条件。
	node, err = ParseSearchDSL("NOT tag:财务")
	if err != nil {
		t.Fatal(err)
	}
	clause, _ = newSearchCompiler(svc, true, false, nil).compile(node)
	if !strings.HasPrefix(clause, "NOT (") {
		t.Fatalf("clause = %s", clause)
	}
}
