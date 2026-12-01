package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// KnowledgeWorkspaceState 是用户在某个知识空间里的个人工作台状态。
//
// 文件夹视图、收藏、置顶、待办聚合、搜索历史、通知队列等本来只存在浏览器里，
// 换设备就丢。这里按「用户 + 空间」落一行 JSON，用 Version 做乐观并发：
// 写入必须带上读到的版本号，版本对不上返回冲突并附带最新状态。
type KnowledgeWorkspaceState struct {
	ID        uuid.UUID      `gorm:"type:uuid;primaryKey" json:"id"`
	UserID    uuid.UUID      `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_workspace_states_user_project,priority:1" json:"userId"`
	ProjectID uuid.UUID      `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_workspace_states_user_project,priority:2" json:"projectId"`
	State     datatypes.JSON `gorm:"type:jsonb;not null;default:'{}'" json:"state"`
	Version   int            `gorm:"not null;default:1" json:"version"`
	CreatedAt time.Time      `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt time.Time      `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeWorkspaceState) TableName() string { return "kb_workspace_states" }
