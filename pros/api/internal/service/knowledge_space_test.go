package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// knowledgeSpaceSQLite 是 kb_spaces 的 SQLite 影子模型：只把时间列换成 SQLite 认得的类型。
type knowledgeSpaceSQLite struct {
	ID        uuid.UUID      `gorm:"type:uuid;primaryKey"`
	ProjectID uuid.UUID      `gorm:"type:uuid;not null"`
	Name      string         `gorm:"type:varchar(255);not null"`
	Icon      string         `gorm:"type:varchar(16);not null;default:'📚'"`
	Summary   string         `gorm:"type:varchar(255);not null;default:''"`
	SortOrder int            `gorm:"not null;default:0"`
	Pinned     bool           `gorm:"not null;default:false"`
	ArchivedAt        *time.Time `gorm:"index"`
	DefaultTemplateID string     `gorm:"type:varchar(64);not null;default:''"`
	IsPublic          bool       `gorm:"not null;default:false"`
	TrashRetainDays   int        `gorm:"not null;default:0"`
	CoverURL          string     `gorm:"type:varchar(512);not null;default:''"`
	ThemeColor        string     `gorm:"type:varchar(32);not null;default:''"`
	ViewerCanComment   bool           `gorm:"not null;default:false"`
	VersionRetainCount int            `gorm:"not null;default:0"`
	MaxDocs            int            `gorm:"not null;default:0"`
	MaxAttachmentBytes int64          `gorm:"not null;default:0"`
	WebhookURL         string         `gorm:"type:varchar(512);not null;default:''"`
	HomeLayout         string         `gorm:"type:text;not null;default:''"`
	PublicSiteSlug     string         `gorm:"type:varchar(64);not null;default:'';index"`
	PublicDomain       string         `gorm:"type:varchar(255);not null;default:'';index"`
	CreatedAt          time.Time      `gorm:"not null"`
	UpdatedAt          time.Time      `gorm:"not null"`
	DeletedAt          gorm.DeletedAt `gorm:"index"`
}

func (knowledgeSpaceSQLite) TableName() string { return "kb_spaces" }

// TestKnowledgeSpacesGroupNodesAndProtectLast 覆盖「一个项目多个知识库」的核心语义：
// 节点按知识库分组、树可按知识库过滤、删库时节点进回收站、最后一个库不许删。
func TestKnowledgeSpacesGroupNodesAndProtectLast(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "知识库项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)

	// 建两个知识库。
	first, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品手册"})
	if err != nil {
		t.Fatalf("创建知识库失败: %v", err)
	}
	second, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "研发笔记"})
	if err != nil {
		t.Fatalf("创建第二个知识库失败: %v", err)
	}
	if second.SortOrder != first.SortOrder+1 {
		t.Fatalf("第二个知识库顺序位 = %d，期望 %d", second.SortOrder, first.SortOrder+1)
	}

	// 列表：按顺序位返回，且带节点数。
	spaces, err := svc.ListSpaces(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(spaces) != 2 || spaces[0].Name != "产品手册" || spaces[1].Name != "研发笔记" {
		t.Fatalf("知识库列表不对: %+v", spaces)
	}

	// 节点按知识库归属：不指定就落到首个知识库。
	docA, err := svc.CreateDocWithNode(owner, project.ID, nil, "手册章节", "")
	if err != nil {
		t.Fatal(err)
	}
	if docA.SpaceID == nil || *docA.SpaceID != first.ID {
		t.Fatalf("默认归属知识库 = %v，期望 %v", docA.SpaceID, first.ID)
	}
	docB, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		SpaceID:  &second.ID,
		NodeType: "folder",
		Title:    "研发分组",
	})
	if err != nil {
		t.Fatal(err)
	}
	if docB.SpaceID == nil || *docB.SpaceID != second.ID {
		t.Fatalf("指定归属知识库 = %v，期望 %v", docB.SpaceID, second.ID)
	}

	// 树按知识库过滤。
	treeA, err := svc.TreeInSpace(owner, project.ID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(treeA) != 1 || treeA[0].ID != docA.ID {
		t.Fatalf("首个知识库的树 = %d 个节点，期望 1 个", len(treeA))
	}
	all, err := svc.Tree(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Fatalf("全量树 = %d 个节点，期望 2 个", len(all))
	}

	// 改名字与图标。
	renamed, err := svc.UpdateSpace(owner, project.ID, first.ID, KnowledgeSpaceInput{
		Name: "产品手册 v2",
		Icon: "📗",
	})
	if err != nil {
		t.Fatal(err)
	}
	if renamed.Name != "产品手册 v2" || renamed.Icon != "📗" {
		t.Fatalf("改名结果不对: %+v", renamed)
	}

	// 删知识库：节点进回收站而不是被硬删。
	if err := svc.DeleteSpace(owner, project.ID, second.ID); err != nil {
		t.Fatalf("删除知识库失败: %v", err)
	}
	var node model.KnowledgeNode
	if err := db.First(&node, "id = ?", docB.ID).Error; err != nil {
		t.Fatal(err)
	}
	if node.TrashedAt == nil {
		t.Fatal("被删知识库的节点应进回收站（trashed_at 非空）")
	}
	remaining, err := svc.ListSpaces(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(remaining) != 1 {
		t.Fatalf("剩余知识库 = %d 个，期望 1 个", len(remaining))
	}

	// 最后一个知识库不许删。
	if err := svc.DeleteSpace(owner, project.ID, first.ID); err != ErrLastKnowledgeSpace {
		t.Fatalf("删最后一个知识库的错误 = %v，期望 ErrLastKnowledgeSpace", err)
	}
}

// TestCreateNodeRejectsForeignSpace 覆盖跨项目串库：不能把节点挂到别的项目的知识库下。
func TestCreateNodeRejectsForeignSpace(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	projectA, _ := NewProjectsService(db).Create(owner, "项目 A", "")
	projectB, _ := NewProjectsService(db).Create(owner, "项目 B", "")
	svc := NewKnowledgeService(db)

	spaceB, err := svc.CreateSpace(owner, projectB.ID, KnowledgeSpaceInput{Name: "B 的知识库"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(owner, projectA.ID, KnowledgeNodeInput{
		SpaceID:  &spaceB.ID,
		NodeType: "folder",
		Title:    "越权节点",
	}); err != ErrKnowledgeSpaceNotFound {
		t.Fatalf("跨项目挂知识库的错误 = %v，期望 ErrKnowledgeSpaceNotFound", err)
	}
}
