package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// KnowledgeSpace 是项目下的一个知识库（知识空间）。
//
// 为什么要有这层：以前一个项目只有一棵目录树（kb_nodes），
// 「知识库」只是项目的别名，项目页因此只能列画布、没法列知识库。
// 现在项目下可以有多个知识库，每个知识库有自己的目录树：
// kb_nodes.space_id 指向所属知识库，NULL 表示未归类（存量数据由迁移回填）。
//
// 权限不单独建一套：知识库是项目的子资源，沿用项目级角色
// （见 service/knowledge.go 的 assertSpaceAccess）。
type KnowledgeSpace struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_spaces_project_sort,priority:1" json:"projectId"`
	// Name 是知识库名称，项目页的卡片标题就是它。
	Name string `gorm:"type:varchar(255);not null" json:"name"`
	// Icon 是知识库图标（emoji），与画布卡片同款选择器。
	Icon string `gorm:"type:varchar(16);not null;default:'📚'" json:"icon"`
	// Summary 是一句话简介，列表卡片可展示。
	Summary string `gorm:"type:varchar(255);not null;default:''" json:"summary"`
	// SortOrder 是项目内的手工顺序位，越小越靠前。
	SortOrder int `gorm:"not null;default:0;index:idx_kb_spaces_project_sort,priority:2" json:"sortOrder"`
	// Pinned 表示知识库在项目页被固定到顶部。
	Pinned bool `gorm:"not null;default:false" json:"pinned"`
	// ArchivedAt 非空表示知识库已归档：默认列表不显示，节点仍留在库里。
	ArchivedAt *time.Time `gorm:"index" json:"archivedAt,omitempty"`
	// DefaultTemplateID 是这个库新建文档时优先使用的模板。
	DefaultTemplateID string `gorm:"type:varchar(64);not null;default:''" json:"defaultTemplateId"`
	// IsPublic 为 true 时空间目录对持有公开链接的访客只读可见（整空间公开）。
	IsPublic bool `gorm:"not null;default:false" json:"isPublic"`
	// PublicSiteSlug 对外发布站点短链（空=不启用）。
	PublicSiteSlug string `gorm:"type:varchar(64);not null;default:'';index" json:"publicSiteSlug"`
	// PublicDomain 自定义域名主机名（空=不启用）。
	PublicDomain string `gorm:"type:varchar(255);not null;default:'';index" json:"publicDomain"`
	// TrashRetainDays 是回收站保留天数；0 表示沿用系统默认 30。
	TrashRetainDays int `gorm:"not null;default:0" json:"trashRetainDays"`
	// CoverURL / ThemeColor 是空间封面与主题色（列表卡片用）。
	CoverURL   string `gorm:"type:varchar(512);not null;default:''" json:"coverUrl"`
	ThemeColor string `gorm:"type:varchar(32);not null;default:''" json:"themeColor"`
	// ViewerCanComment 为 true 时浏览者也可评论；默认 false（需编辑者）。
	ViewerCanComment bool           `gorm:"not null;default:false" json:"viewerCanComment"`
	// VersionRetainCount 文档历史保留条数；0=沿用全局默认。
	VersionRetainCount int `gorm:"not null;default:0" json:"versionRetainCount"`
	// MaxDocs 文档节点上限；0=不限。
	MaxDocs int `gorm:"not null;default:0" json:"maxDocs"`
	// MaxAttachmentBytes 附件总容量上限（字节）；0=不限。
	MaxAttachmentBytes int64 `gorm:"not null;default:0" json:"maxAttachmentBytes"`
	// WebhookURL 节点变更时 POST 的对外回调（空=关闭）。
	WebhookURL string `gorm:"type:varchar(512);not null;default:''" json:"webhookUrl"`
	// HomeLayout 是空间首页卡片布局 JSON：{order,hidden}。
	HomeLayout string `gorm:"type:text;not null;default:''" json:"homeLayout"`
	CreatedAt        time.Time      `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt        time.Time      `gorm:"type:timestamptz;not null" json:"updatedAt"`
	DeletedAt        gorm.DeletedAt `gorm:"index" json:"-"`
}

func (KnowledgeSpace) TableName() string { return "kb_spaces" }
