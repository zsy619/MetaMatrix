package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"metamatrix/api/internal/model"
)

// fakeFeishu 起一个假的飞书开放平台服务：知识空间两层 + 一篇文档。
func fakeFeishu(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "tenant_access_token"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"tenant_access_token": "t-123", "expire": 7200},
			})
		case strings.Contains(r.URL.Path, "/wiki/v2/spaces/"):
			items := []map[string]any{}
			switch r.URL.Query().Get("parent_node_token") {
			case "":
				items = append(items,
					map[string]any{"node_token": "n1", "obj_token": "d1", "obj_type": "docx", "title": "根文档"},
					map[string]any{"node_token": "n2", "obj_token": "", "obj_type": "folder", "title": "子目录", "has_child": true},
				)
			case "n2":
				items = append(items,
					map[string]any{"node_token": "n3", "obj_token": "d3", "obj_type": "docx", "title": "目录里的文档"},
				)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"items": items, "has_more": false},
			})
		case strings.Contains(r.URL.Path, "/docx/v1/documents/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"content": "# 飞书标题\n\n正文一段"},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestImportFeishuSpaceKeepsHierarchy(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishu(t)
	svc.ConfigureFeishu("app-id", "app-secret", "", srv.URL)

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil)
	if err != nil {
		t.Fatalf("import space failed: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %d (%+v)", len(results), results)
	}
	// 目录节点建成文件夹
	var folder *FeishuImportResult
	for i := range results {
		if results[i].Note == "已建成文件夹" {
			folder = &results[i]
		}
	}
	if folder == nil {
		t.Fatalf("expected a folder result: %+v", results)
	}
	// 目录里的文档挂在文件夹下
	nodes, err := svc.Tree(owner, project.ID)
	if err != nil {
		t.Fatalf("list nodes failed: %v", err)
	}
	childOfFolder := 0
	for _, node := range nodes {
		if node.ParentID != nil && node.ParentID.String() == folder.NodeID {
			childOfFolder++
		}
	}
	if childOfFolder != 1 {
		t.Fatalf("expected 1 child under folder, got %d (%+v)", childOfFolder, nodes)
	}
}

func TestImportFeishuDocsBatch(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishu(t)
	svc.ConfigureFeishu("app-id", "app-secret", "", srv.URL)

	results, err := svc.ImportFeishuDocs(context.Background(), owner, project.ID,
		[]string{"https://x.feishu.cn/docx/d1", "https://x.feishu.cn/docx/d2"}, nil)
	if err != nil {
		t.Fatalf("import docs failed: %v", err)
	}
	if len(results) != 2 {
		t.Fatalf("expected 2 results, got %d", len(results))
	}
	for _, item := range results {
		if item.Error != "" || item.NodeID == "" {
			t.Fatalf("unexpected result: %+v", item)
		}
	}
}

func TestParseFeishuSpaceToken(t *testing.T) {
	if got := ParseFeishuSpaceToken("https://x.feishu.cn/wiki/spcAbc123?from=space"); got != "spcAbc123" {
		t.Fatalf("unexpected space token: %q", got)
	}
	if got := ParseFeishuSpaceToken("spcRaw"); got != "spcRaw" {
		t.Fatalf("unexpected raw space token: %q", got)
	}
	if got := ParseFeishuSpaceToken("https://x.feishu.cn/docx/d1"); got != "" {
		t.Fatalf("doc link should not parse as space: %q", got)
	}
}

func TestImportFileAndFeishuDocsShareParentAndCreatePath(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishu(t)
	svc.ConfigureFeishu("app-id", "app-secret", "", srv.URL)

	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "资料"})
	if err != nil {
		t.Fatal(err)
	}

	local, err := svc.ImportFile(owner, project.ID, &parent.ID, "本地.md", []byte("# 本地标题\n\n一段正文\n"))
	if err != nil {
		t.Fatalf("import file: %v", err)
	}
	if local.NodeType != "doc" || local.DocumentID == nil || local.ParentID == nil || *local.ParentID != parent.ID {
		t.Fatalf("local node = %+v", local)
	}

	results, err := svc.ImportFeishuDocs(context.Background(), owner, project.ID,
		[]string{"https://x.feishu.cn/docx/d1"}, &parent.ID)
	if err != nil {
		t.Fatalf("import feishu: %v", err)
	}
	if len(results) != 1 || results[0].Error != "" || results[0].NodeID == "" {
		t.Fatalf("feishu results = %+v", results)
	}

	nodes, err := svc.Tree(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	var feishuNode *model.KnowledgeNode
	for i := range nodes {
		if nodes[i].ID.String() == results[0].NodeID {
			feishuNode = &nodes[i]
			break
		}
	}
	if feishuNode == nil {
		t.Fatalf("feishu node missing: %+v", nodes)
	}
	if feishuNode.NodeType != "doc" || feishuNode.DocumentID == nil {
		t.Fatalf("feishu node = %+v", feishuNode)
	}
	if feishuNode.ParentID == nil || *feishuNode.ParentID != parent.ID {
		t.Fatalf("feishu parent = %v, want %s", feishuNode.ParentID, parent.ID)
	}
}
