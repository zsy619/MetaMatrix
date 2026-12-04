package service

import "testing"

// TestImportLandsInGivenSpace 覆盖「导入落到当前知识库」：
// 指定 spaceId 时节点必须建在该知识库，而不是项目默认知识库。
func TestImportLandsInGivenSpace(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	target, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品手册"})
	if err != nil {
		t.Fatalf("创建知识库失败: %v", err)
	}
	node, err := svc.ImportFile(owner, project.ID, nil, &target.ID, "导入.md", []byte("# 标题\n\n正文\n"))
	if err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	if node.SpaceID == nil || *node.SpaceID != target.ID {
		t.Fatalf("导入节点知识库 = %v，期望 %v", node.SpaceID, target.ID)
	}
}

// TestChildNodeInheritsParentSpace 覆盖「子节点跟着父节点所在知识库」：
// 不指定 spaceId 时，挂在某知识库文件夹下的子节点不能掉进默认知识库。
func TestChildNodeInheritsParentSpace(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	target, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "研发笔记"})
	if err != nil {
		t.Fatalf("创建知识库失败: %v", err)
	}
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		SpaceID:  &target.ID,
		NodeType: "folder",
		Title:    "目录",
	})
	if err != nil {
		t.Fatalf("创建文件夹失败: %v", err)
	}
	child, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		ParentID: &parent.ID,
		NodeType: "doc",
		Title:    "子文档",
	})
	if err != nil {
		t.Fatalf("创建子节点失败: %v", err)
	}
	if child.SpaceID == nil || *child.SpaceID != target.ID {
		t.Fatalf("子节点知识库 = %v，期望 %v", child.SpaceID, target.ID)
	}
}

// TestImportWithParentUsesParentSpace 覆盖「导入到指定文件夹」：
// 给了父节点时，即使不传 spaceId，导入的节点也必须落在父节点所在知识库。
func TestImportWithParentUsesParentSpace(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	target, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "运营"})
	if err != nil {
		t.Fatalf("创建知识库失败: %v", err)
	}
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		SpaceID:  &target.ID,
		NodeType: "folder",
		Title:    "目录",
	})
	if err != nil {
		t.Fatalf("创建文件夹失败: %v", err)
	}
	node, err := svc.ImportFile(owner, project.ID, &parent.ID, nil, "附件.md", []byte("# 附件\n\n正文\n"))
	if err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	if node.SpaceID == nil || *node.SpaceID != target.ID {
		t.Fatalf("导入节点知识库 = %v，期望 %v", node.SpaceID, target.ID)
	}
}

// TestChildNodeAlwaysFollowsParentSpace 覆盖生产问题「切换到漫剧共创看不到子文档」：
// 即使调用方显式传了别的 spaceId，挂在父节点下的子节点也必须落在父节点的知识库里，
// 否则按知识库过滤目录树时整棵子树会消失。
func TestChildNodeAlwaysFollowsParentSpace(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	target, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "漫剧共创"})
	if err != nil {
		t.Fatalf("创建知识库失败: %v", err)
	}
	defaultSpace := svc.DefaultSpaceID(project.ID)
	if defaultSpace == nil {
		t.Fatal("项目默认知识库为空")
	}
	parent, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		SpaceID:  &target.ID,
		NodeType: "folder",
		Title:    "漫剧",
	})
	if err != nil {
		t.Fatalf("创建文件夹失败: %v", err)
	}
	child, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		ParentID: &parent.ID,
		SpaceID:  defaultSpace,
		NodeType: "doc",
		Title:    "剧本",
	})
	if err != nil {
		t.Fatalf("创建子节点失败: %v", err)
	}
	if child.SpaceID == nil || *child.SpaceID != target.ID {
		t.Fatalf("子节点知识库 = %v，期望跟随父节点 %v", child.SpaceID, target.ID)
	}
}
