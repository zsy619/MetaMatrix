package service

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// kb_workspace_states 的 SQLite 影子模型：jsonb 换成文本。
type workspaceStateSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_workspace_states_user_project,priority:1"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_workspace_states_user_project,priority:2"`
	State     string    `gorm:"type:text;not null;default:'{}'"`
	Version   int       `gorm:"not null;default:1"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (workspaceStateSQLite) TableName() string { return "kb_workspace_states" }

func TestWorkspaceStateRoundTripAndConflict(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&workspaceStateSQLite{}); err != nil {
		t.Fatal(err)
	}
	empty, err := svc.GetWorkspaceState(owner, project.ID)
	if err != nil || empty.Version != 0 || string(empty.State) != `{}` {
		t.Fatalf("empty state = %+v err=%v", empty, err)
	}
	first, _, err := svc.PutWorkspaceState(owner, project.ID, json.RawMessage(`{"favorites":["a"]}`), 0)
	if err != nil || first.Version != 1 {
		t.Fatalf("first save = %+v err=%v", first, err)
	}
	second, _, err := svc.PutWorkspaceState(owner, project.ID, json.RawMessage(`{"favorites":["a","b"]}`), 1)
	if err != nil || second.Version != 2 {
		t.Fatalf("second save = %+v err=%v", second, err)
	}
	_, latest, err := svc.PutWorkspaceState(owner, project.ID, json.RawMessage(`{"favorites":[]}`), 1)
	if !errors.Is(err, ErrWorkspaceVersionConflict) || latest == nil || latest.Version != 2 {
		t.Fatalf("stale write should conflict with latest v2, got %+v err=%v", latest, err)
	}
	_, latest, err = svc.PutWorkspaceState(owner, project.ID, json.RawMessage(`{}`), 0)
	if !errors.Is(err, ErrWorkspaceVersionConflict) || latest == nil || latest.Version != 2 {
		t.Fatalf("base 0 on existing row should conflict, got %+v err=%v", latest, err)
	}
	got, err := svc.GetWorkspaceState(owner, project.ID)
	if err != nil || got.Version != 2 || string(got.State) != `{"favorites":["a","b"]}` {
		t.Fatalf("get = %+v err=%v", got, err)
	}
}

func TestWorkspaceStateRejectsBadPayloadAndStranger(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&workspaceStateSQLite{}); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{``, `[1,2]`, `"x"`, `{`} {
		if _, _, err := svc.PutWorkspaceState(owner, project.ID, json.RawMessage(bad), 0); !errors.Is(err, ErrValidation) {
			t.Fatalf("payload %q: err = %v, want validation", bad, err)
		}
	}
	big := make([]byte, workspaceStateMaxBytes+10)
	for i := range big {
		big[i] = 'a'
	}
	payload := append([]byte(`{"k":"`), big...)
	payload = append(payload, '"', '}')
	if _, _, err := svc.PutWorkspaceState(owner, project.ID, payload, 0); !errors.Is(err, ErrValidation) {
		t.Fatalf("oversize err = %v, want validation", err)
	}
	stranger := uuid.New()
	if _, err := svc.GetWorkspaceState(stranger, project.ID); !errors.Is(err, ErrProjectMissing) {
		t.Fatalf("stranger get err = %v, want project missing", err)
	}
}

func TestWorkspaceStatesAreIsolatedPerUser(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&workspaceStateSQLite{}); err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	member := uuid.New()
	if err := db.Create(&model.User{ID: member, Email: "m@example.com"}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetMemberRole(owner, project.ID, member, SpaceRoleViewer); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.PutWorkspaceState(owner, project.ID, json.RawMessage(`{"who":"owner"}`), 0); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.PutWorkspaceState(member, project.ID, json.RawMessage(`{"who":"member"}`), 0); err != nil {
		t.Fatal(err)
	}
	a, _ := svc.GetWorkspaceState(owner, project.ID)
	b, _ := svc.GetWorkspaceState(member, project.ID)
	if string(a.State) != `{"who":"owner"}` || string(b.State) != `{"who":"member"}` {
		t.Fatalf("states leaked: %s / %s", a.State, b.State)
	}
}

func TestListOpenCommentsSkipsResolvedAndReplies(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "评审稿",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	open := uuid.New()
	rows := []docCommentSQLite{
		{ID: open, DocID: docID, AuthorUserID: owner, Content: "待处理", Quote: "原文", CreatedAt: now, UpdatedAt: now},
		{ID: uuid.New(), DocID: docID, AuthorUserID: owner, Content: "已解决", Resolved: true, CreatedAt: now, UpdatedAt: now},
		{ID: uuid.New(), DocID: docID, AuthorUserID: owner, ParentID: &open, Content: "回复", CreatedAt: now, UpdatedAt: now},
	}
	for i := range rows {
		rows[i].Reactions = datatypes.JSON(`{}`)
		if err := db.Create(&rows[i]).Error; err != nil {
			t.Fatal(err)
		}
	}
	got, err := svc.ListOpenComments(owner, project.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].ID != open.String() || got[0].Replies != 1 || got[0].DocTitle != "评审稿" || got[0].Author != "空间主人" {
		t.Fatalf("open comments = %+v", got)
	}
}

// 条 051：第二套检索语法解析器（title:/tag:/from:）删除后，
// 字段限定统一由 ParseSearchDSL 负责。
// 这里固定住 DSL 对同样输入的行为，防止退化。
func TestParseSearchDSLFieldSyntax(t *testing.T) {
	cases := []struct {
		in    string
		field SearchField
		value string
		rest  string
	}{
		{"title:周报", SearchFieldTitle, "周报", ""},
		{"tag:财务", SearchFieldTag, "财务", ""},
		{"from:2026-01-01", SearchFieldFrom, "2026-01-01", ""},
		{`title:"项目 计划"`, SearchFieldTitle, "项目 计划", ""},
		{"tag：全角", SearchFieldTag, "全角", ""},
	}
	for _, tc := range cases {
		node, err := ParseSearchDSL(tc.in)
		if err != nil {
			t.Errorf("ParseSearchDSL(%q) 报错: %v", tc.in, err)
			continue
		}
		if node == nil || node.Op != SearchOpLeaf {
			t.Errorf("ParseSearchDSL(%q) 应是叶子节点: %+v", tc.in, node)
			continue
		}
		if node.Field != tc.field || node.Value != tc.value {
			t.Errorf("ParseSearchDSL(%q) = %s:%q, want %s:%q", tc.in, node.Field, node.Value, tc.field, tc.value)
		}
	}
}

func TestSearchSpaceHonoursFieldSyntax(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&docPropertySQLite{}); err != nil {
		t.Fatal(err)
	}
	mk := func(title, text, tags string) uuid.UUID {
		id := uuid.New()
		if err := db.Create(&searchDocSQLite{
			ID: id, OwnerUserID: owner, CanvasType: "doc", Title: title,
			CurrentData: datatypes.JSON(`{}`), ContentText: text, ProjectID: &project.ID,
			CreatedAt: time.Now(), UpdatedAt: time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&docPropertySQLite{
			DocID: id, OwnerUserID: owner, Tags: tags, Status: "draft", Priority: "normal",
			Fields: datatypes.JSON(`[]`), FieldValues: datatypes.JSON(`{}`),
			CreatedAt: time.Now(), UpdatedAt: time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&knowledgeNodeSQLite{
			ID: uuid.New(), ProjectID: project.ID, NodeType: "doc", DocumentID: &id,
			Title: title, CreatedBy: owner, CreatedAt: time.Now(), UpdatedAt: time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
		return id
	}
	mk("预算周报", "本周预算执行", "财务,周报")
	mk("技术方案", "预算无关的正文预算", "研发")

	titles := func(q string) []string {
		hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: q})
		if err != nil {
			t.Fatalf("%q: %v", q, err)
		}
		out := make([]string, 0, len(hits))
		for _, h := range hits {
			out = append(out, h.Title)
		}
		return out
	}
	if got := titles("预算"); len(got) != 2 {
		t.Fatalf("plain = %v, want 2", got)
	}
	if got := titles("title:预算"); len(got) != 1 || got[0] != "预算周报" {
		t.Fatalf("title: = %v", got)
	}
	if got := titles("tag:研发"); len(got) != 1 || got[0] != "技术方案" {
		t.Fatalf("tag: = %v", got)
	}
	if got := titles("预算 tag:财务"); len(got) != 1 || got[0] != "预算周报" {
		t.Fatalf("query+tag = %v", got)
	}
	if got := titles("from:空间主人 title:技术"); len(got) != 1 || got[0] != "技术方案" {
		t.Fatalf("from: = %v", got)
	}
	if got := titles("from:不存在的人"); len(got) != 0 {
		t.Fatalf("unknown author = %v, want empty", got)
	}
}
