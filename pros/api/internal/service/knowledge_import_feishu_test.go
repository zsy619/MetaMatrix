package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"metamatrix/api/internal/media"
	"metamatrix/api/internal/model"
)

// fakeFeishu 起一个假的飞书开放平台服务：知识空间两层 + 一篇文档。

// feishuUnsupportedOrDegraded：mindnote/slides 要么明确失败（错误含类型名），要么降级成附件（Note 含类型名且有 NodeID）。
func feishuUnsupportedOrDegraded(item FeishuImportResult, objType string) bool {
	if item.Error != "" {
		return strings.Contains(item.Error, objType) && item.NodeID == ""
	}
	return item.NodeID != "" && strings.Contains(item.Note, objType)
}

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

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil, nil)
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
		[]string{"https://x.feishu.cn/docx/d1", "https://x.feishu.cn/docx/d2"}, nil, nil)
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

	local, err := svc.ImportFile(owner, project.ID, &parent.ID, nil, "本地.md", []byte("# 本地标题\n\n一段正文\n"))
	if err != nil {
		t.Fatalf("import file: %v", err)
	}
	if local.NodeType != "doc" || local.DocumentID == nil || local.ParentID == nil || *local.ParentID != parent.ID {
		t.Fatalf("local node = %+v", local)
	}

	results, err := svc.ImportFeishuDocs(context.Background(), owner, project.ID,
		[]string{"https://x.feishu.cn/docx/d1"}, &parent.ID, nil)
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

func fakeFeishuLibrary(t *testing.T, opts feishuLibraryOpts) *httptest.Server {
	t.Helper()
	if opts.spaceItems == nil {
		opts.spaceItems = map[string][]map[string]any{
			"": {
				{"node_token": "n-doc", "obj_token": "d1", "obj_type": "docx", "title": "说明文档"},
				{"node_token": "n-file", "obj_token": "file-ok", "obj_type": "file", "title": "合同"},
				{"node_token": "n-sheet", "obj_token": "sht-ok", "obj_type": "sheet", "title": "预算表"},
				{"node_token": "n-bitable", "obj_token": "bit-ok", "obj_type": "bitable", "title": "客户表"},
				{"node_token": "n-mind", "obj_token": "mind-1", "obj_type": "mindnote", "title": "思维导图"},
			},
		}
	}
	failFile := opts.failFileToken
	if failFile == "" {
		failFile = "file-deny"
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "tenant_access_token"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"tenant_access_token": "t-123", "expire": 7200},
			})
		case strings.Contains(r.URL.Path, "/wiki/v2/spaces/"):
			parent := r.URL.Query().Get("parent_node_token")
			items := opts.spaceItems[parent]
			if items == nil {
				items = []map[string]any{}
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
		case strings.HasSuffix(r.URL.Path, "/files/"+failFile+"/download"):
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"code":1069902,"msg":"no permission"}`))
		case strings.Contains(r.URL.Path, "/drive/v1/files/") && strings.HasSuffix(r.URL.Path, "/download"):
			w.Header().Set("Content-Disposition", `attachment; filename="contract.pdf"`)
			w.Header().Set("Content-Type", "application/pdf")
			_, _ = w.Write([]byte("%PDF-fake-content"))
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/export_tasks"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"ticket": "tick-1"},
			})
		case r.Method == http.MethodGet && strings.Contains(r.URL.Path, "/export_tasks/") && !strings.Contains(r.URL.Path, "/file/"):
			token := r.URL.Query().Get("token")
			name := "预算表.xlsx"
			if token == "bit-ok" {
				name = "客户表.xlsx"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"result": map[string]any{
					"job_status": 0,
					"file_token": "exp-" + token,
					"file_name":  name,
				}},
			})
		case strings.Contains(r.URL.Path, "/export_tasks/file/") && strings.HasSuffix(r.URL.Path, "/download"):
			w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
			// 上传侧会校验文件头（xlsx 是 zip 容器），夹具必须带真 zip 签名。
			_, _ = w.Write(append([]byte("PK\x03\x04"), []byte("xlsx-bytes-"+r.URL.Path)...))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(r.URL.Path))
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

type feishuLibraryOpts struct {
	spaceItems    map[string][]map[string]any
	failFileToken string
}

func attachTestFeishuLibrary(t *testing.T, svc *KnowledgeService, srv *httptest.Server) {
	t.Helper()
	if err := svc.db.AutoMigrate(&model.MediaCategory{}, &model.MediaAsset{}, &model.MediaReference{}); err != nil {
		t.Fatal(err)
	}
	lib := &media.Service{
		Store:   media.NewGormStore(svc.db),
		Root:    t.TempDir(),
		Secret:  "test-sign-secret",
		SyncNow: true,
	}
	svc.SetMediaLibrary(lib)
	svc.ConfigureFeishu("app-id", "app-secret", "", srv.URL)
	svc.feishuPollWait = 1
}

func readAttachmentFiles(t *testing.T, svc *KnowledgeService, nodeID interface{}) []struct {
	Path string `json:"path"`
	Name string `json:"name"`
} {
	t.Helper()
	var row knowledgeNodeDataSQLite
	if err := svc.db.Where("node_id = ?", nodeID).First(&row).Error; err != nil {
		t.Fatalf("node data: %v", err)
	}
	var payload struct {
		Files []struct {
			Path string `json:"path"`
			Name string `json:"name"`
		} `json:"files"`
	}
	if err := json.Unmarshal(row.Data, &payload); err != nil {
		t.Fatal(err)
	}
	return payload.Files
}

func TestImportFeishuSpaceFileNodesEnterPersonalLibrary(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishuLibrary(t, feishuLibraryOpts{})
	attachTestFeishuLibrary(t, svc, srv)

	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "资料"})
	if err != nil {
		t.Fatal(err)
	}

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", &parent.ID, nil)
	if err != nil {
		t.Fatalf("import space: %v", err)
	}

	byTitle := map[string]FeishuImportResult{}
	for _, item := range results {
		byTitle[item.Title] = item
	}
	for _, title := range []string{"合同", "预算表", "客户表"} {
		item, ok := byTitle[title]
		if !ok || item.Error != "" || item.NodeID == "" || item.Note != feishuLibrarySavedNote {
			t.Fatalf("%s result = %+v", title, item)
		}
	}
	if item := byTitle["思维导图"]; !feishuUnsupportedOrDegraded(item, "mindnote") {
		t.Fatalf("unsupported mindnote should error or degrade to attachment: %+v", item)
	}
	if item := byTitle["说明文档"]; item.Error != "" || item.NodeID == "" {
		t.Fatalf("docx should still import: %+v", item)
	}

	for _, title := range []string{"合同", "预算表", "客户表"} {
		item := byTitle[title]
		var node model.KnowledgeNode
		if err := svc.db.Where("id = ?", item.NodeID).First(&node).Error; err != nil {
			t.Fatalf("%s node: %v", title, err)
		}
		if node.NodeType != "attachment" {
			t.Fatalf("%s nodeType = %q, want attachment", title, node.NodeType)
		}
		if node.ParentID == nil || *node.ParentID != parent.ID {
			t.Fatalf("%s parent = %v, want %s", title, node.ParentID, parent.ID)
		}
		files := readAttachmentFiles(t, svc, node.ID)
		if len(files) != 1 || files[0].Path == "" || !strings.HasPrefix(files[0].Path, "/media/") {
			t.Fatalf("%s files = %+v", title, files)
		}
		asset, err := svc.requireOwnedMediaAsset(owner, files[0].Path)
		if err != nil {
			t.Fatalf("%s media asset: %v", title, err)
		}
		var refs int64
		if err := svc.db.Model(&model.MediaReference{}).
			Where("asset_id = ? AND ref_type = ? AND ref_id = ?", asset.ID, kbNodeMediaRefType, node.ID.String()).
			Count(&refs).Error; err != nil {
			t.Fatal(err)
		}
		if refs != 1 {
			t.Fatalf("%s media references = %d, want 1", title, refs)
		}
	}
}

func TestImportFeishuSpaceFileNodeDeleteKeepsPersonalLibraryAsset(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishuLibrary(t, feishuLibraryOpts{
		spaceItems: map[string][]map[string]any{
			"": {{"node_token": "n-file", "obj_token": "file-ok", "obj_type": "file", "title": "合同"}},
		},
	})
	attachTestFeishuLibrary(t, svc, srv)

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil, nil)
	if err != nil || len(results) != 1 || results[0].Error != "" {
		t.Fatalf("import = %+v err=%v", results, err)
	}
	var node model.KnowledgeNode
	if err := svc.db.Where("id = ?", results[0].NodeID).First(&node).Error; err != nil {
		t.Fatal(err)
	}
	files := readAttachmentFiles(t, svc, node.ID)
	if len(files) != 1 {
		t.Fatalf("files = %+v", files)
	}
	asset, err := svc.requireOwnedMediaAsset(owner, files[0].Path)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(owner, project.ID, node.ID); err != nil {
		t.Fatalf("delete: %v", err)
	}
	var gone model.KnowledgeNode
	if err := svc.db.Where("id = ?", node.ID).First(&gone).Error; err == nil {
		t.Fatal("expected tree node to be deleted")
	}
	var kept model.MediaAsset
	if err := svc.db.Where("id = ? AND user_id = ?", asset.ID, owner).First(&kept).Error; err != nil {
		t.Fatalf("personal library asset missing after node delete: %v", err)
	}
}

func TestImportFeishuSpaceDownloadFailureAndUnsupportedAreErrors(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishuLibrary(t, feishuLibraryOpts{
		failFileToken: "file-deny",
		spaceItems: map[string][]map[string]any{
			"": {
				{"node_token": "n-ok", "obj_token": "file-ok", "obj_type": "file", "title": "可下载"},
				{"node_token": "n-deny", "obj_token": "file-deny", "obj_type": "file", "title": "无权限文件"},
				{"node_token": "n-mind", "obj_token": "mind-1", "obj_type": "mindnote", "title": "思维导图"},
			},
		},
	})
	attachTestFeishuLibrary(t, svc, srv)

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil, nil)
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("results = %+v", results)
	}
	var ok, denied, unsupported *FeishuImportResult
	for i := range results {
		switch results[i].Title {
		case "可下载":
			ok = &results[i]
		case "无权限文件":
			denied = &results[i]
		case "思维导图":
			unsupported = &results[i]
		}
	}
	if ok == nil || ok.Error != "" || ok.NodeID == "" || ok.Note != feishuLibrarySavedNote {
		t.Fatalf("successful file = %+v", ok)
	}
	if denied == nil || denied.Error == "" || denied.NodeID != "" {
		t.Fatalf("denied file should fail visibly: %+v", denied)
	}
	if unsupported == nil || !feishuUnsupportedOrDegraded(*unsupported, "mindnote") {
		t.Fatalf("unsupported should error or degrade to attachment: %+v", unsupported)
	}
}

func TestImportFeishuSpaceFileWithoutMediaLibraryFailsExplicitly(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishuLibrary(t, feishuLibraryOpts{
		spaceItems: map[string][]map[string]any{
			"": {{"node_token": "n-file", "obj_token": "file-ok", "obj_type": "file", "title": "合同"}},
		},
	})
	svc.ConfigureFeishu("app-id", "app-secret", "", srv.URL)

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil, nil)
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if len(results) != 1 || !strings.Contains(results[0].Error, "个人附件库尚未就绪") || results[0].NodeID != "" {
		t.Fatalf("want explicit library error, got %+v", results)
	}
}

func TestImportFeishuSpaceFileWithoutSelectionGoesToRoot(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	srv := fakeFeishuLibrary(t, feishuLibraryOpts{
		spaceItems: map[string][]map[string]any{
			"": {{"node_token": "n-file", "obj_token": "file-ok", "obj_type": "file", "title": "合同"}},
		},
	})
	attachTestFeishuLibrary(t, svc, srv)

	results, err := svc.ImportFeishuSpace(context.Background(), owner, project.ID, "spc123", nil, nil)
	if err != nil || len(results) != 1 || results[0].NodeID == "" {
		t.Fatalf("import = %+v err=%v", results, err)
	}
	var node model.KnowledgeNode
	if err := svc.db.Where("id = ?", results[0].NodeID).First(&node).Error; err != nil {
		t.Fatal(err)
	}
	if node.ParentID != nil {
		t.Fatalf("want root parent, got %v", node.ParentID)
	}
}
