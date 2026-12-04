package db

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// nodeSpaceRow 是回填测试用的最小影子模型（对应 kb_nodes 的 id/parent_id/space_id）。
type nodeSpaceRow struct {
	ID       uuid.UUID `gorm:"type:uuid;primaryKey"`
	ParentID *uuid.UUID
	SpaceID  *uuid.UUID
}

func (nodeSpaceRow) TableName() string { return "kb_nodes" }

// TestBackfillNodeSpaceByAncestor 覆盖生产问题：
// 子节点的知识库归属与父节点不一致时，按知识库浏览整棵子树会消失。
func TestBackfillNodeSpaceByAncestor(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file::memory:?cache=shared&_pragma=foreign_keys(0)"), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatalf("打开 SQLite 失败: %v", err)
	}
	if err := db.AutoMigrate(&nodeSpaceRow{}); err != nil {
		t.Fatalf("建表失败: %v", err)
	}

	rootSpace := uuid.New()
	otherSpace := uuid.New()

	root := nodeSpaceRow{ID: uuid.New(), SpaceID: &rootSpace}
	child := nodeSpaceRow{ID: uuid.New(), ParentID: &root.ID, SpaceID: &otherSpace}
	grand := nodeSpaceRow{ID: uuid.New(), ParentID: &child.ID, SpaceID: &otherSpace}
	keep := nodeSpaceRow{ID: uuid.New(), SpaceID: &otherSpace}
	for _, row := range []nodeSpaceRow{root, child, grand, keep} {
		if err := db.Create(&row).Error; err != nil {
			t.Fatalf("写入节点失败: %v", err)
		}
	}

	if err := backfillNodeSpaceByAncestor(db); err != nil {
		t.Fatalf("回填失败: %v", err)
	}

	var rows []nodeSpaceRow
	if err := db.Find(&rows).Error; err != nil {
		t.Fatalf("读取节点失败: %v", err)
	}
	byID := map[uuid.UUID]nodeSpaceRow{}
	for _, row := range rows {
		byID[row.ID] = row
	}
	if got := byID[child.ID].SpaceID; got == nil || *got != rootSpace {
		t.Fatalf("子节点知识库 = %v，期望 %v", got, rootSpace)
	}
	if got := byID[grand.ID].SpaceID; got == nil || *got != rootSpace {
		t.Fatalf("孙节点知识库 = %v，期望 %v", got, rootSpace)
	}
	// 没有父节点的根节点不改自己的知识库。
	if got := byID[keep.ID].SpaceID; got == nil || *got != otherSpace {
		t.Fatalf("根节点知识库 = %v，期望保持 %v", got, otherSpace)
	}

	// 幂等：再跑一次结果不变。
	if err := backfillNodeSpaceByAncestor(db); err != nil {
		t.Fatalf("第二次回填失败: %v", err)
	}
	var again []nodeSpaceRow
	if err := db.Find(&again).Error; err != nil {
		t.Fatalf("再次读取节点失败: %v", err)
	}
	for _, row := range again {
		if row.ID == child.ID && (row.SpaceID == nil || *row.SpaceID != rootSpace) {
			t.Fatal("回填不幂等")
		}
	}
}
