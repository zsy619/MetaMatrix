package service

import (
	"errors"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// SQLite 影子：去掉 timestamptz，否则读回 time.Time 会失败。表名与正式模型一致。
type readingStateSQLite struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null"`
	UserID      uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_reading_states_user_doc,priority:1"`
	DocID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_reading_states_user_doc,priority:2"`
	Anchor      string    `gorm:"type:varchar(128);not null;default:''"`
	SeenVersion int       `gorm:"not null;default:0"`
	ReadLater   bool      `gorm:"not null;default:false"`
	UpdatedAt   time.Time `gorm:"not null"`
}

func (readingStateSQLite) TableName() string { return "kb_reading_states" }

type highlightSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null"`
	UserID    uuid.UUID `gorm:"type:uuid;not null"`
	DocID     uuid.UUID `gorm:"type:uuid;not null"`
	Quote     string    `gorm:"type:varchar(500);not null"`
	Start     int       `gorm:"not null;default:0"`
	End       int       `gorm:"not null;default:0"`
	CreatedAt time.Time `gorm:"not null"`
}

func (highlightSQLite) TableName() string { return "kb_personal_highlights" }

type docPolicySQLite struct {
	ID             uuid.UUID  `gorm:"type:uuid;primaryKey"`
	ProjectID      uuid.UUID  `gorm:"type:uuid;not null"`
	DocID          uuid.UUID  `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_doc_policies_doc"`
	Classification string     `gorm:"type:varchar(16);not null;default:'public'"`
	Frozen         bool       `gorm:"not null;default:false"`
	LegalHold      bool       `gorm:"not null;default:false"`
	RetentionDays  int        `gorm:"not null;default:0"`
	ReviewStage    string     `gorm:"type:varchar(16);not null;default:'draft'"`
	PublishAt      *time.Time `gorm:""`
	MinorEdit      bool       `gorm:"not null;default:false"`
	OwnerID        *uuid.UUID `gorm:"type:uuid"`
	Tags           string     `gorm:"type:varchar(255);not null;default:''"`
	UpdatedAt      time.Time  `gorm:"not null"`
}

func (docPolicySQLite) TableName() string { return "kb_doc_policies" }

type titleRedirectSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_title_redirects_title,priority:1"`
	FromTitle string    `gorm:"type:varchar(255);not null;uniqueIndex:uniq_kb_title_redirects_title,priority:2"`
	ToDocID   uuid.UUID `gorm:"type:uuid;not null"`
	CreatedAt time.Time `gorm:"not null"`
}

func (titleRedirectSQLite) TableName() string { return "kb_title_redirects" }

type accessRequestSQLite struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null"`
	DocID       uuid.UUID `gorm:"type:uuid;not null"`
	RequesterID uuid.UUID `gorm:"type:uuid;not null"`
	Status      string    `gorm:"type:varchar(16);not null;default:'pending'"`
	CreatedAt   time.Time `gorm:"not null"`
	UpdatedAt   time.Time `gorm:"not null"`
}

func (accessRequestSQLite) TableName() string { return "kb_access_requests" }

type commentTaskSQLite struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey"`
	CommentID     uuid.UUID  `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_comment_tasks_comment"`
	AssigneeID    *uuid.UUID `gorm:"type:uuid"`
	DueAt         *time.Time `gorm:""`
	ResolveReason string     `gorm:"type:varchar(200);not null;default:''"`
	UpdatedAt     time.Time  `gorm:"not null"`
}

func (commentTaskSQLite) TableName() string { return "kb_comment_tasks" }

type notifyPrefSQLite struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_notify_prefs_user,priority:1"`
	UserID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_notify_prefs_user,priority:2"`
	MentionsOnly bool      `gorm:"not null;default:false"`
	QuietStart   string    `gorm:"type:varchar(5);not null;default:''"`
	QuietEnd     string    `gorm:"type:varchar(5);not null;default:''"`
	MutedFolders string    `gorm:"type:varchar(512);not null;default:''"`
	Digest       bool      `gorm:"not null;default:false"`
	UpdatedAt    time.Time `gorm:"not null"`
}

func (notifyPrefSQLite) TableName() string { return "kb_notify_prefs" }

type catalogViewSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null"`
	UserID    uuid.UUID `gorm:"type:uuid;not null"`
	Name      string    `gorm:"type:varchar(64);not null"`
	Query     string    `gorm:"type:varchar(255);not null;default:''"`
	FolderID  string    `gorm:"type:varchar(64);not null;default:''"`
	Layout    string    `gorm:"type:varchar(16);not null;default:'list'"`
	Shared     bool     `gorm:"not null;default:false"`
	Subscribed bool     `gorm:"not null;default:false"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (catalogViewSQLite) TableName() string { return "kb_catalog_views" }

func expandDB(t *testing.T) (*model.Project, uuid.UUID, uuid.UUID, *KnowledgeService) {
	t.Helper()
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(
		&readingStateSQLite{},
		&highlightSQLite{},
		&docPolicySQLite{},
		&titleRedirectSQLite{},
		&accessRequestSQLite{},
		&commentTaskSQLite{},
		&notifyPrefSQLite{},
		&catalogViewSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "设计稿",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc", DocumentID: &docID,
		Title: "设计稿", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	return project, owner, docID, svc
}

func TestWikiSplitSearchAndReviewRules(t *testing.T) {
	links := ParseWikiLinks("见[[设计稿]]和[[旧名|显示]]")
	if len(links) != 2 || links[1].Label != "显示" {
		t.Fatalf("links = %+v", links)
	}
	if got := RewriteWikiTitle("[[旧名|显示]]", "旧名", "新名"); got != "[[新名|显示]]" {
		t.Fatalf("rewrite = %s", got)
	}
	if got := SuggestTitleMentions("正文里有设计稿，[[周报]]另说", []string{"设计稿", "周报", "a"}); len(got) != 1 || got[0] != "设计稿" {
		t.Fatalf("suggest = %+v", got)
	}
	sections := SplitByHeadings("引言\n# 甲\n内容\n## 乙\n更多")
	if len(sections) != 3 || sections[1].Heading != "甲" || sections[2].Level != 2 {
		t.Fatalf("sections = %+v", sections)
	}
	if MergeDocs([]string{"甲", "", "乙"}) != "甲\n\n乙" {
		t.Fatal("merge")
	}
	prev, next := SiblingNav([]string{"a", "b", "c"}, "b")
	if prev != "a" || next != "c" {
		t.Fatalf("nav %s %s", prev, next)
	}
	groups := ParseSearchBool(`folder:产品 title:周报 -tag:草稿 OR NOT 废弃`)
	if len(groups) != 2 || !groups[0].Atoms[2].Neg || groups[0].Atoms[2].Field != "tag" {
		t.Fatalf("groups = %+v", groups)
	}
	doc := SearchDoc{Title: "周报", Tags: []string{"重点"}, Folder: "产品", Text: "计划"}
	if !MatchSearch(groups[:1], doc) {
		t.Fatal("expected match")
	}
	if MatchSearch(groups[:1], SearchDoc{Title: "周报", Tags: []string{"草稿"}, Folder: "产品"}) {
		t.Fatal("excluded tag should miss")
	}
	if _, err := AdvanceReview("approve", "publish", "", "标签"); !errors.Is(err, ErrReviewBlocked) {
		t.Fatalf("publish without owner: %v", err)
	}
	stage, err := AdvanceReview("approve", "publish", "u", "重点")
	if err != nil || stage != "published" {
		t.Fatalf("publish = %s %v", stage, err)
	}
	if err := CanShareClass("secret", false); !errors.Is(err, ErrShareClassified) {
		t.Fatalf("secret share: %v", err)
	}
	if err := CanShareClass("internal", false); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 1, 2, 23, 0, 0, 0, time.UTC)
	if !InQuietHours(now, "22:00", "07:00") || InQuietHours(now, "09:00", "18:00") {
		t.Fatal("quiet hours")
	}
	if AllowPush(false, true, false, false, "edit") || !AllowPush(false, true, false, false, "mention") {
		t.Fatal("digest")
	}
	if !RetentionDue(now.Add(-48*time.Hour), 1, now) || RetentionDue(now, 0, now) {
		t.Fatal("retention")
	}
	ids := SubtreeIDs([]TreeNode{{ID: "a"}, {ID: "b", Parent: "a"}, {ID: "c", Parent: "b"}, {ID: "d"}}, "a")
	if len(ids) != 3 {
		t.Fatalf("subtree = %v", ids)
	}
	if !ShareLockout(3, 3) || OneTimeOpen(true) {
		t.Fatal("share")
	}
	since := ChangesSince(2, []DocChange{{Version: 2, Minor: true}, {Version: 3, Summary: "改标题"}})
	if len(since) != 1 || since[0].Summary != "改标题" {
		t.Fatalf("since = %+v", since)
	}
}

func TestExpandStateRoundTrip(t *testing.T) {
	project, owner, docID, svc := expandDB(t)
	db := svc.db
	reading, err := svc.PutReading(owner, project.ID, docID, "h1", 3, true)
	if err != nil || !reading.ReadLater || reading.SeenVersion != 3 {
		t.Fatalf("reading = %+v err=%v", reading, err)
	}
	later, err := svc.ListReadLater(owner, project.ID)
	if err != nil || len(later) != 1 {
		t.Fatalf("later = %+v err=%v", later, err)
	}
	hl, err := svc.AddHighlight(owner, project.ID, docID, "这一句", 0, 3)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := svc.ListHighlights(owner, project.ID, docID)
	if err != nil || len(rows) != 1 || rows[0].Quote != "这一句" {
		t.Fatalf("highlights = %+v err=%v", rows, err)
	}
	if _, err := svc.PutDocPolicy(owner, project.ID, docID, model.KnowledgeDocPolicy{
		Classification: "internal", Frozen: true, ReviewStage: "draft", MinorEdit: true,
	}); err != nil {
		t.Fatal(err)
	}
	if err := svc.CheckDocEdit(owner, project.ID, docID); !errors.Is(err, ErrDocFrozen) {
		t.Fatalf("frozen = %v", err)
	}
	if _, err := svc.PutDocPolicy(owner, project.ID, docID, model.KnowledgeDocPolicy{
		Classification: "internal", ReviewStage: "approve", OwnerID: &owner, Tags: "重点",
	}); err != nil {
		t.Fatal(err)
	}
	published, err := svc.ActReview(owner, project.ID, docID, "publish")
	if err != nil || published.ReviewStage != "published" {
		t.Fatalf("review = %+v err=%v", published, err)
	}
	if _, err := svc.RememberTitle(owner, project.ID, docID, "旧设计稿"); err != nil {
		t.Fatal(err)
	}
	resolved, err := svc.ResolveTitle(owner, project.ID, "旧设计稿")
	if err != nil || resolved.DocID != docID.String() || resolved.Red {
		t.Fatalf("redirect = %+v err=%v", resolved, err)
	}
	live, err := svc.ResolveTitle(owner, project.ID, "设计稿")
	if err != nil || live.Red || live.DocID != docID.String() {
		t.Fatalf("live title = %+v err=%v", live, err)
	}
	missing, err := svc.ResolveTitle(owner, project.ID, "没有这篇")
	if err != nil || !missing.Red {
		t.Fatalf("red link = %+v err=%v", missing, err)
	}
	commentID := uuid.New()
	if err := db.Create(&docCommentSQLite{
		ID: commentID, DocID: docID, AuthorUserID: owner, Content: "请改",
		Anchor: -1, AnchorFrom: -1, AnchorTo: -1, BlockOffset: -1,
		Reactions: datatypes.JSON(`{}`), CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	due := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	if _, err := svc.PutCommentTask(owner, project.ID, commentID, &owner, &due, "", false); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.PutCommentTask(owner, project.ID, commentID, &owner, &due, "", true); !errors.Is(err, ErrValidation) {
		t.Fatalf("resolve without reason: %v", err)
	}
	assigned, err := svc.ListAssignedComments(owner, project.ID)
	if err != nil || len(assigned) != 1 || assigned[0].Content != "请改" {
		t.Fatalf("assigned = %+v err=%v", assigned, err)
	}
	req, err := svc.RequestAccess(owner, project.ID, docID)
	if err != nil {
		t.Fatal(err)
	}
	again, err := svc.RequestAccess(owner, project.ID, docID)
	if err != nil || again.ID != req.ID {
		t.Fatalf("duplicate request %+v err=%v", again, err)
	}
	if _, err := svc.DecideAccess(owner, project.ID, req.ID, true); err != nil {
		t.Fatal(err)
	}
	pref, err := svc.PutNotifyPref(owner, project.ID, model.KnowledgeNotifyPref{
		MentionsOnly: true, QuietStart: "22:00", QuietEnd: "07:00", Digest: true,
	})
	if err != nil || !pref.Digest {
		t.Fatalf("pref = %+v err=%v", pref, err)
	}
	view, err := svc.SaveCatalogView(owner, project.ID, "本周", "tag:重点", "f1", "board", false, false)
	if err != nil || view.Layout != "board" {
		t.Fatalf("view = %+v err=%v", view, err)
	}
	_ = hl
}

func TestMoveSubtreeKeepsChildrenAndDocs(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	other, err := NewProjectsService(db).Create(owner, "另一个", "")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	root := uuid.New()
	child := uuid.New()
	docID := uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: root, ProjectID: project.ID, NodeType: "folder", Title: "产品", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: child, ProjectID: project.ID, ParentID: &root, NodeType: "doc", DocumentID: &docID,
		Title: "说明", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "说明",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	ids, err := svc.MoveSubtree(owner, project.ID, other.ID, root, nil)
	if err != nil || len(ids) != 2 {
		t.Fatalf("move = %v err=%v", ids, err)
	}
	var moved knowledgeNodeSQLite
	if err := db.First(&moved, "id = ?", child).Error; err != nil {
		t.Fatal(err)
	}
	if moved.ProjectID != other.ID || moved.ParentID == nil || *moved.ParentID != root {
		t.Fatalf("child = %+v", moved)
	}
	var doc searchDocSQLite
	if err := db.First(&doc, "id = ?", docID).Error; err != nil {
		t.Fatal(err)
	}
	if doc.ProjectID == nil || *doc.ProjectID != other.ID {
		t.Fatalf("doc project = %v", doc.ProjectID)
	}
	if _, err := svc.MoveSubtree(owner, other.ID, other.ID, root, &child); !errors.Is(err, ErrNodeCycle) {
		t.Fatalf("cycle = %v", err)
	}
}
