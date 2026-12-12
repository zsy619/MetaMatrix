package model

import (
	"time"

	"github.com/google/uuid"
)

// BaseStatusSpan 记录单选字段在某个值上停留的区间，用来算「状态停留时长」。
type BaseStatusSpan struct {
	ID        uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID  `gorm:"type:uuid;not null;index" json:"projectId"`
	RecordID  uuid.UUID  `gorm:"type:uuid;not null;index:idx_base_status_spans_open,priority:1" json:"recordId"`
	FieldID   uuid.UUID  `gorm:"type:uuid;not null;index:idx_base_status_spans_open,priority:2" json:"fieldId"`
	Value     string     `gorm:"type:varchar(255);not null;default:''" json:"value"`
	StartedAt time.Time  `gorm:"type:timestamptz;not null" json:"startedAt"`
	EndedAt   *time.Time `gorm:"type:timestamptz" json:"endedAt"`
}

func (BaseStatusSpan) TableName() string { return "base_status_spans" }

// BaseRecordShare 是单条记录的只读分享令牌。
type BaseRecordShare struct {
	ID        uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID  `gorm:"type:uuid;not null;index" json:"projectId"`
	RecordID  uuid.UUID  `gorm:"type:uuid;not null;index" json:"recordId"`
	Token     string     `gorm:"type:varchar(64);not null;uniqueIndex" json:"token"`
	CreatedBy uuid.UUID  `gorm:"type:uuid;not null" json:"createdBy"`
	ExpiresAt *time.Time `gorm:"type:timestamptz" json:"expiresAt"`
	CreatedAt time.Time  `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (BaseRecordShare) TableName() string { return "base_record_shares" }

// BaseExternalSource 是一张表的外部 JSON 数据源。同步由人手动触发。
type BaseExternalSource struct {
	ID         uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID  uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	TableID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex" json:"tableId"`
	URL        string    `gorm:"type:varchar(1024);not null;default:''" json:"url"`
	Mapping    string    `gorm:"type:text;not null;default:'{}'" json:"mapping"`
	LastError  string    `gorm:"type:varchar(512);not null;default:''" json:"lastError"`
	LastSyncAt *time.Time `gorm:"type:timestamptz" json:"lastSyncAt"`
	UpdatedAt  time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (BaseExternalSource) TableName() string { return "base_external_sources" }

// BaseCellPresence 是表格单元格上的在场光标。
type BaseCellPresence struct {
	TableID  uuid.UUID `gorm:"type:uuid;primaryKey" json:"tableId"`
	UserID   uuid.UUID `gorm:"type:uuid;primaryKey" json:"userId"`
	RecordID uuid.UUID `gorm:"type:uuid;not null" json:"recordId"`
	FieldID  uuid.UUID `gorm:"type:uuid;not null" json:"fieldId"`
	Name     string    `gorm:"type:varchar(64);not null;default:''" json:"name"`
	LastSeen time.Time `gorm:"type:timestamptz;not null;index" json:"lastSeen"`
}

func (BaseCellPresence) TableName() string { return "base_cell_presences" }
