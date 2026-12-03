package service

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

func openKnowledgeAttachmentSQLite(t *testing.T) (*KnowledgeService, uuid.UUID, *model.Project) {
	t.Helper()
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&model.MediaAsset{}, &model.MediaReference{}); err != nil {
		t.Fatal(err)
	}
	return svc, owner, project
}

func insertTestMediaAsset(t *testing.T, svc *KnowledgeService, owner uuid.UUID, name string) *model.MediaAsset {
	t.Helper()
	sum := sha256.Sum256([]byte(name + owner.String()))
	asset := &model.MediaAsset{
		ID:               uuid.New(),
		UserID:           owner,
		MediaType:        "file",
		OriginalName:     name,
		StoragePath:      "users/" + owner.String() + "/" + name,
		StorageDisk:      "local",
		MimeType:         "application/pdf",
		SizeBytes:        12,
		SHA256:           hex.EncodeToString(sum[:]),
		FeishuSyncStatus: "not_configured",
		Status:           "ready",
		CreatedAt:        time.Now().UTC(),
	}
	if err := svc.db.Create(asset).Error; err != nil {
		t.Fatal(err)
	}
	return asset
}

func TestImportAttachmentRequiresPersonalLibrary(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	_, err := svc.ImportAttachment(owner, project.ID, nil, nil, AttachmentInput{
		Title:    "scan.pdf",
		Path:     "/media/" + uuid.NewString(),
		Filename: "scan.pdf",
		Size:     12,
		MimeType: "application/pdf",
	})
	if err == nil || !strings.Contains(err.Error(), "个人附件库") {
		t.Fatalf("want validation that file is in personal library, got %v", err)
	}
}

func TestImportAttachmentCreatesFileNodeUnderSelectedParent(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "资料"})
	if err != nil {
		t.Fatal(err)
	}
	asset := insertTestMediaAsset(t, svc, owner, "scan.pdf")
	path := "/media/" + asset.ID.String()
	node, err := svc.ImportAttachment(owner, project.ID, &parent.ID, nil, AttachmentInput{
		Title:    "扫描件",
		Path:     path,
		Filename: "scan.pdf",
		Size:     12,
		MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if node.NodeType != "attachment" {
		t.Fatalf("nodeType = %q, want attachment", node.NodeType)
	}
	if node.ParentID == nil || *node.ParentID != parent.ID {
		t.Fatalf("parent = %v, want %s", node.ParentID, parent.ID)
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

func TestDeleteFileDisplayNodeKeepsPersonalLibraryAsset(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	asset := insertTestMediaAsset(t, svc, owner, "keep.pdf")
	node, err := svc.ImportAttachment(owner, project.ID, nil, nil, AttachmentInput{
		Title:    "keep.pdf",
		Path:     "/media/" + asset.ID.String(),
		Filename: "keep.pdf",
		Size:     12,
		MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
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
	var refs int64
	if err := svc.db.Model(&model.MediaReference{}).Where("asset_id = ?", asset.ID).Count(&refs).Error; err != nil {
		t.Fatal(err)
	}
	if refs != 0 {
		t.Fatalf("dangling media references = %d, want 0", refs)
	}
}

func TestPurgeFileDisplayNodeKeepsPersonalLibraryAsset(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	asset := insertTestMediaAsset(t, svc, owner, "purge.pdf")
	node, err := svc.ImportAttachment(owner, project.ID, nil, nil, AttachmentInput{
		Title:    "purge.pdf",
		Path:     "/media/" + asset.ID.String(),
		Filename: "purge.pdf",
		Size:     12,
		MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if _, err := svc.UpdateNodeMeta(owner, project.ID, node.ID, NodeMetaInput{Trashed: boolPtr(true)}); err != nil {
		t.Fatalf("trash: %v", err)
	}
	if err := svc.PurgeNode(owner, project.ID, node.ID); err != nil {
		t.Fatalf("purge: %v", err)
	}
	var gone model.KnowledgeNode
	if err := svc.db.Unscoped().Where("id = ?", node.ID).First(&gone).Error; err == nil {
		t.Fatal("expected purged node to be gone")
	}
	var kept model.MediaAsset
	if err := svc.db.Where("id = ? AND user_id = ?", asset.ID, owner).First(&kept).Error; err != nil {
		t.Fatalf("personal library asset missing after purge: %v", err)
	}
}

func TestImportAttachmentWithoutSelectionGoesToRoot(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	asset := insertTestMediaAsset(t, svc, owner, "root.pdf")
	node, err := svc.ImportAttachment(owner, project.ID, nil, nil, AttachmentInput{
		Title:    "root.pdf",
		Path:     "/media/" + asset.ID.String(),
		Filename: "root.pdf",
	})
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if node.ParentID != nil {
		t.Fatalf("parent = %v, want root", node.ParentID)
	}
}
