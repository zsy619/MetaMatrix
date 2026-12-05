package service

import (
	"encoding/json"
	"errors"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 越权矩阵：把「谁能做什么」写成可执行的用例库。
//
// 三条铁律，任何新加的入口都必须在这张矩阵里落一行：
//  1. 局外人（不是项目成员）在任何入口都必须被拒，且错误必须是「不存在类」
//     （ErrProjectMissing / ErrDocumentNotFound / ErrNodeNotFound）。
//     返回 ErrSpaceForbidden 等于告诉对方「东西确实存在」，构成存在性泄露。
//  2. 浏览者（viewer）能读不能写。
//  3. 编辑者（editor）能写但不能管成员。
//
// 本文件的价值不在于今天能拦住谁，而在于明天新增入口时，
// 这张表会立刻把「忘了加鉴权」变成一条红用例。

// authzFixture 是越权矩阵用的场景：一个项目、一个知识库、一篇文档、四种身份。
type authzFixture struct {
	db       *gorm.DB
	svc      *KnowledgeService
	owner    uuid.UUID
	project  *model.Project
	space    *model.KnowledgeSpace
	editor   uuid.UUID
	viewer   uuid.UUID
	stranger uuid.UUID
	node     *model.KnowledgeNode
	docID    uuid.UUID
}

func newAuthzFixture(t *testing.T) *authzFixture {
	t.Helper()
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	if err := db.AutoMigrate(
		&knowledgeSpaceSQLite{},
		&knowledgeNodeDataSQLite{},
		&knowledgeShareSQLite{},
		&docPolicySQLite{},
	); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "越权矩阵"})
	if err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNodeInSpace(owner, project.ID, nil, &space.ID, "越权目标", "")
	if err != nil {
		t.Fatal(err)
	}
	if node.DocumentID == nil {
		t.Fatal("建节点时没有生成文档")
	}
	return &authzFixture{
		db:       db,
		svc:      svc,
		owner:    owner,
		project:  project,
		space:    space,
		editor:   editorDoc(t, owner, project.ID, svc, SpaceRoleEditor),
		viewer:   editorDoc(t, owner, project.ID, svc, SpaceRoleViewer),
		stranger: uuid.New(),
		node:     node,
		docID:    *node.DocumentID,
	}
}

// isNotFoundClass 判断错误是不是「不存在类」——对外不泄露资源存在性的那几种。
func isNotFoundClass(err error) bool {
	return errors.Is(err, ErrProjectMissing) ||
		errors.Is(err, ErrDocumentNotFound) ||
		errors.Is(err, ErrNodeNotFound)
}

func authzStrPtr(s string) *string { return &s }

// authzSentinel 把错误归到具体的不存在类哨兵，用来比较「两种情况返回的是不是同一个错误」。
func authzSentinel(err error) error {
	switch {
	case errors.Is(err, ErrProjectMissing):
		return ErrProjectMissing
	case errors.Is(err, ErrDocumentNotFound):
		return ErrDocumentNotFound
	case errors.Is(err, ErrNodeNotFound):
		return ErrNodeNotFound
	default:
		return err
	}
}

// TestAuthzStrangerDeniedOnEveryEntry 局外人在每个入口都必须被拒，且错误不得泄露存在性。
func TestAuthzStrangerDeniedOnEveryEntry(t *testing.T) {
	f := newAuthzFixture(t)
	s := f.stranger
	pid := f.project.ID
	spaceID := f.space.ID
	docID := f.docID
	nodeID := f.node.ID

	cases := []struct {
		name string
		call func() error
	}{
		// —— 空间级读 ——
		{"读目录树", func() error { _, err := f.svc.Tree(s, pid); return err }},
		{"读知识库列表", func() error { _, err := f.svc.ListSpaces(s, pid); return err }},
		{"读概览看板", func() error { _, err := f.svc.SpaceSummary(s, pid, nil); return err }},
		{"读最近活动", func() error { _, err := f.svc.ListEvents(s, pid, 10, nil); return err }},
		{"读知识图谱", func() error { _, err := f.svc.BuildGraph(s, pid, nil); return err }},
		{"读相似文档", func() error { _, err := f.svc.SimilarDocs(s, pid, nil); return err }},
		{"读质量体检", func() error { _, err := f.svc.QualityAudit(s, pid, 10, nil); return err }},
		{"读属性看板", func() error { _, err := f.svc.DocPropsBoard(s, pid, nil); return err }},
		{"读回收站", func() error { _, err := f.svc.ListTrash(s, pid, nil); return err }},
		{"读归档区", func() error { _, err := f.svc.ListArchived(s, pid, nil); return err }},
		{"读空间成员", func() error { _, err := f.svc.ListMembers(s, pid); return err }},
		{"读目录视图", func() error { _, err := f.svc.ListCatalogViews(s, pid); return err }},
		{"站内检索", func() error { _, err := f.svc.SearchSpace(s, pid, KnowledgeSearchFilter{Query: "越权"}); return err }},
		{"导出目录树", func() error { _, err := f.svc.ExportTreeMarkdown(s, pid, nil); return err }},
		// —— 空间级写 ——
		{"建节点", func() error {
			_, err := f.svc.Create(s, pid, KnowledgeNodeInput{NodeType: "folder", Title: "越权文件夹"})
			return err
		}},
		{"建文档节点", func() error {
			_, err := f.svc.CreateDocWithNodeInSpace(s, pid, nil, &spaceID, "越权文档", "")
			return err
		}},
		{"建知识库", func() error {
			_, err := f.svc.CreateSpace(s, pid, KnowledgeSpaceInput{Name: "越权知识库"})
			return err
		}},
		{"建项目级模板", func() error {
			_, err := f.svc.CreateTemplate(s, pid, KnowledgeTemplateInput{Label: "越权模板", Scope: "project"})
			return err
		}},
		{"批量改节点类型", func() error {
			_, err := f.svc.BatchNodes(s, pid, []uuid.UUID{nodeID}, "type", nil, "folder")
			return err
		}},
		{"批量回收节点", func() error {
			_, err := f.svc.BatchNodes(s, pid, []uuid.UUID{nodeID}, BatchTrash, nil, "")
			return err
		}},
		{"导出整个空间", func() error { _, _, err := f.svc.ExportSpaceZip(s, pid, nil); return err }},
		{"调整成员角色", func() error { _, err := f.svc.SetMemberRole(s, pid, f.viewer, SpaceRoleEditor); return err }},
		{"移除成员", func() error { return f.svc.RemoveMember(s, pid, f.viewer) }},
		// —— 节点级 ——
		{"改节点标题", func() error {
			_, err := f.svc.Update(s, pid, nodeID, authzStrPtr("被篡改"), nil, nil, nil)
			return err
		}},
		{"移动节点", func() error {
			_, err := f.svc.Move(s, pid, nodeID, KnowledgeMoveInput{})
			return err
		}},
		{"删节点", func() error { return f.svc.Delete(s, pid, nodeID) }},
		{"重排节点", func() error { return f.svc.Reorder(s, pid, []uuid.UUID{nodeID}) }},
		{"改节点元数据", func() error {
			_, err := f.svc.UpdateNodeMeta(s, pid, nodeID, NodeMetaInput{Favorite: boolPtr(true)})
			return err
		}},
		{"彻底清除节点", func() error { return f.svc.PurgeNode(s, pid, nodeID) }},
		{"复制节点", func() error { _, err := f.svc.CopyNode(s, pid, nodeID, nil); return err }},
		{"读节点数据", func() error { _, err := f.svc.GetNodeData(s, pid, nodeID); return err }},
		{"写节点数据", func() error {
			_, err := f.svc.SaveNodeData(s, pid, nodeID, "mindmap", json.RawMessage(`{}`))
			return err
		}},
		{"读节点统计", func() error { _, err := f.svc.NodeStatsOf(s, pid, nodeID); return err }},
		{"按策略删节点", func() error { return f.svc.DeleteWithPolicy(s, pid, nodeID, true) }},
		{"改节点可见范围", func() error {
			_, err := f.svc.SetNodeAccess(s, pid, nodeID, NodeAccessInput{Visibility: "private"})
			return err
		}},
		// —— 文档级 ——
		{"读文档属性", func() error { _, err := f.svc.GetDocProps(s, docID); return err }},
		{"写文档属性", func() error { _, err := f.svc.UpsertDocProps(s, docID, DocPropsInput{}); return err }},
		{"读评论", func() error { _, err := f.svc.ListComments(s, docID); return err }},
		{"写评论", func() error { _, err := f.svc.AddComment(s, docID, nil, "原文", "越权评论"); return err }},
		{"读版本列表", func() error { _, err := f.svc.ListDocVersions(s, docID, 10); return err }},
		{"比版本", func() error { _, err := f.svc.VersionDiff(s, docID, uuid.New(), uuid.New()); return err }},
		{"打版本标签", func() error { _, err := f.svc.LabelVersion(s, docID, uuid.New(), "越权"); return err }},
		{"建分享链接", func() error { _, err := f.svc.CreateShare(s, docID, "view", nil); return err }},
		{"读分享列表", func() error { _, err := f.svc.ListShares(s, docID); return err }},
		{"导出文档", func() error { _, err := f.svc.ExportDocumentFormat(s, docID, "markdown"); return err }},
		{"读治理策略", func() error { _, err := f.svc.GetDocPolicy(s, pid, docID); return err }},
		{"写治理策略", func() error {
			_, err := f.svc.PutDocPolicy(s, pid, docID, model.KnowledgeDocPolicy{Classification: "secret"})
			return err
		}},
		{"推评审阶段", func() error { _, err := f.svc.ActReview(s, pid, docID, "submit"); return err }},
		{"检查冻结", func() error { return f.svc.CheckDocEdit(s, pid, docID) }},
		{"写阅读位置", func() error { _, err := f.svc.PutReading(s, pid, docID, "anchor", 1, false); return err }},
		{"写划线", func() error { _, err := f.svc.AddHighlight(s, pid, docID, "划线", 0, 4); return err }},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := c.call()
			if err == nil {
				t.Fatalf("局外人被放行了")
			}
			if !isNotFoundClass(err) {
				t.Fatalf("错误类型泄露存在性：%v（必须是不存在类）", err)
			}
		})
	}

	// 兜底：越权操作之后数据必须原封不动。
	after := readNode(t, f.svc, nodeID)
	if after.Title != "越权目标" {
		t.Fatalf("节点标题被篡改成 %q", after.Title)
	}
	if after.NodeType != "doc" {
		t.Fatalf("节点类型被篡改成 %q", after.NodeType)
	}
}

// TestAuthzViewerReadOnly 浏览者能读不能写。
func TestAuthzViewerReadOnly(t *testing.T) {
	f := newAuthzFixture(t)
	v := f.viewer
	pid := f.project.ID
	docID := f.docID
	nodeID := f.node.ID

	reads := []struct {
		name string
		call func() error
	}{
		{"读目录树", func() error { _, err := f.svc.Tree(v, pid); return err }},
		{"读概览看板", func() error { _, err := f.svc.SpaceSummary(v, pid, nil); return err }},
		{"读知识图谱", func() error { _, err := f.svc.BuildGraph(v, pid, nil); return err }},
		{"读评论", func() error { _, err := f.svc.ListComments(v, docID); return err }},
		{"读文档属性", func() error { _, err := f.svc.GetDocProps(v, docID); return err }},
		{"读治理策略", func() error { _, err := f.svc.GetDocPolicy(v, pid, docID); return err }},
		{"读版本列表", func() error { _, err := f.svc.ListDocVersions(v, docID, 10); return err }},
		{"读空间成员", func() error { _, err := f.svc.ListMembers(v, pid); return err }},
	}
	for _, c := range reads {
		t.Run("读·"+c.name, func(t *testing.T) {
			if err := c.call(); err != nil {
				t.Fatalf("浏览者读 %s 应当放行，却报 %v", c.name, err)
			}
		})
	}

	writes := []struct {
		name string
		call func() error
	}{
		{"建节点", func() error {
			_, err := f.svc.Create(v, pid, KnowledgeNodeInput{NodeType: "folder", Title: "浏览者建的"})
			return err
		}},
		{"改节点", func() error {
			_, err := f.svc.Update(v, pid, nodeID, authzStrPtr("浏览者改的"), nil, nil, nil)
			return err
		}},
		{"删节点", func() error { return f.svc.Delete(v, pid, nodeID) }},
		{"移动节点", func() error { _, err := f.svc.Move(v, pid, nodeID, KnowledgeMoveInput{}); return err }},
		{"重排节点", func() error { return f.svc.Reorder(v, pid, []uuid.UUID{nodeID}) }},
		{"批量改节点类型", func() error {
			_, err := f.svc.BatchNodes(v, pid, []uuid.UUID{nodeID}, "type", nil, "folder")
			return err
		}},
		{"批量回收节点", func() error {
			_, err := f.svc.BatchNodes(v, pid, []uuid.UUID{nodeID}, BatchTrash, nil, "")
			return err
		}},
		{"改节点元数据", func() error {
			_, err := f.svc.UpdateNodeMeta(v, pid, nodeID, NodeMetaInput{Favorite: boolPtr(true)})
			return err
		}},
		{"写节点数据", func() error {
			_, err := f.svc.SaveNodeData(v, pid, nodeID, "mindmap", json.RawMessage(`{}`))
			return err
		}},
		{"建知识库", func() error {
			_, err := f.svc.CreateSpace(v, pid, KnowledgeSpaceInput{Name: "浏览者建的库"})
			return err
		}},
		{"建项目级模板", func() error {
			_, err := f.svc.CreateTemplate(v, pid, KnowledgeTemplateInput{Label: "浏览者模板", Scope: "project"})
			return err
		}},
		{"写文档属性", func() error { _, err := f.svc.UpsertDocProps(v, docID, DocPropsInput{}); return err }},
		{"写治理策略", func() error {
			_, err := f.svc.PutDocPolicy(v, pid, docID, model.KnowledgeDocPolicy{Classification: "secret"})
			return err
		}},
		{"推评审阶段", func() error { _, err := f.svc.ActReview(v, pid, docID, "submit"); return err }},
		{"打版本标签", func() error { _, err := f.svc.LabelVersion(v, docID, uuid.New(), "浏览者"); return err }},
		{"导出整个空间", func() error { _, _, err := f.svc.ExportSpaceZip(v, pid, nil); return err }},
		{"调整成员角色", func() error { _, err := f.svc.SetMemberRole(v, pid, f.editor, SpaceRoleAdmin); return err }},
		{"移除成员", func() error { return f.svc.RemoveMember(v, pid, f.editor) }},
	}
	for _, c := range writes {
		t.Run("写·"+c.name, func(t *testing.T) {
			err := c.call()
			if err == nil {
				t.Fatalf("浏览者写 %s 竟然被放行", c.name)
			}
			if !errors.Is(err, ErrSpaceForbidden) {
				t.Fatalf("浏览者写 %s 的错误应为 ErrSpaceForbidden，实际 %v", c.name, err)
			}
		})
	}
}

// TestAuthzEditorCannotManageMembers 编辑者能写内容，但管不了成员。
func TestAuthzEditorCannotManageMembers(t *testing.T) {
	f := newAuthzFixture(t)
	e := f.editor
	pid := f.project.ID

	if _, err := f.svc.SetMemberRole(e, pid, f.viewer, SpaceRoleAdmin); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("编辑者调整成员角色应被拒，实际 %v", err)
	}
	if err := f.svc.RemoveMember(e, pid, f.viewer); !errors.Is(err, ErrSpaceForbidden) {
		t.Fatalf("编辑者移除成员应被拒，实际 %v", err)
	}
	// 编辑者该有的写权限。
	if _, err := f.svc.Create(e, pid, KnowledgeNodeInput{NodeType: "folder", Title: "编辑者建的"}); err != nil {
		t.Fatalf("编辑者建节点被拒：%v", err)
	}
	if _, err := f.svc.BatchNodes(e, pid, []uuid.UUID{f.node.ID}, "type", nil, "folder"); err != nil {
		t.Fatalf("编辑者批量改类型被拒：%v", err)
	}
}

// TestAuthzOwnerPositiveControl 所有者的正向对照：守卫不能把主人也拦在门外。
func TestAuthzOwnerPositiveControl(t *testing.T) {
	f := newAuthzFixture(t)
	pid := f.project.ID

	if _, err := f.svc.Tree(f.owner, pid); err != nil {
		t.Fatalf("所有者读目录树被拒：%v", err)
	}
	if _, err := f.svc.SpaceSummary(f.owner, pid, nil); err != nil {
		t.Fatalf("所有者读概览被拒：%v", err)
	}
	if _, err := f.svc.Create(f.owner, pid, KnowledgeNodeInput{NodeType: "folder", Title: "所有者建的"}); err != nil {
		t.Fatalf("所有者建节点被拒：%v", err)
	}
	if _, err := f.svc.BatchNodes(f.owner, pid, []uuid.UUID{f.node.ID}, "type", nil, "folder"); err != nil {
		t.Fatalf("所有者批量改类型被拒：%v", err)
	}
	if _, err := f.svc.SetMemberRole(f.owner, pid, f.viewer, SpaceRoleEditor); err != nil {
		t.Fatalf("所有者调整成员角色被拒：%v", err)
	}
}

// TestAuthzCrossProjectNoExistenceLeak 跨项目探测不得靠错误类型区分「存在」与「不存在」。
//
// 这条是 #84 抓到的真漏洞：getOwnedNode / getWritableNode 先查节点再鉴权，
// 于是「节点在别的项目里」返回 ErrProjectMissing，「节点根本不存在」返回 ErrNodeNotFound，
// 外项目成员拿这个差异就能逐个探测别人的节点 ID。
func TestAuthzCrossProjectNoExistenceLeak(t *testing.T) {
	f := newAuthzFixture(t)

	// 另一个项目：所有者是 f.owner，f.editor 不是它的成员。
	other, err := NewProjectsService(f.db).Create(f.owner, "别人的项目", "")
	if err != nil {
		t.Fatal(err)
	}
	otherSpace, err := f.svc.CreateSpace(f.owner, other.ID, KnowledgeSpaceInput{Name: "外部库"})
	if err != nil {
		t.Fatal(err)
	}
	otherNode, err := f.svc.CreateDocWithNodeInSpace(f.owner, other.ID, nil, &otherSpace.ID, "外部文档", "")
	if err != nil {
		t.Fatal(err)
	}
	otherDocID := *otherNode.DocumentID
	missing := uuid.New()

	probes := []struct {
		name string
		call func(id uuid.UUID) error
	}{
		{"读节点", func(id uuid.UUID) error { _, err := f.svc.GetNodeData(f.editor, other.ID, id); return err }},
		{"写节点数据", func(id uuid.UUID) error {
			_, err := f.svc.SaveNodeData(f.editor, other.ID, id, "mindmap", json.RawMessage(`{}`))
			return err
		}},
		{"改节点", func(id uuid.UUID) error {
			_, err := f.svc.Update(f.editor, other.ID, id, authzStrPtr("探测"), nil, nil, nil)
			return err
		}},
		{"删节点", func(id uuid.UUID) error { return f.svc.Delete(f.editor, other.ID, id) }},
		{"读节点统计", func(id uuid.UUID) error { _, err := f.svc.NodeStatsOf(f.editor, other.ID, id); return err }},
		{"读文档", func(id uuid.UUID) error { _, err := f.svc.GetDocProps(f.editor, id); return err }},
	}

	for _, p := range probes {
		t.Run(p.name, func(t *testing.T) {
			exists := p.call(otherNode.ID)
			absent := p.call(missing)
			if exists == nil || absent == nil {
				t.Fatalf("%s：跨项目访问竟然被放行", p.name)
			}
			if errors.Is(exists, ErrSpaceForbidden) || errors.Is(absent, ErrSpaceForbidden) {
				t.Fatalf("%s：跨项目访问返回了 ErrSpaceForbidden（泄露存在性）", p.name)
			}
			if authzSentinel(exists) != authzSentinel(absent) {
				t.Fatalf("%s：存在与不存在的错误类型不同（存在=%v 不存在=%v），可被用来探测 ID",
					p.name, exists, absent)
			}
		})
	}

	// 文档级：外来者对「存在的文档」和「不存在的文档」必须看到同一种错误。
	docExists := func() error { _, err := f.svc.GetDocProps(f.editor, otherDocID); return err }
	docAbsent := func() error { _, err := f.svc.GetDocProps(f.editor, missing); return err }
	if !errors.Is(docExists(), ErrDocumentNotFound) || !errors.Is(docAbsent(), ErrDocumentNotFound) {
		t.Fatalf("文档级跨项目探测错误不统一：存在=%v 不存在=%v", docExists(), docAbsent())
	}
}
