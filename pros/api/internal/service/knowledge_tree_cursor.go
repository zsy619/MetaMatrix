package service

import (
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"metamatrix/api/internal/model"
)

// 条 12：大库树的服务端游标分页 + 增量变更。
//
// ## 为什么用「时间水位 + 节点 id」做游标键
//
// 树默认排序是 `parent_id NULLS FIRST, sort_order ASC, id ASC`，
// 按 parent_id 分组的排序**写不成 keyset 谓词**（同一 parent 的行不连续，
// 谓词无法表达「同一 parent 内的下一个」）。
//
// 改成 `(sort_order, id)` 单键也不安全：拖拽会改写 sort_order，
// 行的位置随之变化，用它做游标会在拖拽时分页错乱。
//
// 所以选 `updated_at ASC, id ASC`：
//   - 拖拽会 bump updated_at，行位置随之变化，但游标语义是「位置水位」，
//     与业务排序解耦；
//   - updated_at 相同时由 id 决定先后，谓词能同时覆盖「时间更大」和
//     「时间相同但 id 更大」，保证不重不漏（与 documents.go 的 ListKeyset 同构）。
//
// 用 ASC 而不是 DESC 的原因：分页与增量**共用同一个谓词**。
// 游标表示「已经扫到的最后一行」，谓词「在游标之后」= updated_at 更大。
// 分页时它就是「下一页」，增量时它就是「变更集」——方向一致，不用两套逻辑，
// 也不会出现「分页往一边走、增量往另一边走」的坑。
//
// 树的显示顺序由前端 buildTree 按 sort_order 重组，服务端的行序不影响展示。
//
// ## 分页与增量共用一个游标
//
// 分页游标 {updatedAt, id} 直接就是增量的基线：
// 增量 = 「在这个位置之后的全部行」。这样：
//   - 分页拉完后不用再单独请求一次「当前水位」；
//   - 时间戳相同的两行靠 id 区分，不会因为同一秒写入而漏事件
//     （纯时间水位在同秒并发写入时会漏，这是本实现刻意规避的）。

// TreeCursorPage 是游标分页的响应体。
// 不带游标参数时接口仍返回旧的裸数组，向后兼容。
type TreeCursorPage struct {
	Items []model.KnowledgeNode `json:"items"`
	// NextCursor 是下一页的游标；HasMore 为 false 时为空。
	NextCursor string `json:"nextCursor,omitempty"`
	// Cursor 是本页最后一行对应的位置，可直接作为增量变更的基线
	//（增量 = 「在这个位置之后的全部行」，与分页同一套谓词）。
	Cursor  string `json:"cursor,omitempty"`
	HasMore bool   `json:"hasMore"`
	Limit   int    `json:"limit"`
	Total   int64  `json:"total"`
}

// TreeChanges 是增量变更集：added / updated / removed 三元组。
type TreeChanges struct {
	Added   []model.KnowledgeNode `json:"added"`
	Updated []model.KnowledgeNode `json:"updated"`
	Removed []model.KnowledgeNode `json:"removed"`
	// Cursor 是本批最后一行对应的位置，客户端带它继续拉。
	Cursor string `json:"cursor"`
	// HasMore 表示变更集被 limit 截断了，客户端应带 cursor 继续拉。
	HasMore bool `json:"hasMore"`
}

// treeCursor 是游标的内部结构：时间水位 + id。
type treeCursor struct {
	UpdatedAt time.Time `json:"u"`
	ID        uuid.UUID `json:"i"`
}

// encodeTreeCursor 编码游标：JSON → base64 RawURL。
// 复用 documents.go 的 encodeKeysetCursor（同一套编解码语义，换个名字便于区分）。
func encodeTreeCursor(c treeCursor) (string, error) {
	return encodeKeysetCursor(c)
}

func decodeTreeCursor(raw string) (treeCursor, error) {
	var c treeCursor
	if strings.TrimSpace(raw) == "" {
		return c, ErrValidation
	}
	if err := decodeKeysetCursor(raw, &c); err != nil {
		return c, ErrValidation
	}
	if c.ID == uuid.Nil || c.UpdatedAt.IsZero() {
		return c, ErrValidation
	}
	return c, nil
}

// DecodeTreeChangeCursor 解析增量变更游标（handler 包要用）。
func DecodeTreeChangeCursor(raw string) (time.Time, error) {
	c, err := decodeTreeCursor(raw)
	if err != nil {
		return time.Time{}, err
	}
	return c.UpdatedAt, nil
}

// TreeCursorPage 按游标取一页目录树节点。
//
// spaceID 不为空时只返回该知识库的节点。
// limit <= 0 时取默认值，> maxListLimit*5 时截断。
func (s *KnowledgeService) TreeCursorPage(
	ownerID, projectID uuid.UUID,
	spaceID *uuid.UUID,
	limit int,
	cursor string,
) (*TreeCursorPage, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 {
		limit = 200
	}
	if limit > maxListLimit*5 {
		limit = maxListLimit * 5
	}

	// 总数：给前端一个「还剩多少」的提示，不参与分页谓词。
	var total int64
	countQuery := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL AND archived_at IS NULL", projectID)
	if spaceID != nil {
		countQuery = countQuery.Where("space_id = ?", *spaceID)
	}
	if err := countQuery.Count(&total).Error; err != nil {
		return nil, err
	}

	rows, err := s.treeRowsAfter(ownerID, projectID, spaceID, cursor, limit+1)
	if err != nil {
		return nil, err
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	nodes := make([]model.KnowledgeNode, 0, len(rows))
	for _, row := range rows {
		nodes = append(nodes, row.toNode())
	}
	// 可见性过滤：私有节点沿父链继承最严格的可见范围。
	visible := nodes[:0]
	for _, n := range nodes {
		if s.nodeVisible(ownerID, n) {
			visible = append(visible, n)
		}
	}

	page := &TreeCursorPage{Items: visible, HasMore: hasMore, Limit: limit, Total: total}
	if len(rows) > 0 {
		last := rows[len(rows)-1]
		next, err := encodeTreeCursor(treeCursor{UpdatedAt: last.UpdatedAt, ID: last.ID})
		if err != nil {
			return nil, err
		}
		page.Cursor = next
		if hasMore {
			page.NextCursor = next
		}
	}
	return page, nil
}

// TreeChangesSince 返回 cursor 之后的目录树变更集（added / updated / removed）。
//
// cursor 为空时等价于「从零开始」，返回全部可见节点（当作 added）。
//
// 分类规则：
//   - removed：trashed_at 或 archived_at 非空（移出默认目录视图）。
//   - added：created_at 晚于水位（即水位之后新建的节点）。
//   - updated：其余仍在目录里的节点。
//
// 为什么用位置游标而不是纯时间水位：
//   同秒并发写入在纯时间水位下会漏事件（谓词是严格大于）。
//   位置游标带 id 做次级排序键，同一时刻的多个节点不会互相吞掉。
func (s *KnowledgeService) TreeChangesSince(
	ownerID, projectID uuid.UUID,
	spaceID *uuid.UUID,
	cursor string,
	limit int,
) (*TreeChanges, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 {
		limit = 200
	}
	if limit > maxListLimit*5 {
		limit = maxListLimit * 5
	}

	// 水位时间：cursor 为空时用零值（= 全部）。
	var watermark time.Time
	if strings.TrimSpace(cursor) != "" {
		c, err := decodeTreeCursor(cursor)
		if err != nil {
			return nil, ErrValidation
		}
		watermark = c.UpdatedAt
	}

	// 变更流要包含「移出目录」的节点，所以这里不能用 treeQuery
	// （它过滤掉了 trashed_at / archived_at 非空的行），改用直接查表。
	base := func() *gorm.DB {
		q := s.db.Model(&model.KnowledgeNode{}).Where("project_id = ?", projectID)
		if spaceID != nil {
			q = q.Where("space_id = ?", *spaceID)
		}
		return q
	}
	afterWhere := treeAfterPredicate(cursor)
	afterArgs := treeAfterArgs(cursor)

	// 分两批查：仍在目录里的 + 已移出目录的。
	var live []model.KnowledgeNode
	if err := base().Where("trashed_at IS NULL AND archived_at IS NULL").
		Where(afterWhere, afterArgs...).
		Order("updated_at ASC, id ASC").Limit(limit + 1).Find(&live).Error; err != nil {
		return nil, err
	}
	var gone []model.KnowledgeNode
	if err := base().Where("(trashed_at IS NOT NULL OR archived_at IS NOT NULL)").
		Where(afterWhere, afterArgs...).
		Order("updated_at ASC, id ASC").Limit(limit + 1).Find(&gone).Error; err != nil {
		return nil, err
	}
	// 硬删除的行在 kb_nodes 里已经没了，只剩墓碑能证明「它被删了」。
	// 墓碑侧的 id 与节点侧同空间、排序键也同构，所以能共用同一个游标。
	tombstones, err := s.tombstonesAfter(projectID, spaceID, cursor, limit+1)
	if err != nil {
		return nil, err
	}
	gone = append(gone, tombstones...)

	hasMore := len(live) > limit || len(gone) > limit
	if len(live) > limit {
		live = live[:limit]
	}
	if len(gone) > limit {
		gone = gone[:limit]
	}

	// 可见性过滤。
	filterVisible := func(list []model.KnowledgeNode) []model.KnowledgeNode {
		out := make([]model.KnowledgeNode, 0, len(list))
		for _, n := range list {
			if s.nodeVisible(ownerID, n) {
				out = append(out, n)
			}
		}
		return out
	}
	live = filterVisible(live)
	gone = filterVisible(gone)

	added := make([]model.KnowledgeNode, 0, len(live))
	updated := make([]model.KnowledgeNode, 0, len(live))
	for _, n := range live {
		if n.CreatedAt.After(watermark) {
			added = append(added, n)
			continue
		}
		updated = append(updated, n)
	}
	removed := gone

	// 新的水位 = 本批最后一行（按 updated_at DESC, id ASC）的位置。
	next := cursor
	if len(live) > 0 {
		last := live[len(live)-1]
		if encoded, err := encodeTreeCursor(treeCursor{UpdatedAt: last.UpdatedAt, ID: last.ID}); err == nil {
			next = encoded
		}
	} else if len(removed) > 0 {
		last := removed[len(removed)-1]
		if encoded, err := encodeTreeCursor(treeCursor{UpdatedAt: last.UpdatedAt, ID: last.ID}); err == nil {
			next = encoded
		}
	}

	return &TreeChanges{
		Added: added, Updated: updated, Removed: removed,
		Cursor: next, HasMore: hasMore,
	}, nil
}

// tombstonesAfter 取游标之后的删除墓碑，转成「看起来像被删掉的节点」。
//
// 返回的节点只带 id 与删除时刻 —— 行已经不在 kb_nodes 里了，
// 客户端只需要知道「这个 id 没了」就能把它从本地树里摘掉。
func (s *KnowledgeService) tombstonesAfter(
	projectID uuid.UUID,
	spaceID *uuid.UUID,
	cursor string,
	limit int,
) ([]model.KnowledgeNode, error) {
	q := s.db.Model(&model.KnowledgeNodeTombstone{}).Where("project_id = ?", projectID)
	if spaceID != nil {
		q = q.Where("project_id = ?", projectID)
	}
	if strings.TrimSpace(cursor) != "" {
		c, err := decodeTreeCursor(cursor)
		if err != nil {
			return nil, ErrValidation
		}
		q = q.Where("(deleted_at > ? OR (deleted_at = ? AND node_id > ?))", c.UpdatedAt, c.UpdatedAt, c.ID)
	}
	var rows []model.KnowledgeNodeTombstone
	if err := q.Order("deleted_at ASC, node_id ASC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]model.KnowledgeNode, 0, len(rows))
	for _, r := range rows {
		out = append(out, model.KnowledgeNode{
			ID:        r.NodeID,
			ProjectID: r.ProjectID,
			Title:     "",
			// trashedAt 非空 ⇒ 前端把它当「已移出目录」的节点处理。
			TrashedAt: &r.DeletedAt,
			UpdatedAt: r.DeletedAt,
		})
	}
	return out, nil
}

// treeAfterPredicate 构造「位置在水位之后」的谓词。
// 没有游标时不加任何条件（返回空串，调用方传空 args）。
func treeAfterPredicate(cursor string) string {
	if strings.TrimSpace(cursor) == "" {
		return ""
	}
	// 排序是 updated_at ASC, id ASC，所以「之后」= 时间更大，或时间相同且 id 更大。
	return "(updated_at > ? OR (updated_at = ? AND id > ?))"
}

func treeAfterArgs(cursor string) []any {
	if strings.TrimSpace(cursor) == "" {
		return nil
	}
	c, err := decodeTreeCursor(cursor)
	if err != nil {
		return nil
	}
	return []any{c.UpdatedAt, c.UpdatedAt, c.ID}
}

// treeRowsAfter 按游标取目录树行（含文档信息拼接）。
func (s *KnowledgeService) treeRowsAfter(
	ownerID, projectID uuid.UUID,
	spaceID *uuid.UUID,
	cursor string,
	limit int,
) ([]treeNodeRow, error) {
	query, args := s.treeQuery(spaceID)
	// treeQuery 的参数顺序：文档 JOIN 的 owner、project_id、空间过滤。
	fullArgs := append([]any{ownerID, projectID}, args...)
	if strings.TrimSpace(cursor) != "" {
		c, err := decodeTreeCursor(cursor)
		if err != nil {
			return nil, ErrValidation
		}
		where := " AND (n.updated_at > ? OR (n.updated_at = ? AND n.id > ?))"
		query = injectTreeWhere(query, where)
		fullArgs = append(fullArgs, c.UpdatedAt, c.UpdatedAt, c.ID)
	}
	query = injectTreeOrderLimit(query, limit)

	var rows []treeNodeRow
	if err := s.db.Raw(query, fullArgs...).Scan(&rows).Error; err != nil {
		return nil, err
	}
	return rows, nil
}

// injectTreeWhere 在 treeQuery 的 WHERE 子句后追加条件。
//
// treeQuery 拼的是裸 SQL（要兼容 SQLite 单测），没有绑定结构体，
// 所以这里用字符串插入。条件里只有占位符，没有用户输入，安全。
func injectTreeWhere(query, where string) string {
	idx := strings.Index(query, "ORDER BY")
	if idx < 0 {
		return query + where
	}
	return query[:idx] + where + "\n" + query[idx:]
}

// injectTreeOrderLimit 替换掉 treeQuery 的 ORDER BY，改成 keyset 排序 + LIMIT。
func injectTreeOrderLimit(query string, limit int) string {
	idx := strings.Index(query, "ORDER BY")
	if idx < 0 {
		return query
	}
	return query[:idx] + fmt.Sprintf("ORDER BY n.updated_at ASC, n.id ASC LIMIT %d", limit)
}
