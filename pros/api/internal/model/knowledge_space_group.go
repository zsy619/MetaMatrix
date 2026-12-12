package model

import (
	"time"

	"github.com/google/uuid"
)

// KnowledgeSpaceGroup 是知识空间内的用户组：授权对象可挂组而非仅个人。
type KnowledgeSpaceGroup struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_space_group_project" json:"projectId"`
	SpaceID   uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_space_group_space" json:"spaceId"`
	Name      string    `gorm:"type:varchar(120);not null" json:"name"`
	// Role 是组内默认空间角色：viewer | editor | admin。
	Role      string    `gorm:"type:varchar(16);not null;default:'viewer'" json:"role"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt time.Time `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeSpaceGroup) TableName() string { return "kb_space_groups" }

// KnowledgeSpaceGroupMember 是组成员。
type KnowledgeSpaceGroupMember struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	GroupID   uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uidx_kb_space_group_member,priority:1" json:"groupId"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uidx_kb_space_group_member,priority:2;index" json:"userId"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgeSpaceGroupMember) TableName() string { return "kb_space_group_members" }
