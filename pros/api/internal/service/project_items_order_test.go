package service

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// nodeGraphType 是项目节点画布的类型标识。
var nodeGraphType = NodeGraphCanvasType

// createCanvasForOrder 造一条项目下的画布（node-graph），用于排序与固定测试。
func createCanvasForOrder(t *testing.T, svc *DocumentsService, ownerID, projectID uuid.UUID, title string) uuid.UUID {
	t.Helper()
	doc, err := svc.Create(ownerID, CreateDocumentInput{
		Title:      &title,
		CanvasType: &nodeGraphType,
		TemplateID: &nodeGraphType,
		ProjectID:  &projectID,
		Data:       json.RawMessage(`{"type":"node-graph","schemaVersion":1,"id":"t","nodes":[]}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	return doc.ID
}

// TestProjectItemsOrderAndPin 锁定「项目页两类条目」的排序与固定语义：
//
//   - 画布按「固定优先 → 手工顺序位」返回；
//   - 拖拽重排后顺序真的落库；
//   - 别人的画布 id 不影响排序；
//   - 知识库同样支持固定与重排。
func TestProjectItemsOrderAndPin(t *testing.T) {
	db := openDocumentsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	docs := NewDocumentsService(db)
	owner := uuid.New()
	other := uuid.New()
	projectID := uuid.New()

	first := createCanvasForOrder(t, docs, owner, projectID, "画布一")
	second := createCanvasForOrder(t, docs, owner, projectID, "画布二")
	third := createCanvasForOrder(t, docs, owner, projectID, "画布三")
	foreign := createCanvasForOrder(t, docs, other, projectID, "别人的画布")

	// 重排：把第三张拖到最前。
	if err := docs.ReorderProjectItems(owner, projectID, []uuid.UUID{third, first, second}); err != nil {
		t.Fatalf("重排失败: %v", err)
	}
	rows, _, err := docs.List(owner, ListFilter{ProjectID: &projectID, ProjectItemsOrder: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 {
		t.Fatalf("画布数 = %d，期望 3（别人的画布不该出现）", len(rows))
	}
	if rows[0].ID != third || rows[1].ID != first || rows[2].ID != second {
		t.Fatalf("重排后顺序不对: %v %v %v", rows[0].ID, rows[1].ID, rows[2].ID)
	}

	// 固定第二张：固定项必须排到最前。
	if err := docs.SetProjectItemPin(owner, second, true); err != nil {
		t.Fatalf("固定失败: %v", err)
	}
	rows, _, err = docs.List(owner, ListFilter{ProjectID: &projectID, ProjectItemsOrder: true})
	if err != nil {
		t.Fatal(err)
	}
	if rows[0].ID != second || !rows[0].Pinned {
		t.Fatalf("固定项应排最前: %+v", rows[0])
	}

	// 别人的画布不能被固定。
	if err := docs.SetProjectItemPin(owner, foreign, true); err != ErrDocumentNotFound {
		t.Fatalf("固定他人画布的错误 = %v，期望 ErrDocumentNotFound", err)
	}

	// 别人的 id 混进重排列表时直接跳过，不报错、不影响自己的顺序。
	if err := docs.ReorderProjectItems(owner, projectID, []uuid.UUID{foreign, second, first, third}); err != nil {
		t.Fatalf("混入他人 id 重排失败: %v", err)
	}
	rows, _, err = docs.List(owner, ListFilter{ProjectID: &projectID, ProjectItemsOrder: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 || rows[0].ID != second {
		t.Fatalf("混入他人 id 后顺序不对: %+v", rows)
	}

	// 新建画布接在末尾，不能带着 sort_order = 0 挤到最前面。
	fresh := createCanvasForOrder(t, docs, owner, projectID, "新建的画布")
	rows, _, err = docs.List(owner, ListFilter{ProjectID: &projectID, ProjectItemsOrder: true})
	if err != nil {
		t.Fatal(err)
	}
	if rows[len(rows)-1].ID != fresh {
		t.Fatalf("新建画布应排在最后: %+v", rows)
	}
}

// TestKnowledgeSpacesOrderAndPin 覆盖知识库分区的固定与重排。
func TestKnowledgeSpacesOrderAndPin(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "排序项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)

	a, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "A"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "B"})
	if err != nil {
		t.Fatal(err)
	}

	// 重排：B 提到最前。
	if err := svc.ReorderSpaces(owner, project.ID, []uuid.UUID{b.ID, a.ID}); err != nil {
		t.Fatalf("知识库重排失败: %v", err)
	}
	spaces, err := svc.ListSpaces(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(spaces) != 2 || spaces[0].ID != b.ID {
		t.Fatalf("知识库重排后顺序不对: %+v", spaces)
	}

	// 固定 A：固定项排最前。
	fixed := true
	if _, err := svc.UpdateSpace(owner, project.ID, a.ID, KnowledgeSpaceInput{Pinned: &fixed}); err != nil {
		t.Fatalf("固定知识库失败: %v", err)
	}
	spaces, err = svc.ListSpaces(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if spaces[0].ID != a.ID || !spaces[0].Pinned {
		t.Fatalf("固定的知识库应排最前: %+v", spaces[0])
	}
}

var _ = gorm.ErrRecordNotFound
