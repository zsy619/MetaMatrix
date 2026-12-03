package service

import (
	"encoding/json"
	"strings"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 文件链接节点：文件必须已在个人附件库；节点不建文档，文件信息写进节点数据。
func TestImportMediaNodeRequiresPersonalLibrary(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	_, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		Title:    "shot.png",
		Path:     "/media/" + uuid.NewString(),
		Filename: "shot.png",
		Size:     12,
		MimeType: "image/png",
	})
	if err == nil || !strings.Contains(err.Error(), "个人附件库") {
		t.Fatalf("want validation that file is in personal library, got %v", err)
	}
}

func TestImportMediaNodeCreatesLinkNodeWithoutDocument(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "资料"})
	if err != nil {
		t.Fatal(err)
	}
	asset := insertTestMediaAsset(t, svc, owner, "shot.png")
	asset.MimeType = "image/png"
	if err := svc.db.Save(asset).Error; err != nil {
		t.Fatal(err)
	}
	path := "/media/" + asset.ID.String()
	node, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		ParentID: &parent.ID,
		Title:    "截图",
		Path:     path,
		Filename: "shot.png",
		Size:     12,
		MimeType: "image/png",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if node.NodeType != "attachment" {
		t.Fatalf("nodeType = %q, want attachment", node.NodeType)
	}
	if node.DocumentID != nil {
		t.Fatalf("documentId = %v, want nil (文件节点不建文档)", node.DocumentID)
	}
	if node.ParentID == nil || *node.ParentID != parent.ID {
		t.Fatalf("parent = %v, want %s", node.ParentID, parent.ID)
	}
	if node.Icon != "🖼️" {
		t.Fatalf("icon = %q, want 图片图标", node.Icon)
	}

	row, err := svc.GetNodeData(owner, project.ID, node.ID)
	if err != nil {
		t.Fatalf("node data: %v", err)
	}
	if row.Kind != "attachment" {
		t.Fatalf("kind = %q, want attachment", row.Kind)
	}
	var payload struct {
		Files []struct {
			Path string `json:"path"`
			Name string `json:"name"`
			Size int64  `json:"size"`
			Mime string `json:"mime"`
		} `json:"files"`
	}
	if err := json.Unmarshal(row.Data, &payload); err != nil {
		t.Fatalf("unmarshal node data: %v", err)
	}
	if len(payload.Files) != 1 || payload.Files[0].Path != path || payload.Files[0].Name != "shot.png" {
		t.Fatalf("files = %+v, want one entry pointing at %s", payload.Files, path)
	}

	var refs int64
	if err := svc.db.Model(&model.MediaReference{}).
		Where("asset_id = ? AND ref_type = ? AND ref_id = ?", asset.ID, kbNodeMediaRefType, node.ID.String()).
		Count(&refs).Error; err != nil {
		t.Fatal(err)
	}
	if refs != 1 {
		t.Fatalf("media references = %d, want 1", refs)
	}
}

// 删除左侧节点只拆引用关系，个人附件库里的原件必须还在。
func TestImportMediaNodeKeepsAssetAfterNodeDeleted(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	asset := insertTestMediaAsset(t, svc, owner, "scan.pdf")
	path := "/media/" + asset.ID.String()
	node, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		Title:    "扫描件",
		Path:     path,
		Filename: "scan.pdf",
		Size:     12,
		MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if err := svc.Delete(owner, project.ID, node.ID); err != nil {
		t.Fatalf("delete: %v", err)
	}
	var count int64
	if err := svc.db.Model(&model.MediaAsset{}).Where("id = ?", asset.ID).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("media asset count = %d, want 1 (删除节点不删附件)", count)
	}
}
