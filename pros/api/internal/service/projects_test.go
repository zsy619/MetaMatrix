package service

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// projectSQLite 是 core_projects 表的 SQLite 影子模型：只把时间列换成 SQLite 认得的类型，
// 列名与索引保持与生产模型一致，这样测的是真实的 SQL 路径。
type projectSQLite struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey"`
	OwnerUserID uuid.UUID `gorm:"type:uuid;not null;index:idx_projects_owner_updated,priority:1"`
	Name        string    `gorm:"type:varchar(255);not null"`
	Emoji       string    `gorm:"type:varchar(16);not null;default:'📁'"`
	Progress    int       `gorm:"not null;default:0"`
	SortOrder   int       `gorm:"not null;default:0"`
	Pinned      bool      `gorm:"not null;default:false"`
	CreatedAt   time.Time `gorm:"not null"`
	UpdatedAt   time.Time `gorm:"not null;index:idx_projects_owner_updated,priority:2,sort:desc"`
}

func (projectSQLite) TableName() string { return "core_projects" }

// pageReferencesSQLite 是 core_page_references 的 SQLite 影子模型：保存时的事务会
// 全量重建该表，缺表会让项目删除测试直接报 no such table。
type pageReferencesSQLite struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey"`
	SourceDocID   uuid.UUID  `gorm:"type:uuid;not null;index:idx_pr_source,priority:1"`
	TargetDocID   uuid.UUID  `gorm:"type:uuid;not null;index:idx_pr_target"`
	RefType       string     `gorm:"type:varchar(16);not null"`
	BlockType     string     `gorm:"type:varchar(16);not null;default:''"`
	TargetLabel   string     `gorm:"type:varchar(255);not null;default:''"`
	SourceBlockID *uuid.UUID `gorm:"type:uuid;index:idx_pr_source_block"`
	TargetBlockID *uuid.UUID `gorm:"type:uuid;index:idx_pr_target_block"`
	AnchorKey     string     `gorm:"type:varchar(128);not null;default:''"`
	CreatedAt     time.Time  `gorm:"not null"`
}

func (pageReferencesSQLite) TableName() string { return "core_page_references" }

// base*SQLite 是多维表格各表的 SQLite 影子模型。
// 空间删除会级联清理 base_* 数据，缺表会让删除路径报 no such table。
type baseAppSQLite struct {
	ID        uuid.UUID      `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID      `gorm:"type:uuid;not null;index"`
	DeletedAt gorm.DeletedAt `gorm:"index"`
}

func (baseAppSQLite) TableName() string { return "base_apps" }

type baseTableSQLite struct {
	ID        uuid.UUID      `gorm:"type:uuid;primaryKey"`
	BaseID    uuid.UUID      `gorm:"type:uuid;not null;index"`
	DeletedAt gorm.DeletedAt `gorm:"index"`
}

func (baseTableSQLite) TableName() string { return "base_tables" }

type baseFieldSQLite struct {
	ID      uuid.UUID `gorm:"type:uuid;primaryKey"`
	TableID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseFieldSQLite) TableName() string { return "base_fields" }

type baseRecordSQLite struct {
	ID        uuid.UUID      `gorm:"type:uuid;primaryKey"`
	TableID   uuid.UUID      `gorm:"type:uuid;not null;index"`
	DeletedAt gorm.DeletedAt `gorm:"index"`
}

func (baseRecordSQLite) TableName() string { return "base_records" }

type baseRecordValueSQLite struct {
	ID       uuid.UUID `gorm:"type:uuid;primaryKey"`
	RecordID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseRecordValueSQLite) TableName() string { return "base_record_values" }

type baseRecordGrantSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	RecordID  uuid.UUID `gorm:"type:uuid;not null;index"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseRecordGrantSQLite) TableName() string { return "base_record_grants" }

type baseRecordLinkSQLite struct {
	ID             uuid.UUID `gorm:"type:uuid;primaryKey"`
	SourceRecordID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseRecordLinkSQLite) TableName() string { return "base_record_links" }

type baseRecordReverseLinkSQLite struct {
	ID             uuid.UUID `gorm:"type:uuid;primaryKey"`
	SourceRecordID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseRecordReverseLinkSQLite) TableName() string { return "base_record_reverse_links" }

type baseViewSQLite struct {
	ID      uuid.UUID `gorm:"type:uuid;primaryKey"`
	TableID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseViewSQLite) TableName() string { return "base_views" }

type baseViewPrefSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ViewID    uuid.UUID `gorm:"type:uuid;not null;index"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseViewPrefSQLite) TableName() string { return "base_view_prefs" }

type baseFieldFormulaSQLite struct {
	ID      uuid.UUID `gorm:"type:uuid;primaryKey"`
	FieldID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseFieldFormulaSQLite) TableName() string { return "base_field_formulas" }

type baseFormulaDependencySQLite struct {
	ID      uuid.UUID `gorm:"type:uuid;primaryKey"`
	TableID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseFormulaDependencySQLite) TableName() string { return "base_formula_dependencies" }

type baseFieldPolicySQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	FieldID   uuid.UUID `gorm:"type:uuid;not null;index"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseFieldPolicySQLite) TableName() string { return "base_field_policies" }

type baseOperationLogSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseOperationLogSQLite) TableName() string { return "base_operation_logs" }

type baseEventOutboxSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseEventOutboxSQLite) TableName() string { return "base_event_outboxes" }

type baseImportJobSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseImportJobSQLite) TableName() string { return "base_import_jobs" }

type baseUserGroupSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index"`
}

func (baseUserGroupSQLite) TableName() string { return "base_user_groups" }

func openProjectsSQLite(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:projects-"+uuid.NewString()+"?mode=memory&cache=shared"), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := db.AutoMigrate(
		&projectSQLite{},
		&backupUserSQLite{},
		&backupDocumentSQLite{},
		&backupRevisionSQLite{},
		&backupContentBlockSQLite{},
		&documentSaveOperationSQLite{},
		&pageReferencesSQLite{},
		&docAuditEventSQLite{},
		// 目录节点的删除墓碑（条 12）：删除节点时会写墓碑，表必须存在。
		&knowledgeNodeTombstoneSQLite{},
		&docBlockSQLite{},
		&docBlockRevisionSQLite{},
		&docBlockRefSQLite{},
		&baseAppSQLite{},
		&baseTableSQLite{},
		&baseFieldSQLite{},
		&baseRecordSQLite{},
		&baseRecordValueSQLite{},
		&baseRecordGrantSQLite{},
		&baseRecordLinkSQLite{},
		&baseRecordReverseLinkSQLite{},
		&baseViewSQLite{},
		&baseViewPrefSQLite{},
		&baseFieldFormulaSQLite{},
		&baseFormulaDependencySQLite{},
		&baseFieldPolicySQLite{},
		&baseOperationLogSQLite{},
		&baseEventOutboxSQLite{},
		&baseImportJobSQLite{},
		&baseUserGroupSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	return db
}

func TestProjectsServiceCreateListRename(t *testing.T) {
	db := openProjectsSQLite(t)
	svc := NewProjectsService(db)
	owner := uuid.New()

	created, err := svc.Create(owner, "  我的项目  ", "")
	if err != nil {
		t.Fatal(err)
	}
	if created.Name != "我的项目" {
		t.Fatalf("name = %q, want trimmed", created.Name)
	}
	if created.Emoji != defaultProjectEmoji {
		t.Fatalf("emoji = %q, want default %q", created.Emoji, defaultProjectEmoji)
	}

	rows, err := svc.List(owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].ID != created.ID || rows[0].CanvasCount != 0 {
		t.Fatalf("list = %+v", rows)
	}
	if rows[0].Emoji != defaultProjectEmoji || rows[0].Progress != 0 {
		t.Fatalf("list attrs = emoji %q progress %d", rows[0].Emoji, rows[0].Progress)
	}

	// 别人的项目既看不到也改不了。
	if _, err := svc.Update(uuid.New(), created.ID, ProjectUpdate{Name: strptr("改名")}); !errors.Is(err, ErrProjectNotFound) {
		t.Fatalf("update other owner error = %v, want ErrProjectNotFound", err)
	}

	renamed, err := svc.Update(owner, created.ID, ProjectUpdate{Name: strptr("新名字")})
	if err != nil {
		t.Fatal(err)
	}
	if renamed.Name != "新名字" {
		t.Fatalf("renamed = %q", renamed.Name)
	}

	// 表情与进度单独更新；没传的字段保持原样。
	withAttrs, err := svc.Update(owner, created.ID, ProjectUpdate{
		Emoji:    strptr("🚀"),
		Progress: intptr(42),
	})
	if err != nil {
		t.Fatal(err)
	}
	if withAttrs.Emoji != "🚀" || withAttrs.Progress != 42 {
		t.Fatalf("attrs = emoji %q progress %d", withAttrs.Emoji, withAttrs.Progress)
	}
	if withAttrs.Name != "新名字" {
		t.Fatalf("name changed by attrs update: %q", withAttrs.Name)
	}

	// 进度越界要被夹到 0-100。
	clamped, err := svc.Update(owner, created.ID, ProjectUpdate{Progress: intptr(180)})
	if err != nil {
		t.Fatal(err)
	}
	if clamped.Progress != 100 {
		t.Fatalf("progress = %d, want clamped to 100", clamped.Progress)
	}

	if _, err := svc.Create(owner, "   ", ""); !errors.Is(err, ErrValidation) {
		t.Fatalf("blank name error = %v, want ErrValidation", err)
	}
}

func strptr(s string) *string { return &s }

func boolptr(b bool) *bool { return &b }

// TestProjectsServicePinAndReorder 覆盖「固定 + 拖拽排序」：
// 列表顺序 = 置顶优先 + sort_order 升序；重排只改顺序位，不改固定状态。
func TestProjectsServicePinAndReorder(t *testing.T) {
	db := openProjectsSQLite(t)
	svc := NewProjectsService(db)
	owner := uuid.New()

	a, err := svc.Create(owner, "A", "")
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.Create(owner, "B", "")
	if err != nil {
		t.Fatal(err)
	}
	c, err := svc.Create(owner, "C", "")
	if err != nil {
		t.Fatal(err)
	}

	// 新建项目按创建顺序落到递增的顺序位上。
	rows, err := svc.List(owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 {
		t.Fatalf("list len = %d, want 3", len(rows))
	}
	if rows[0].ID != a.ID || rows[1].ID != b.ID || rows[2].ID != c.ID {
		t.Fatalf("list order = %v %v %v", rows[0].ID, rows[1].ID, rows[2].ID)
	}
	if rows[0].SortOrder != 0 || rows[1].SortOrder != 1 || rows[2].SortOrder != 2 {
		t.Fatalf("sort orders = %d %d %d", rows[0].SortOrder, rows[1].SortOrder, rows[2].SortOrder)
	}

	// 固定 C：列表里 C 排到最前，其余保持原顺序。
	if _, err := svc.Update(owner, c.ID, ProjectUpdate{Pinned: boolptr(true)}); err != nil {
		t.Fatal(err)
	}
	rows, _ = svc.List(owner)
	if rows[0].ID != c.ID || !rows[0].Pinned {
		t.Fatalf("pinned head = %v pinned=%v", rows[0].ID, rows[0].Pinned)
	}

	// 拖拽重排：A 提到 B 前面（置顶段与普通段各自按顺序位排）。
	if err := svc.Reorder(owner, []uuid.UUID{c.ID, a.ID, b.ID}); err != nil {
		t.Fatal(err)
	}
	rows, _ = svc.List(owner)
	if rows[0].ID != c.ID || rows[1].ID != a.ID || rows[2].ID != b.ID {
		t.Fatalf("after reorder = %v %v %v", rows[0].ID, rows[1].ID, rows[2].ID)
	}

	// 别人的项目 id 会被忽略，不报错也不改到别人的数据。
	other := uuid.New()
	if _, err := svc.Create(other, "别人的", ""); err != nil {
		t.Fatal(err)
	}
	if err := svc.Reorder(owner, []uuid.UUID{c.ID, a.ID, b.ID}); err != nil {
		t.Fatal(err)
	}
	otherRows, err := svc.List(other)
	if err != nil {
		t.Fatal(err)
	}
	if len(otherRows) != 1 || otherRows[0].SortOrder != 0 {
		t.Fatalf("other owner rows = %+v", otherRows)
	}

	// 取消固定后回到普通段，顺序位仍然生效。
	if _, err := svc.Update(owner, c.ID, ProjectUpdate{Pinned: boolptr(false)}); err != nil {
		t.Fatal(err)
	}
	rows, _ = svc.List(owner)
	if rows[0].ID != c.ID {
		t.Fatalf("unpinned head = %v", rows[0].ID)
	}
	if rows[0].Pinned {
		t.Fatalf("still pinned = %v", rows[0].Pinned)
	}
}
func intptr(i int) *int { return &i }

func TestProjectsServiceDeleteRemovesCanvases(t *testing.T) {
	db := openProjectsSQLite(t)
	projSvc := NewProjectsService(db)
	docSvc := NewDocumentsService(db)
	owner := uuid.New()

	project, err := projSvc.Create(owner, "项目 A", "")
	if err != nil {
		t.Fatal(err)
	}
	payload := json.RawMessage(`{"id":"canvas-a","type":"node-graph","schemaVersion":1}`)
	doc, err := docSvc.Create(owner, CreateDocumentInput{
		Title:      strptr("画布 A"),
		CanvasType: strptr("node-graph"),
		ProjectID:  &project.ID,
		Data:       payload,
	})
	if err != nil {
		t.Fatal(err)
	}
	if doc.ProjectID == nil || *doc.ProjectID != project.ID {
		t.Fatalf("doc project = %v", doc.ProjectID)
	}

	// 项目下的画布按项目过滤时能查到。
	rows, total, err := docSvc.List(owner, ListFilter{ProjectID: &project.ID})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || len(rows) != 1 || rows[0].ProjectID == nil || *rows[0].ProjectID != project.ID {
		t.Fatalf("project filter rows = %+v total = %d", rows, total)
	}

	if err := projSvc.Delete(owner, project.ID); err != nil {
		t.Fatal(err)
	}

	// 画布与项目同生共死：项目没了，画布也不能留在原地。
	var count int64
	if err := db.Unscoped().Model(&model.CanvasDocument{}).Where("id = ?", doc.ID).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("canvas rows left = %d", count)
	}
	var revisions int64
	if err := db.Model(&model.CanvasRevision{}).Where("document_id = ?", doc.ID).Count(&revisions).Error; err != nil {
		t.Fatal(err)
	}
	if revisions != 0 {
		t.Fatalf("revision rows left = %d", revisions)
	}

	// 重复删除返回「找不到」，而不是静默成功。
	if err := projSvc.Delete(owner, project.ID); !errors.Is(err, ErrProjectNotFound) {
		t.Fatalf("second delete error = %v, want ErrProjectNotFound", err)
	}
}

func TestProjectsServiceRefsReturnsReferenceGraph(t *testing.T) {
	db := openProjectsSQLite(t)
	projSvc := NewProjectsService(db)
	docSvc := NewDocumentsService(db)
	owner := uuid.New()

	project, err := projSvc.Create(owner, "项目 B", "")
	if err != nil {
		t.Fatal(err)
	}
	canvasB, err := docSvc.Create(owner, CreateDocumentInput{
		Title:      strptr("画布 B"),
		CanvasType: strptr("node-graph"),
		ProjectID:  &project.ID,
		Data:       json.RawMessage(`{"id":"canvas-b","type":"node-graph","schemaVersion":1,"nodes":[],"edges":[]}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	payload := json.RawMessage(`{"id":"canvas-c","type":"node-graph","schemaVersion":1,"nodes":[` +
		`{"id":"n1","type":"canvasRef","refCanvasId":"` + canvasB.ID.String() + `"},` +
		`{"id":"n2","type":"richtext","content":"hello"}],"edges":[]}`)
	canvasC, err := docSvc.Create(owner, CreateDocumentInput{
		Title:      strptr("画布 C"),
		CanvasType: strptr("node-graph"),
		ProjectID:  &project.ID,
		Data:       payload,
	})
	if err != nil {
		t.Fatal(err)
	}

	refs, err := projSvc.Refs(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	got := refs[canvasC.ID.String()]
	if len(got) != 1 || got[0] != canvasB.ID.String() {
		t.Fatalf("refs[%s] = %v", canvasC.ID, got)
	}
	if len(refs[canvasB.ID.String()]) != 0 {
		t.Fatalf("refs[%s] = %v, want empty", canvasB.ID, refs[canvasB.ID.String()])
	}
}

func TestProjectsServiceDeleteRemovesBaseData(t *testing.T) {
	db := openProjectsSQLite(t)
	svc := NewProjectsService(db)
	owner := uuid.New()

	project, err := svc.Create(owner, "多维表格空间", "")
	if err != nil {
		t.Fatal(err)
	}
	baseID := uuid.New()
	tableID := uuid.New()
	recordID := uuid.New()
	fieldID := uuid.New()
	viewID := uuid.New()
	if err := db.Create(&baseAppSQLite{ID: baseID, ProjectID: project.ID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseTableSQLite{ID: tableID, BaseID: baseID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseFieldSQLite{ID: fieldID, TableID: tableID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseRecordSQLite{ID: recordID, TableID: tableID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseRecordValueSQLite{ID: uuid.New(), RecordID: recordID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseViewSQLite{ID: viewID, TableID: tableID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseEventOutboxSQLite{ID: uuid.New(), ProjectID: project.ID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&baseUserGroupSQLite{ID: uuid.New(), ProjectID: project.ID}).Error; err != nil {
		t.Fatal(err)
	}

	if err := svc.Delete(owner, project.ID); err != nil {
		t.Fatal(err)
	}

	// 空间没了，多维表格的数据必须一起走，否则列表里会出现孤儿 Base。
	for _, tc := range []struct {
		name  string
		model any
		where string
		args  []any
	}{
		{"base_apps", &baseAppSQLite{}, "project_id = ?", []any{project.ID}},
		{"base_event_outboxes", &baseEventOutboxSQLite{}, "project_id = ?", []any{project.ID}},
		{"base_user_groups", &baseUserGroupSQLite{}, "project_id = ?", []any{project.ID}},
		{"base_tables", &baseTableSQLite{}, "base_id = ?", []any{baseID}},
		{"base_fields", &baseFieldSQLite{}, "table_id = ?", []any{tableID}},
		{"base_records", &baseRecordSQLite{}, "table_id = ?", []any{tableID}},
		{"base_record_values", &baseRecordValueSQLite{}, "record_id = ?", []any{recordID}},
		{"base_views", &baseViewSQLite{}, "table_id = ?", []any{tableID}},
	} {
		var n int64
		if err := db.Unscoped().Model(tc.model).Where(tc.where, tc.args...).Count(&n).Error; err != nil {
			t.Fatalf("%s count error: %v", tc.name, err)
		}
		if n != 0 {
			t.Fatalf("%s rows left = %d", tc.name, n)
		}
	}
}
