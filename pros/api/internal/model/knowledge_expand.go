package model

import (
	"time"

	"github.com/google/uuid"
)

// KnowledgeSearchHistory 是一个人在一个空间里搜过的词。
type KnowledgeSearchHistory struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_search_histories_user,priority:1" json:"projectId"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_search_histories_user,priority:2" json:"userId"`
	Query     string    `gorm:"type:varchar(255);not null" json:"query"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgeSearchHistory) TableName() string { return "kb_search_histories" }

// KnowledgeTrashMark 记下节点进回收站时的操作者和原来的父级标题。
type KnowledgeTrashMark struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	NodeID      uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_trash_marks_node" json:"nodeId"`
	DeletedBy   uuid.UUID `gorm:"type:uuid;not null" json:"deletedBy"`
	ParentTitle string    `gorm:"type:varchar(255);not null;default:''" json:"parentTitle"`
	CreatedAt   time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgeTrashMark) TableName() string { return "kb_trash_marks" }

// KnowledgeCatalogView 是会自动更新的目录视图：保存检索式、文件夹和排法。
type KnowledgeCatalogView struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_catalog_views_owner,priority:1" json:"projectId"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_catalog_views_owner,priority:2" json:"userId"`
	Name      string    `gorm:"type:varchar(64);not null;uniqueIndex:uniq_kb_catalog_views_owner,priority:3" json:"name"`
	Query     string    `gorm:"type:varchar(255);not null;default:''" json:"query"`
	FolderID  string    `gorm:"type:varchar(64);not null;default:''" json:"folderId"`
	Layout    string    `gorm:"type:varchar(16);not null;default:'list'" json:"layout"`
	// Shared 为 true 时，同项目其他成员只读可见该视图。
	Shared    bool      `gorm:"not null;default:false" json:"shared"`
	// Subscribed 为 true 时，匹配检索式的文档变更会通知视图所有者。
	Subscribed bool     `gorm:"not null;default:false" json:"subscribed"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeCatalogView) TableName() string { return "kb_catalog_views" }

// KnowledgeCommentTask 是评论上的指派、截止日期和解决原因。不改 kb_comments 的列。
type KnowledgeCommentTask struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	CommentID     uuid.UUID  `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_comment_tasks_comment" json:"commentId"`
	AssigneeID    *uuid.UUID `gorm:"type:uuid;index" json:"assigneeId,omitempty"`
	DueAt         *time.Time `gorm:"type:timestamptz" json:"dueAt,omitempty"`
	ResolveReason string     `gorm:"type:varchar(200);not null;default:''" json:"resolveReason"`
	UpdatedAt     time.Time  `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeCommentTask) TableName() string { return "kb_comment_tasks" }

// KnowledgeDocPolicy 是一篇文档的治理策略：密级、冻结、保留期、评审阶段、小改动。
type KnowledgeDocPolicy struct {
	ID             uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID      uuid.UUID  `gorm:"type:uuid;not null;index" json:"projectId"`
	DocID          uuid.UUID  `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_doc_policies_doc" json:"docId"`
	Classification string     `gorm:"type:varchar(16);not null;default:'public'" json:"classification"`
	Frozen         bool       `gorm:"not null;default:false" json:"frozen"`
	LegalHold      bool       `gorm:"not null;default:false" json:"legalHold"`
	RetentionDays  int        `gorm:"not null;default:0" json:"retentionDays"`
	ReviewStage    string     `gorm:"type:varchar(16);not null;default:'draft'" json:"reviewStage"`
	PublishAt      *time.Time `gorm:"type:timestamptz" json:"publishAt,omitempty"`
	MinorEdit      bool       `gorm:"not null;default:false" json:"minorEdit"`
	OwnerID        *uuid.UUID `gorm:"type:uuid" json:"ownerId,omitempty"`
	Tags           string     `gorm:"type:varchar(255);not null;default:''" json:"tags"`
	UpdatedAt      time.Time  `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeDocPolicy) TableName() string { return "kb_doc_policies" }

// KnowledgeNotifyPref 是一个人在一个空间里的通知偏好。
type KnowledgeNotifyPref struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_notify_prefs_user,priority:1" json:"projectId"`
	UserID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_notify_prefs_user,priority:2" json:"userId"`
	MentionsOnly bool      `gorm:"not null;default:false" json:"mentionsOnly"`
	QuietStart   string    `gorm:"type:varchar(5);not null;default:''" json:"quietStart"`
	QuietEnd     string    `gorm:"type:varchar(5);not null;default:''" json:"quietEnd"`
	MutedFolders string    `gorm:"type:varchar(512);not null;default:''" json:"mutedFolders"`
	Digest       bool      `gorm:"not null;default:false" json:"digest"`
	UpdatedAt    time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeNotifyPref) TableName() string { return "kb_notify_prefs" }

// KnowledgePersonalHighlight 是只属于读者自己的划线，不进共享评论。
type KnowledgePersonalHighlight struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_personal_highlights_user_doc,priority:1" json:"userId"`
	DocID     uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_personal_highlights_user_doc,priority:2" json:"docId"`
	Quote     string    `gorm:"type:varchar(500);not null" json:"quote"`
	Start     int       `gorm:"not null;default:0" json:"start"`
	End       int       `gorm:"not null;default:0" json:"end"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgePersonalHighlight) TableName() string { return "kb_personal_highlights" }

// KnowledgeReadingState 记住一个人读到哪、看到哪个版本、是否稍后读。
type KnowledgeReadingState struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	UserID      uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_reading_states_user_doc,priority:1" json:"userId"`
	DocID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_reading_states_user_doc,priority:2" json:"docId"`
	Anchor      string    `gorm:"type:varchar(128);not null;default:''" json:"anchor"`
	SeenVersion int       `gorm:"not null;default:0" json:"seenVersion"`
	ReadLater   bool      `gorm:"not null;default:false;index" json:"readLater"`
	UpdatedAt   time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeReadingState) TableName() string { return "kb_reading_states" }

// KnowledgeTitleRedirect 在标题改名后把旧标题指到文档。
type KnowledgeTitleRedirect struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_title_redirects_title,priority:1" json:"projectId"`
	FromTitle string    `gorm:"type:varchar(255);not null;uniqueIndex:uniq_kb_title_redirects_title,priority:2" json:"fromTitle"`
	ToDocID   uuid.UUID `gorm:"type:uuid;not null;index" json:"toDocId"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgeTitleRedirect) TableName() string { return "kb_title_redirects" }

// KnowledgeAccessRequest 是无权限时的访问申请。
type KnowledgeAccessRequest struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	DocID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_access_requests_pending,priority:1" json:"docId"`
	RequesterID uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_access_requests_pending,priority:2" json:"requesterId"`
	Status      string    `gorm:"type:varchar(16);not null;default:'pending';uniqueIndex:uniq_kb_access_requests_pending,priority:3" json:"status"`
	CreatedAt   time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt   time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeAccessRequest) TableName() string { return "kb_access_requests" }
