package service

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestHTMLWithoutSuggestionMarksMatchesEditorSemantics(t *testing.T) {
	html := `<p>原文<span data-suggestion="insert" data-suggestion-id="a">新增</span>中间<span data-suggestion="delete" data-suggestion-id="b">删掉</span>结尾</p>`
	if got := HTMLWithoutSuggestionMarks(html, "accept"); got != `<p>原文新增中间结尾</p>` {
		t.Fatalf("accept = %q", got)
	}
	if got := HTMLWithoutSuggestionMarks(html, "reject"); got != `<p>原文中间删掉结尾</p>` {
		t.Fatalf("reject = %q", got)
	}
	nested := `<p><span data-suggestion="insert"><strong>粗</strong>体</span></p>`
	if got := HTMLWithoutSuggestionMarks(nested, "accept"); got != `<p><strong>粗</strong>体</p>` {
		t.Fatalf("nested accept = %q", got)
	}
	if got := HTMLWithoutSuggestionMarks(nested, "reject"); got != `<p></p>` {
		t.Fatalf("nested reject = %q", got)
	}
}

func docHTMLForTest(t *testing.T, svc *KnowledgeService, docID uuid.UUID) string {
	t.Helper()
	var raw string
	if err := svc.db.Table("kb_documents").Where("id = ?", docID).Pluck("current_data", &raw).Error; err != nil {
		t.Fatal(err)
	}
	var payload struct {
		HTML string `json:"html"`
	}
	_ = json.Unmarshal([]byte(raw), &payload)
	return payload.HTML
}

func TestDecideDocSuggestionsAcceptAndPermission(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeMemberSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "建议文档", "")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	html := `<p>A<span data-suggestion="insert" data-suggestion-id="s1">B</span><span data-suggestion="delete" data-suggestion-id="s2">C</span></p>`
	if err := svc.saveDocHTML(owner, docID, htmlPayload(html)); err != nil {
		t.Fatal(err)
	}
	viewer := addCollabMember(t, db, project.ID, owner, SpaceRoleViewer, "浏览成员")
	if _, _, err := svc.DecideDocSuggestions(viewer, project.ID, docID, "accept", ""); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("viewer decide = %v, want ErrSpaceForbidden", err)
	}
	if _, _, err := svc.DecideDocSuggestions(owner, project.ID, docID, "merge", ""); !errors.Is(err, ErrValidation) {
		t.Fatalf("bad mode = %v, want ErrValidation", err)
	}
	if got := docHTMLForTest(t, svc, docID); !strings.Contains(got, "data-suggestion") {
		t.Fatalf("denied attempts must not change html: %q", got)
	}
	next, n, err := svc.DecideDocSuggestions(owner, project.ID, docID, "accept", "")
	if err != nil || n != 2 {
		t.Fatalf("accept err=%v n=%d", err, n)
	}
	if next != `<p>AB</p>` || docHTMLForTest(t, svc, docID) != `<p>AB</p>` {
		t.Fatalf("accept next=%q stored=%q", next, docHTMLForTest(t, svc, docID))
	}
}


func TestHTMLWithoutSuggestionMarkByID(t *testing.T) {
	html := `<p>前<span data-suggestion="insert" data-suggestion-id="s1">A</span><span data-suggestion="delete" data-suggestion-id="s2">B</span>后</p>`
	next, n := HTMLWithoutSuggestionMarkByID(html, "accept", "s1")
	if n != 1 || next != `<p>前A<span data-suggestion="delete" data-suggestion-id="s2">B</span>后</p>` {
		t.Fatalf("accept s1 => %d %q", n, next)
	}
	next, n = HTMLWithoutSuggestionMarkByID(html, "reject", "s2")
	if n != 1 || next != `<p>前<span data-suggestion="insert" data-suggestion-id="s1">A</span>B后</p>` {
		t.Fatalf("reject s2 => %d %q", n, next)
	}
	if _, n := HTMLWithoutSuggestionMarkByID(html, "accept", "nope"); n != 0 {
		t.Fatalf("missing id decided=%d", n)
	}
	ids := ListSuggestionIDsInHTML(html)
	if len(ids) != 2 || ids[0] != "s1" || ids[1] != "s2" {
		t.Fatalf("ids=%v", ids)
	}
}

func TestDecideDocSuggestionsByID(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeMemberSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "建议单条", "")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	html := `<p><span data-suggestion="insert" data-suggestion-id="s1">A</span><span data-suggestion="insert" data-suggestion-id="s2">B</span></p>`
	if err := svc.saveDocHTML(owner, docID, htmlPayload(html)); err != nil {
		t.Fatal(err)
	}
	next, n, err := svc.DecideDocSuggestions(owner, project.ID, docID, "accept", "s1")
	if err != nil || n != 1 {
		t.Fatalf("by id: %v n=%d", err, n)
	}
	if next != `<p>A<span data-suggestion="insert" data-suggestion-id="s2">B</span></p>` {
		t.Fatalf("next=%q", next)
	}
	if got := docHTMLForTest(t, svc, docID); got != next {
		t.Fatalf("stored=%q", got)
	}
	if _, _, err := svc.DecideDocSuggestions(owner, project.ID, docID, "accept", "missing"); !errors.Is(err, ErrValidation) {
		t.Fatalf("missing id err=%v", err)
	}
}
