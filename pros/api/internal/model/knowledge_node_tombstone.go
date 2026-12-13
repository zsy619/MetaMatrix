package model

import (
	"time"

	"github.com/google/uuid"
)

// KnowledgeNodeTombstone 是目录节点的「删除墓碑」。
//
// 为什么需要它：目录树的「删除节点」走的是**硬删除**（行直接从 kb_nodes 消失），
// 不是软删除（trashed_at）。所以增量变更接口（条 12）想告诉客户端
// 「这个节点没了」，光扫 kb_nodes 是扫不出来的 —— 行已经不存在了。
//
// 墓碑记录「某个节点在某个时刻被删了」，让增量接口能把它放进 removed 数组。
//
// 为什么 id 用**节点自己的 id**（而不是墓碑表的 uuid）：
// 这样墓碑侧与节点侧的 keyset 谓词可以**共用同一个游标**——
// 两侧都是 (时间, 节点 id) 排序，谓词方向一致，游标能在两侧之间通用。
//
// 保留期：墓碑只服务于「增量同步」，客户端最多落后几分钟；
// 超过保留期的墓碑可以清理（见 db 里的清理补丁）。
type KnowledgeNodeTombstone struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_tombstone_project" json:"projectId"`
	// NodeID 是被删节点自己的 id —— 与 kb_nodes.id 同空间，游标才能通用。
	NodeID    uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_tombstone_node" json:"nodeId"`
	// DeletedAt 是删除时刻，也是 keyset 排序键。
	DeletedAt time.Time `gorm:"type:timestamptz;not null;index:idx_kb_tombstone_deleted" json:"deletedAt"`
	// ActorUserID 是执行删除的人，便于审计。
	ActorUserID uuid.UUID `gorm:"type:uuid;not null;index" json:"actorUserId"`
}

func (KnowledgeNodeTombstone) TableName() string { return "kb_node_tombstones" }
