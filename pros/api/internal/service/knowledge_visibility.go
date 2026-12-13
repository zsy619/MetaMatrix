package service

import (
	"github.com/google/uuid"

	"metamatrix/api/internal/model"
)

// 条 12 后续：目录树的服务端懒加载（TreeChildren）真正下推到 SQL。
//
// ## 为什么要做
//
// 原先 TreeChildren 是「假懒加载」：先 TreeInSpace 全量拉整棵树（带文档 JOIN
// 和逐行 regexp_replace 字数统计），再在内存里按 parent_id 过滤。
// 于是每次展开一个文件夹，后端都要重跑一次全表查询 —— 懒加载只省了前端 DOM，
// 没省后端负载。
//
// ## 关键设计：可见性的父链继承
//
// nodeVisible 的语义是：
//
//	节点可见 ⟺ 自身不是「私有且我不在名单里」 AND 往上 8 层祖先都不是「私有且我不在名单里」
//
// 直接把这条父链语义写成 SQL 很麻烦（要递归 CTE），而且容易写错导致**泄露私有节点**。
//
// 但注意下面这个蕴含关系（这是本实现能保持精确语义的关键）：
//
//	若 P 可见，则 C（P 的子节点）可见 ⟺ C 自身可见
//
// 证明：nodeVisible(C) 检查 {C, P, A(P), ..., A⁷(P)} 共 9 项；
// nodeVisible(P) 检查 {P, A(P), ..., A⁸(P)} 共 9 项 —— 后者包含前者除 C 外的全部项。
// 所以 P 可见时，C 的祖先链那一段必然全过，C 的可见性只取决于自身。∎
//
// 于是「取某个父节点的子节点」可以拆成两步：
//  1. 校验父节点 P 本身（含它的祖先链）是否可见 —— **一次**判断；
//  2. 每个子节点只做**自身**判定 —— 纯内存，零查询。
//
// 这与 nodeVisible 逐节点查库的结果**完全一致**（含 8 层截断），
// 差别只在第 2 步不再重复查祖先链 —— 而那部分在第 1 步已经验证过了。

// nodeVisibilityIndex 一次性算好「可见性骨架」，避免逐节点沿父链查库。
type nodeVisibilityIndex struct {
	// parent 是「节点 id → 父节点 id」。父节点不在本项目内时不在表里。
	parent map[uuid.UUID]uuid.UUID
	// self 是「节点 id → 自身是否可见」（只判自身那一项，不含祖先链）。
	self map[uuid.UUID]bool
}

// buildNodeVisibilityIndex 载入项目全部节点的可见性骨架。
//
// 为什么要一次载入**全部**节点（含回收站 / 归档的）：
// nodeVisible 查父节点时**不**过滤 trashed_at / archived_at，
// 所以被删的父节点同样会影响子节点的可见性。少载入就会算错。
//
// 只取 5 个轻量列，不 JOIN 文档表、不算字数 —— 这正是原实现最贵的部分。
func (s *KnowledgeService) buildNodeVisibilityIndex(projectID, ownerID uuid.UUID) (*nodeVisibilityIndex, error) {
	type visRow struct {
		ID           uuid.UUID
		ParentID     *uuid.UUID
		Visibility   string
		AllowedUsers string
		CreatedBy    *uuid.UUID
	}
	var rows []visRow
	if err := s.db.Model(&model.KnowledgeNode{}).
		Select("id, parent_id, visibility, allowed_users, created_by").
		Where("project_id = ?", projectID).
		Find(&rows).Error; err != nil {
		return nil, err
	}
	idx := &nodeVisibilityIndex{
		parent: make(map[uuid.UUID]uuid.UUID, len(rows)),
		self:   make(map[uuid.UUID]bool, len(rows)),
	}
	for _, r := range rows {
		if r.ParentID != nil {
			idx.parent[r.ID] = *r.ParentID
		}
		// 自身可见 = 不是私有的，或名单里有我，或是我创建的。
		visible := r.Visibility != "private"
		if !visible {
			visible = nodeAllowsUser(model.KnowledgeNode{
				ID:           r.ID,
				Visibility:   r.Visibility,
				AllowedUsers: r.AllowedUsers,
				CreatedBy:    r.CreatedBy,
			}, ownerID)
		}
		idx.self[r.ID] = visible
	}
	return idx, nil
}

// visible 判断节点是否可见，语义与 nodeVisible **完全一致**（含 8 层父链截断）。
//
// 区别只在实现：nodeVisible 每判一个节点都要查库（最多 8 次），
// 这里全在内存里走 —— 父链映射与自身判定都已预先算好。
func (idx *nodeVisibilityIndex) visible(node model.KnowledgeNode) bool {
	if idx == nil {
		return false
	}
	self, ok := idx.self[node.ID]
	if !ok {
		// 节点不在索引里（理论上不会发生）：按不可见处理，比泄露安全。
		return false
	}
	if !self {
		return false
	}
	parentID := node.ParentID
	for depth := 0; parentID != nil && depth < maxTreeDepth; depth++ {
		id := *parentID
		parentSelf, ok := idx.self[id]
		if !ok {
			// 父节点查不到（已硬删 / 不在本项目）：链断了，与 nodeVisible 的 First 失败一致。
			break
		}
		if !parentSelf {
			return false
		}
		next, has := idx.parent[id]
		if !has {
			// 父节点没有父级（根）：链结束。
			break
		}
		parentID = &next
	}
	return true
}

// visibleSelf 只判节点自身（不含祖先链）。
//
// 用在「父节点已确认可见」的场合：见文件头的蕴含关系证明。
func (idx *nodeVisibilityIndex) visibleSelf(node model.KnowledgeNode) bool {
	if idx == nil {
		return false
	}
	self, ok := idx.self[node.ID]
	if !ok {
		return false
	}
	return self
}
