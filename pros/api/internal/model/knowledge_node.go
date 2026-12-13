package model

import (
	"time"

	"github.com/google/uuid"
)

// KnowledgeNode 是知识库目录树的一个节点。
//
// 目录树与文档解耦：节点只存父子关系和排序，文档内容仍在 kb_documents。
// document_id 为 NULL 表示文件夹；非 NULL 指向一篇 kb_documents。
// 文档被删后 document_id 置 NULL（ON DELETE SET NULL），节点保留为「已失效」占位，
// 与 nodeGraph 画布引用节点的失效语义一致。
type KnowledgeNode struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index:idx_kn_project_parent,priority:1;index:idx_kn_project_sort,priority:1" json:"projectId"`
	// SpaceID 指向所属知识库（kb_spaces）。可空：NULL 表示尚未归类，
	// 存量节点由 ensureKnowledgeSpaceSchema 回填到项目的默认知识库。
	SpaceID    *uuid.UUID `gorm:"type:uuid;index:idx_kb_nodes_space" json:"spaceId"`
	ParentID   *uuid.UUID `gorm:"type:uuid;index:idx_kn_project_parent,priority:2" json:"parentId"`
	NodeType   string     `gorm:"type:varchar(16);not null" json:"nodeType"` // folder | doc | canvas | note | sheet | mindmap | attachment | shortcut
	DocumentID *uuid.UUID `gorm:"type:uuid" json:"documentId"`
	// TargetNodeID 仅 shortcut：指向被引用的原节点，打开时跟随它的 document_id。
	TargetNodeID *uuid.UUID `gorm:"type:uuid;index" json:"targetNodeId"`
	Title        string     `gorm:"type:varchar(255);not null" json:"title"`
	// CreatedBy 是节点创建者：作者维度检索与图谱归属用它。
	// 可空是为了让存量行在加列时不必回填。
	CreatedBy *uuid.UUID `gorm:"type:uuid;index" json:"createdBy"`
	SortOrder int        `gorm:"not null;default:0;index:idx_kn_project_sort,priority:2,sort:asc" json:"sortOrder"`
	Icon      string     `gorm:"type:varchar(16);not null;default:'📄'" json:"icon"`
	// Alias 是别名/短链：飞书知识库允许节点用短名被引用。
	Alias string `gorm:"type:varchar(64);not null;default:''" json:"alias"`
	// Pinyin 是标题的拼音与首字母串：中文场景按拼音检索用（由前端用 pinyin-pro 生成）。
	Pinyin string `gorm:"type:varchar(255);not null;default:''" json:"pinyin"`
	// Visibility 是可见范围：space（空间内可见）| private（仅 AllowedUsers 可见）。
	Visibility string `gorm:"type:varchar(16);not null;default:'space'" json:"visibility"`
	// AllowedUsers 是私有节点可见的用户 ID（逗号分隔）：节点级权限。
	AllowedUsers string `gorm:"type:varchar(512);not null;default:''" json:"allowedUsers"`
	// Summary 是节点摘要：目录卡片与搜索结果用它代替全文。
	Summary string `gorm:"type:varchar(255);not null;default:''" json:"summary"`
	// Favorite 是收藏标记。
	Favorite bool `gorm:"not null;default:false" json:"favorite"`
	// Locked 是编辑锁：锁定后他人只读。
	Locked bool `gorm:"not null;default:false" json:"locked"`
	// TrashedAt 非空表示节点在回收站（软删除），Tree 默认不返回。
	TrashedAt *time.Time `gorm:"index" json:"trashedAt"`
	// ArchivedAt 非空表示节点归档：仍可访问，但不出现在默认目录视图。
	ArchivedAt *time.Time `gorm:"index" json:"archivedAt"`
	// DocumentCanvasType / DocumentTemplateID 是拼上来的文档信息，不是本表的列：
	// 目录树要靠它判断节点指向的是哪张画布、用哪个模板打开。
	// TrashActor / TrashParent 是回收站附注，不入库。
	TrashActor         string    `gorm:"-" json:"trashActor,omitempty"`
	TrashParent        string    `gorm:"-" json:"trashParent,omitempty"`
	DocumentCanvasType string    `gorm:"-" json:"documentCanvasType"`
	DocumentTemplateID string    `gorm:"-" json:"documentTemplateId"`
	// WordCount 是正文去掉 HTML 标签后的字符数（拼上来的，不是本表的列）：
	// 目录树按「字数」排序时用它（清单 007）。
	WordCount int `gorm:"-" json:"wordCount"`
	CreatedAt          time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt          time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeNode) TableName() string { return "kb_nodes" }
