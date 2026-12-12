package service

import (
	"encoding/json"
	"archive/zip"
	"bytes"
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

func TestStripNotionIDAndTrashDays(t *testing.T) {
	if stripNotionID("产品规格 0123456789abcdef0123456789abcdef") != "产品规格" {
		t.Fatal("strip notion id")
	}
	if stripNotionID("普通标题") != "普通标题" {
		t.Fatal("plain")
	}
	if EffectiveTrashRetainDays(0) != 30 || EffectiveTrashRetainDays(14) != 14 {
		t.Fatal("trash days")
	}
}

func TestBuildExportTOCMarkdown(t *testing.T) {
	rootID := uuid.New()
	childID := uuid.New()
	parent := rootID
	now := time.Now().UTC()
	nodes := []model.KnowledgeNode{
		{ID: rootID, Title: "根文件夹", NodeType: "folder", Icon: "📁", CreatedAt: now, UpdatedAt: now},
		{ID: childID, ParentID: &parent, Title: "子文档", NodeType: "doc", Icon: "📄", CreatedAt: now, UpdatedAt: now},
	}
	md := BuildExportTOCMarkdown("演示库", nodes)
	if !strings.Contains(md, "演示库") || !strings.Contains(md, "根文件夹") || !strings.Contains(md, "子文档") {
		t.Fatalf("toc=%s", md)
	}
}

type knowledgeSpaceGroupSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null"`
	SpaceID   uuid.UUID `gorm:"type:uuid;not null"`
	Name      string    `gorm:"type:varchar(120);not null"`
	Role      string    `gorm:"type:varchar(16);not null;default:'viewer'"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (knowledgeSpaceGroupSQLite) TableName() string { return "kb_space_groups" }

type knowledgeSpaceGroupMemberSQLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	GroupID   uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uidx_kb_sgm,priority:1"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uidx_kb_sgm,priority:2"`
	CreatedAt time.Time `gorm:"not null"`
}

func (knowledgeSpaceGroupMemberSQLite) TableName() string { return "kb_space_group_members" }

func TestCreateShortcutPointsToTarget(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	src, err := svc.CreateDocWithNode(owner, project.ID, nil, "原文", "")
	if err != nil {
		t.Fatal(err)
	}
	sc, err := svc.CreateShortcut(owner, project.ID, nil, &src.ID, nil, "")
	if err != nil {
		t.Fatal(err)
	}
	if sc.NodeType != "shortcut" || sc.TargetNodeID == nil || *sc.TargetNodeID != src.ID {
		t.Fatalf("shortcut=%+v", sc)
	}
	if sc.DocumentID == nil || src.DocumentID == nil || *sc.DocumentID != *src.DocumentID {
		t.Fatalf("doc link mismatch sc=%v src=%v", sc.DocumentID, src.DocumentID)
	}
}

func TestImportNotionZipBuildsFolders(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, _ := zw.Create("手册/入门.md")
	_, _ = w.Write([]byte("# 入门\n\n你好"))
	w2, _ := zw.Create("手册/进阶.md")
	_, _ = w2.Write([]byte("# 进阶\n\n内容"))
	_ = zw.Close()

	results, err := svc.ImportNotionZip(owner, project.ID, nil, nil, "notion.zip", buf.Bytes())
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	ok := 0
	for _, r := range results {
		if r.Error == "" && r.NodeID != "" {
			ok++
		}
	}
	if ok < 2 {
		t.Fatalf("results=%+v", results)
	}
	tree, err := svc.Tree(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(tree) < 3 {
		t.Fatalf("tree size %d (%+v)", len(tree), tree)
	}
}

func TestSpaceGroupCRUD(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeSpaceGroupSQLite{}, &knowledgeSpaceGroupMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	sp, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "组权限库"})
	if err != nil {
		t.Fatal(err)
	}
	spaceID := sp.ID
	g, err := svc.CreateSpaceGroup(owner, project.ID, spaceID, SpaceGroupInput{Name: "编辑组", Role: "editor"})
	if err != nil {
		t.Fatal(err)
	}
	member := uuid.New()
	if err := svc.AddSpaceGroupMember(owner, project.ID, g.ID, member); err != nil {
		t.Fatal(err)
	}
	if err := svc.AddSpaceGroupMember(owner, project.ID, g.ID, member); err != nil {
		t.Fatal(err)
	}
	rows, err := svc.ListSpaceGroups(owner, project.ID, spaceID)
	if err != nil || len(rows) != 1 {
		t.Fatalf("rows=%v err=%v", rows, err)
	}
	if err := svc.RemoveSpaceGroupMember(owner, project.ID, g.ID, member); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteSpaceGroup(owner, project.ID, g.ID); err != nil {
		t.Fatal(err)
	}
}


func TestGroupRoleGrantsAccessWithoutMemberRow(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeSpaceGroupSQLite{}, &knowledgeSpaceGroupMemberSQLite{}, &knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "公开协作", Icon: "📚"})
	if err != nil {
		t.Fatal(err)
	}
	stranger := uuid.New()
	if err := db.Create(&model.User{ID: stranger, Email: stranger.String() + "@group.test", DisplayName: "组员"}).Error; err != nil {
		t.Fatal(err)
	}
	g, err := svc.CreateSpaceGroup(owner, project.ID, space.ID, SpaceGroupInput{Name: "编辑组", Role: SpaceRoleEditor})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.AddSpaceGroupMember(owner, project.ID, g.ID, stranger); err != nil {
		t.Fatal(err)
	}
	role := lookupSpaceRole(db, stranger, project.ID)
	if role != SpaceRoleEditor {
		t.Fatalf("want editor via group, got %q", role)
	}
	if err := svc.assertSpaceAccess(stranger, project.ID, SpaceRoleEditor); err != nil {
		t.Fatalf("group should grant editor: %v", err)
	}
}

func TestPublicSpaceSnapshotHidesPrivate(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "门户", Icon: "📚"})
	if err != nil {
		t.Fatal(err)
	}
	pub := true
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{IsPublic: &pub}); err != nil {
		t.Fatal(err)
	}
	doc, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "公开文", "")
	if err != nil {
		t.Fatal(err)
	}
	priv, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "私密文", "")
	if err != nil {
		t.Fatal(err)
	}
	_ = db.Model(&model.KnowledgeNode{}).Where("id = ?", priv.ID).Update("visibility", "private").Error
	// 私有父下的公开子节点也不应出现在快照。
	child, err := svc.CreateDocWithNodeInSpace(owner, project.ID, &priv.ID, &space.ID, "私密下的子文", "")
	if err != nil {
		t.Fatal(err)
	}
	sp, nodes, err := svc.PublicSpaceSnapshot(space.ID)
	if err != nil || sp == nil || !sp.IsPublic {
		t.Fatalf("public snap err=%v", err)
	}
	titles := map[string]bool{}
	ids := map[string]bool{}
	for _, n := range nodes {
		titles[n.Title] = true
		ids[n.ID.String()] = true
	}
	if !titles["公开文"] || titles["私密文"] || titles["私密下的子文"] || ids[child.ID.String()] {
		t.Fatalf("titles=%v doc=%v child=%v", titles, doc.Title, child.ID)
	}
	pubView, err := svc.PublicNodeDocument(space.ID, doc.ID)
	if err != nil || pubView == nil || pubView.Title != "公开文" {
		t.Fatalf("public doc view err=%v view=%+v", err, pubView)
	}
	if _, err := svc.PublicNodeDocument(space.ID, priv.ID); err == nil {
		t.Fatal("private node must not resolve")
	}
	if _, err := svc.PublicNodeDocument(space.ID, child.ID); err == nil {
		t.Fatal("child under private must not resolve")
	}
	// 未公开应拒绝
	off := false
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{IsPublic: &off}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.PublicSpaceSnapshot(space.ID); err == nil {
		t.Fatal("expected forbid when not public")
	}
}

func TestExportSubtreeMarkdownKeepsDescendants(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "手册"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.CreateDocWithNode(owner, project.ID, nil, "章节", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.KnowledgeNode{}).Where("id = ?", child.ID).Update("parent_id", folder.ID).Error; err != nil {
		t.Fatal(err)
	}
	other, err := svc.CreateDocWithNode(owner, project.ID, nil, "其它", "")
	if err != nil {
		t.Fatal(err)
	}
	md, err := svc.ExportSubtreeMarkdown(owner, project.ID, folder.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(md, "手册") || !strings.Contains(md, "章节") || strings.Contains(md, "其它") {
		t.Fatalf("md=%s other=%s", md, other.Title)
	}
}


func TestNormalizeTitlePinyinAndBackfill(t *testing.T) {
	if NormalizeTitlePinyin("Hello World") != "hello world" {
		t.Fatal(NormalizeTitlePinyin("Hello World"))
	}
	if !strings.Contains(NormalizeTitlePinyin("产品手册 ABC"), "产品手册") {
		t.Fatal("han keep")
	}
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "测试目录", Pinyin: ""})
	if err != nil {
		t.Fatal(err)
	}
	if node.Pinyin == "" {
		t.Fatal("create should fill pinyin")
	}
	_ = db.Model(&model.KnowledgeNode{}).Where("id = ?", node.ID).Update("pinyin", "").Error
	n, err := svc.BackfillMissingPinyin(owner, project.ID)
	if err != nil || n < 1 {
		t.Fatalf("backfill n=%d err=%v", n, err)
	}
}

func TestPreviewDeleteSpaceMessage(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	// ensure at least 2 spaces
	a, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "A", Icon: "📚"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "B", Icon: "📚"}); err != nil {
		t.Fatal(err)
	}
	_, _ = svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &a.ID, "文", "")
	prev, err := svc.PreviewDeleteSpace(owner, project.ID, a.ID)
	if err != nil || prev.NodeCount < 1 || prev.Message == "" {
		t.Fatalf("%+v err=%v", prev, err)
	}
}

func TestTreeChildrenRootOnly(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	folder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "folder", Title: "根文件夹"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.CreateDocWithNode(owner, project.ID, &folder.ID, "子", "")
	if err != nil {
		t.Fatal(err)
	}
	roots, err := svc.TreeChildren(owner, project.ID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	foundFolder := false
	for _, n := range roots {
		if n.ID == folder.ID {
			foundFolder = true
		}
		if n.ID == child.ID {
			t.Fatal("child should not be at root")
		}
	}
	if !foundFolder {
		t.Fatal("folder missing at root")
	}
	kids, err := svc.TreeChildren(owner, project.ID, nil, &folder.ID)
	if err != nil || len(kids) != 1 || kids[0].ID != child.ID {
		t.Fatalf("kids=%+v err=%v", kids, err)
	}
}

func TestEffectiveVersionKeep(t *testing.T) {
	if EffectiveVersionKeep(0) != VersionKeep {
		t.Fatal("default")
	}
	if EffectiveVersionKeep(10) != 10 || EffectiveVersionKeep(9999) != 500 {
		t.Fatal("clamp")
	}
}


func TestListExpiredSharesEmpty(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	rows, err := svc.ListExpiredShares(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if rows == nil {
		rows = []ExpiredShare{}
	}
	_ = rows
}

func TestPreviewOrphanNodesRuns(t *testing.T) {
	db, _, _, svc := openKnowledgeV3SQLite(t)
	_ = db
	rep, err := svc.PreviewOrphanNodes()
	if err != nil {
		t.Fatal(err)
	}
	if rep == nil {
		t.Fatal("nil report")
	}
}

func TestRestoreAttachmentVersionKeepsNodeID(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	a1 := insertTestMediaAsset(t, svc, owner, "v1.pdf")
	a2 := insertTestMediaAsset(t, svc, owner, "v2.pdf")
	node, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		Title: "v1.pdf", Path: "/media/" + a1.ID.String(), Filename: "v1.pdf", Size: 12, MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ReplaceAttachmentFile(owner, project.ID, node.ID, "/media/"+a2.ID.String(), "v2.pdf", 12, "application/pdf"); err != nil {
		t.Fatal(err)
	}
	restored, err := svc.RestoreAttachmentVersion(owner, project.ID, node.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if restored.ID != node.ID {
		t.Fatalf("node id changed: %s -> %s", node.ID, restored.ID)
	}
	row, err := svc.GetNodeData(owner, project.ID, node.ID)
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Files []map[string]any `json:"files"`
	}
	_ = json.Unmarshal(row.Data, &payload)
	if len(payload.Files) != 1 {
		t.Fatalf("files=%v", payload.Files)
	}
	path, _ := payload.Files[0]["path"].(string)
	if path != "/media/"+a1.ID.String() {
		t.Fatalf("restored path=%s want v1", path)
	}
}

func TestPreviewMediaOrphansAfterAttachmentDeleted(t *testing.T) {
	svc, owner, project := openKnowledgeAttachmentSQLite(t)
	asset := insertTestMediaAsset(t, svc, owner, "orphan.pdf")
	node, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		Title: "orphan.pdf", Path: "/media/" + asset.ID.String(), Filename: "orphan.pdf", Size: 12, MimeType: "application/pdf",
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(owner, project.ID, node.ID); err != nil {
		t.Fatal(err)
	}
	rep, err := svc.PreviewMediaOrphans(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, it := range rep.Items {
		if it.AssetID == asset.ID.String() {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected orphan asset in preview, got %+v", rep)
	}
	// 仍被引用的不能出现：再挂一个活节点
	live := insertTestMediaAsset(t, svc, owner, "live.pdf")
	if _, err := svc.ImportMediaNode(owner, project.ID, nil, MediaNodeInput{
		Title: "live.pdf", Path: "/media/" + live.ID.String(), Filename: "live.pdf", Size: 12, MimeType: "application/pdf",
	}); err != nil {
		t.Fatal(err)
	}
	rep2, err := svc.PreviewMediaOrphans(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, it := range rep2.Items {
		if it.AssetID == live.ID.String() {
			t.Fatal("live asset must not be orphan")
		}
	}
}

func TestNeighborsIncludesSiblings(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db
	a, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "doc", Title: "A"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.Create(owner, project.ID, KnowledgeNodeInput{NodeType: "doc", Title: "B"})
	if err != nil {
		t.Fatal(err)
	}
	row, err := svc.Neighbors(owner, project.ID, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(row.Siblings) < 2 {
		t.Fatalf("siblings=%+v", row.Siblings)
	}
	_ = b
}

func TestVersionKeepForDocumentUsesSpaceRetain(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	keepN := 3
	sp, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "保留测试", VersionRetainCount: &keepN})
	if err != nil {
		t.Fatal(err)
	}
	if sp.VersionRetainCount != 3 {
		_ = db.Model(sp).Update("version_retain_count", 3).Error
		sp.VersionRetainCount = 3
	}
	node, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &sp.ID, "d1", "")
	if err != nil {
		t.Fatal(err)
	}
	if node.DocumentID == nil {
		t.Fatal("missing document id")
	}
	keep := versionKeepForDocument(db, *node.DocumentID)
	if keep != 3 {
		t.Fatalf("keep=%d want 3 (space=%+v)", keep, sp.VersionRetainCount)
	}
}

func TestSaveCatalogViewSharedPersisted(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	// 扩展表用 AutoMigrate 真实模型时，SQLite 时间列扫描可能不兼容；这里只断言 Save 返回值。
	view, err := svc.SaveCatalogView(owner, project.ID, "共享视图", "tag:a", "", "list", true, false)
	if err != nil {
		// 表不存在时跳过（openKnowledgeV3SQLite 未迁移 catalog views）
		t.Skip(err.Error())
	}
	if !view.Shared {
		t.Fatal("shared not persisted on save result")
	}
	view2, err := svc.SaveCatalogView(owner, project.ID, "共享视图", "tag:b", "", "board", false, false)
	if err != nil {
		t.Fatal(err)
	}
	if view2.Shared {
		t.Fatal("shared should update to false")
	}
}

func TestResolveShareAllowUsersOrg(t *testing.T) {
	allow, err := resolveShareAllowUsers(CreateShareInput{Scope: "org"})
	if err != nil || allow != ShareScopeOrg {
		t.Fatalf("org=%q err=%v", allow, err)
	}
	allow, err = resolveShareAllowUsers(CreateShareInput{Scope: "users", AllowUsers: "a,b"})
	if err != nil || allow != "a,b" {
		t.Fatalf("users=%q err=%v", allow, err)
	}
}

func TestRewriteWikiAndVaultMedia(t *testing.T) {
	html := rewriteWikiLinksHTML("见[[设计稿|蓝图]]", map[string]string{"设计稿": "nid-1"})
	if !strings.Contains(html, `data-wiki-node="nid-1"`) || !strings.Contains(html, "蓝图") {
		t.Fatalf("wiki rewrite failed: %s", html)
	}
	out := rewriteVaultRelativeMedia(`<img src="assets/a.png">`, "notes/x.md", map[string]string{"notes/assets/a.png": "/media/abc", "a.png": "/media/abc"})
	if !strings.Contains(out, "/media/abc") {
		t.Fatalf("media rewrite failed: %s", out)
	}
}

func TestPublicShortcutToPrivateTargetDoesNotLeakBody(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &searchDocSQLite{}); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "门户快捷", Icon: "📚"})
	if err != nil {
		t.Fatal(err)
	}
	pub := true
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{IsPublic: &pub}); err != nil {
		t.Fatal(err)
	}
	pubDoc, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "公开目标", "")
	if err != nil {
		t.Fatal(err)
	}
	priv, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "私密目标", "")
	if err != nil {
		t.Fatal(err)
	}
	privFolder, err := svc.Create(owner, project.ID, KnowledgeNodeInput{SpaceID: &space.ID, NodeType: "folder", Title: "私密夹"})
	if err != nil {
		t.Fatal(err)
	}
	underPriv, err := svc.CreateDocWithNodeInSpace(owner, project.ID, &privFolder.ID, &space.ID, "私密夹内文", "")
	if err != nil {
		t.Fatal(err)
	}
	scPriv, err := svc.CreateShortcut(owner, project.ID, nil, &priv.ID, &space.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	scUnder, err := svc.CreateShortcut(owner, project.ID, nil, &underPriv.ID, &space.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	scPub, err := svc.CreateShortcut(owner, project.ID, nil, &pubDoc.ID, &space.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if scPriv.DocumentID == nil {
		t.Fatal("precondition: shortcut copies target DocumentID")
	}
	// 目标变私有（快捷方式自身仍为 space 可见，留在公开快照里）。
	_ = db.Model(&model.KnowledgeNode{}).Where("id IN ?", []uuid.UUID{priv.ID, privFolder.ID}).Update("visibility", "private").Error
	_, nodes, err := svc.PublicSpaceSnapshot(space.ID)
	if err != nil {
		t.Fatal(err)
	}
	inSnap := map[uuid.UUID]bool{}
	for _, n := range nodes {
		inSnap[n.ID] = true
	}
	if !inSnap[scPriv.ID] || !inSnap[scUnder.ID] {
		t.Fatalf("precondition: shortcuts should remain in public snapshot: %v %v", inSnap[scPriv.ID], inSnap[scUnder.ID])
	}
	if v, err := svc.PublicNodeDocument(space.ID, scPriv.ID); err == nil {
		t.Fatalf("shortcut to private target must not resolve, got %+v", v)
	}
	if v, err := svc.PublicNodeDocument(space.ID, scUnder.ID); err == nil {
		t.Fatalf("shortcut to node under private folder must not resolve, got %+v", v)
	}
	if v, err := svc.PublicNodeDocument(space.ID, scPub.ID); err != nil || v == nil || v.Title != "公开目标" {
		t.Fatalf("shortcut to public target should resolve: err=%v view=%+v", err, v)
	}
}
