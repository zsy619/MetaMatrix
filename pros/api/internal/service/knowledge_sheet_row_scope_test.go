package service

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func sheetRowIDs(t *testing.T, raw []byte) []string {
	t.Helper()
	var obj struct {
		Rows []map[string]any `json:"rows"`
	}
	if err := json.Unmarshal(raw, &obj); err != nil {
		t.Fatalf("decode: %v %s", err, raw)
	}
	ids := []string{}
	for _, r := range obj.Rows {
		id, _ := r["id"].(string)
		ids = append(ids, id)
	}
	return ids
}

// 条 56：纯知识表 restricted 行对浏览者与公开分享隐藏，编辑者可见；保存不丢标记。
func TestPureSheetRowVisibilityScope(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	viewer := editorDoc(t, owner, project.ID, svc, SpaceRoleViewer)
	editor := editorDoc(t, owner, project.ID, svc, SpaceRoleEditor)
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "sheet", Title: "纯知识表"})
	if err != nil {
		t.Fatal(err)
	}
	payload := json.RawMessage(`{"fields":[{"id":"f1","name":"名称","type":"text"}],"rows":[{"id":"r1","cells":{"f1":"公开行"}},{"id":"r2","cells":{"f1":"受限行"}}],"views":[]}`)
	if _, err := svc.SaveNodeData(owner, project.ID, node.ID, "sheet", payload); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetSheetRowVisibility(owner, project.ID, node.ID, "r2", "restricted"); err != nil {
		t.Fatalf("set restricted: %v", err)
	}
	if _, err := svc.SetSheetRowVisibility(viewer, project.ID, node.ID, "r1", "restricted"); err == nil {
		t.Fatal("viewer must not set row visibility")
	}
	people := []struct {
		name string
		id   uuid.UUID
		want int
	}{{"owner", owner, 2}, {"editor", editor, 2}, {"viewer", viewer, 1}}
	for _, p := range people {
		row, err := svc.GetNodeData(p.id, project.ID, node.ID)
		if err != nil {
			t.Fatalf("%s get: %v", p.name, err)
		}
		ids := sheetRowIDs(t, row.Data)
		if len(ids) != p.want {
			t.Fatalf("%s rows = %v", p.name, ids)
		}
		if p.name == "viewer" && (ids[0] != "r1" || strings.Contains(string(row.Data), "受限行") || strings.Contains(string(row.Data), "rowVisibility")) {
			t.Fatalf("viewer leaked: %s", row.Data)
		}
		scoped, err := svc.GetNodeDataScoped(p.id, project.ID, node.ID)
		if err != nil || len(sheetRowIDs(t, scoped.Data)) != p.want {
			t.Fatalf("%s scoped rows wrong: %v", p.name, err)
		}
	}
	rebuilt := json.RawMessage(`{"fields":[{"id":"f1","name":"名称","type":"text"}],"rows":[{"id":"r1","cells":{"f1":"公开行改"}},{"id":"r2","cells":{"f1":"受限行"}}],"views":[]}`)
	if _, err := svc.SaveNodeData(editor, project.ID, node.ID, "sheet", rebuilt); err != nil {
		t.Fatal(err)
	}
	row, err := svc.GetNodeData(viewer, project.ID, node.ID)
	if err != nil {
		t.Fatal(err)
	}
	if ids := sheetRowIDs(t, row.Data); len(ids) != 1 || ids[0] != "r1" || !strings.Contains(string(row.Data), "公开行改") {
		t.Fatalf("after rebuild save viewer rows = %v %s", ids, row.Data)
	}
	share, err := svc.CreateShareForNode(owner, project.ID, node.ID, CreateShareInput{AllowCopy: true})
	if err != nil {
		t.Fatalf("share: %v", err)
	}
	shared, err := svc.ResolveShareWithPasswordClient(share.Token, "", nil, "t")
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if ids := sheetRowIDs(t, shared.Data); len(ids) != 1 || ids[0] != "r1" {
		t.Fatalf("public share rows = %v %s", ids, shared.Data)
	}
	if _, err := svc.SetSheetRowVisibility(owner, project.ID, node.ID, "r2", "space"); err != nil {
		t.Fatal(err)
	}
	row, _ = svc.GetNodeData(viewer, project.ID, node.ID)
	if ids := sheetRowIDs(t, row.Data); len(ids) != 2 {
		t.Fatalf("after unrestrict viewer rows = %v", ids)
	}
	if _, err := svc.SetSheetRowVisibility(owner, project.ID, node.ID, "nope", "restricted"); err == nil {
		t.Fatal("unknown row key must fail")
	}
}

func TestPureSheetRowVisibilityByIndexForRowsWithoutID(t *testing.T) {
	raw := []byte(`{"fields":[],"rows":[{"a":"x"},{"b":"secret","visibility":"restricted"}]}`)
	out, changed := filterPureSheetRows(raw)
	if !changed || strings.Contains(string(out), "secret") {
		t.Fatalf("filtered = %s", out)
	}
	legacy := []byte(`{"columns":["a"],"rows":[["x"]]}`)
	if _, changed := filterPureSheetRows(legacy); changed {
		t.Fatal("legacy rows without visibility must be unchanged")
	}
}


// 条 56：分享角色即使写成 edit，解析链路仍按公开访客过滤 restricted 行。
func TestPureSheetShareEditStillHidesRestricted(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "sheet", Title: "分享表"})
	if err != nil {
		t.Fatal(err)
	}
	payload := json.RawMessage(`{"fields":[{"id":"f1","name":"名称","type":"text"}],"rows":[{"id":"r1","cells":{"f1":"公开"}},{"id":"r2","cells":{"f1":"机密"}}],"views":[]}`)
	if _, err := svc.SaveNodeData(owner, project.ID, node.ID, "sheet", payload); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetSheetRowVisibility(owner, project.ID, node.ID, "r2", "restricted"); err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareForNode(owner, project.ID, node.ID, CreateShareInput{AllowCopy: true})
	if err != nil {
		t.Fatalf("share: %v", err)
	}
	// CreateShareForNode 对 sheet 会落成 view；这里强制写成 edit，验证交叉拒绝语义仍过滤。
	if err := db.Model(share).Update("role", "edit").Error; err != nil {
		t.Fatal(err)
	}
	share.Role = "edit"
	actor := SheetRowActorForShareRole(share.Role)
	if ok, _ := SheetRowAccessAllowed(actor, SheetRowActionSeeRestricted); ok {
		t.Fatal("share edit must not see restricted per matrix")
	}
	shared, err := svc.ResolveShareWithPasswordClient(share.Token, "", nil, "t")
	if err != nil {
		t.Fatal(err)
	}
	ids := sheetRowIDs(t, shared.Data)
	if len(ids) != 1 || ids[0] != "r1" || strings.Contains(string(shared.Data), "机密") {
		t.Fatalf("share edit leaked restricted: %v %s", ids, shared.Data)
	}
}
