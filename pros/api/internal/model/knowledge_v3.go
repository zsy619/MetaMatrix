package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// KnowledgeNodeData 是「多维表格 / 思维导图」这类非正文节点的结构化数据。
//
// 正文节点（doc）用 kb_documents.current_data 存 HTML；
// 表格与导图有自己的形状，放进同一张表用 kind 区分，避免为每种节点类型建表。
type KnowledgeNodeData struct {
	NodeID    uuid.UUID      `gorm:"type:uuid;primaryKey" json:"nodeId"`
	Kind      string         `gorm:"type:varchar(16);not null" json:"kind"` // sheet | mindmap
	Data      datatypes.JSON `gorm:"type:jsonb;not null" json:"data"`
	CreatedAt time.Time      `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt time.Time      `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeNodeData) TableName() string { return "kb_node_data" }

// KnowledgeShare 是知识库内容的分享链接。
//
// Role 决定分享页能做什么：view 只读、comment 可评论、edit 可编辑。
// 公开访问走 /api/knowledge/shares/:token，不需要登录态。
//
// 分享对象有两种：文档（DocumentID）与知识库节点（NodeID，如思维导图、
// 多维表格）。Kind 标明内容类型，分享页据此选择渲染方式。
type KnowledgeShare struct {
	ID uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	// DocumentID 是被分享的文档；节点类分享（导图/表格）时为空。
	DocumentID *uuid.UUID `gorm:"type:uuid;index" json:"documentId"`
	// NodeID 是被分享的知识库节点；文档分享时为空。
	NodeID    *uuid.UUID `gorm:"type:uuid;index" json:"nodeId"`
	ProjectID uuid.UUID  `gorm:"type:uuid;not null;index" json:"projectId"`
	Token     string     `gorm:"type:varchar(64);not null;uniqueIndex" json:"token"`
	Role      string     `gorm:"type:varchar(16);not null;default:'view'" json:"role"`
	// Kind 是内容类型：doc | canvas | mindmap | sheet。
	Kind      string     `gorm:"type:varchar(16);not null;default:'doc'" json:"kind"`
	CreatedBy uuid.UUID  `gorm:"type:uuid;not null" json:"createdBy"`
	ExpiresAt *time.Time `gorm:"index" json:"expiresAt"`
	// PasswordHash 是访问口令的 SHA-256 摘要；空串表示无需口令。
	PasswordHash string `gorm:"type:varchar(64);not null;default:''" json:"-"`
	// HasPassword 表示该分享设置了访问口令：口令只存摘要，明文不可还原。
	HasPassword bool `gorm:"-" json:"hasPassword"`
	// AllowCopy=false 时分享页禁止复制正文与下载。
	AllowCopy bool `gorm:"not null;default:true" json:"allowCopy"`
	// AllowUsers 是分享白名单（逗号分隔的用户 ID）：非空时仅名单内成员可访问。
	AllowUsers string `gorm:"type:varchar(512);not null;default:''" json:"allowUsers"`
	// AllowedExports 是允许访客导出的格式白名单（逗号分隔：pdf,md,html,docx,epub）。
	// 空串表示不额外限制（保持存量分享的行为）；非空时只有名单内的格式可导出。
	AllowedExports string `gorm:"type:varchar(64);not null;default:''" json:"allowedExports"`
	// OneTime 为真时，正文被成功打开一次后链接即失效。
	OneTime  bool `gorm:"not null;default:false" json:"oneTime"`
	Consumed bool `gorm:"not null;default:false" json:"consumed"`
	// MaxViews 最大成功访问次数；0=不限。
	MaxViews int `gorm:"not null;default:0" json:"maxViews"`
	// ViewCount 已成功打开正文的次数。
	ViewCount int `gorm:"not null;default:0" json:"viewCount"`
	// PasswordFailLimit 口令失败上限；0=默认 5。
	PasswordFailLimit int `gorm:"not null;default:0" json:"passwordFailLimit"`
	// RevokedAt 非空表示分享已被创建者撤销。
	//
	// 这里用「软撤销」而不是删行：删行之后分享页只能报「链接不存在」，
	// 访客分不清「链接不存在」和「链接被撤销了」。保留这行还能给出准确提示，
	// 也留了撤销时间这条审计线索。
	RevokedAt *time.Time `gorm:"index" json:"revokedAt,omitempty"`
	// EmbedOrigins 是允许嵌入本分享的父页面域名白名单（逗号分隔，如 https://a.com）。
	// 空串表示禁止 iframe 嵌入（条 67）。
	EmbedOrigins string `gorm:"type:varchar(512);not null;default:''" json:"embedOrigins"`
	// Embed 是给调用方的 iframe 片段，不入库；仅当 EmbedOrigins 非空时生成。
	Embed     string    `gorm:"-" json:"embed,omitempty"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgeShare) TableName() string { return "kb_shares" }

// KnowledgeDocVersion 是知识库文档的历史快照（飞书「历史版本」）。
//
// 与 kb_revisions 独立：这里只关心「可读可对比的正文快照」，
// 每次保存自动追加一条，最多保留 keepVersionLimit 条。
type KnowledgeDocVersion struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	DocumentID   uuid.UUID `gorm:"type:uuid;not null;index:idx_kdv_doc,priority:1" json:"documentId"`
	Title        string    `gorm:"type:varchar(255);not null;default:''" json:"title"`
	HTML         string    `gorm:"type:text;not null;default:''" json:"html"`
	AuthorUserID uuid.UUID `gorm:"type:uuid;not null;index" json:"authorUserId"`
	SaveVersion  int64     `gorm:"not null;default:0" json:"saveVersion"`
	// Label 是版本备注：如「发布版」。
	Label string `gorm:"type:varchar(64);not null;default:''" json:"label"`
	// YjsState 是协同整包（base64）。空表示该版本只有 HTML 快照，不是完整版本树。
	YjsState string `gorm:"type:text;not null;default:''" json:"yjsState,omitempty"`
	// IsDelta=true 表示 HTML 为空，正文用 HTMLDelta 相对 BaseVersionID 重建。
	// false 表示这条记录是完整正文关键帧。
	IsDelta bool `gorm:"not null;default:false" json:"isDelta"`
	// BaseVersionID 是增量正文的基线版本：沿链回溯到最近的关键帧。
	BaseVersionID *uuid.UUID `gorm:"type:uuid" json:"baseVersionId,omitempty"`
	// HTMLDelta 是相对 BaseVersionID 的行级 diff（JSON 数组），只存改动部分。
	HTMLDelta string    `gorm:"type:text;not null;default:''" json:"-"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null;index:idx_kdv_doc,priority:2,sort:desc" json:"createdAt"`
}

func (KnowledgeDocVersion) TableName() string { return "kb_doc_versions" }
