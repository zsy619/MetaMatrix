package service

import (
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 检索结果的权限二次过滤。
//
// 检索 SQL 保证的是「命中的节点在这个空间里」，
// 但从 SQL 跑完到结果返回之间存在时间差：
// 这段时间里成员的资格可能被撤销（退空间、角色降级、被移除成员），
// 文档密级也可能刚被改成「机密」。
// 检索结果里带着标题与正文片段，一旦越权就是实质泄露，
// 所以这里在返回前对每条命中的文档再判一次权限。
//
// 口径（与分享侧 rejectClassifiedShare 对齐）：
//   - 文档所有者：可检索。
//   - 空间成员（viewer 及以上）：可检索。
//   - 密级为 secret 的文档：只有文档所有者与空间 admin 可检索，
//     普通成员即使在空间里也看不到它。
//   - 没有项目归属的散落文档：只有所有者可检索（与文档读路径一致）。

// searchPermissionFilter 是检索命中的权限判定器。
// 角色按项目缓存，一次检索里同一个项目只查一次成员关系。
type searchPermissionFilter struct {
	db        *gorm.DB
	ownerID   uuid.UUID
	roleCache map[uuid.UUID]string
}

func (s *KnowledgeService) newSearchPermissionFilter(ownerID uuid.UUID) *searchPermissionFilter {
	return &searchPermissionFilter{
		db:        s.db,
		ownerID:   ownerID,
		roleCache: map[uuid.UUID]string{},
	}
}

// role 取用户在项目里的空间角色，结果在一次检索内缓存。
func (f *searchPermissionFilter) role(projectID uuid.UUID) string {
	if r, ok := f.roleCache[projectID]; ok {
		return r
	}
	r := lookupSpaceRole(f.db, f.ownerID, projectID)
	f.roleCache[projectID] = r
	return r
}

// visibleDoc 是一条文档对当前用户是否仍可见。
type visibleDoc struct {
	readable bool
	reason   string
}

// allow 判断文档对当前用户是否可读。
//
// doc 是命中涉及的文档行（只取 id / owner_user_id / project_id）。
// secret 表示该文档的密级是「机密」。
func (f *searchPermissionFilter) allow(doc model.CanvasDocument, secret bool) visibleDoc {
	if doc.OwnerUserID == f.ownerID {
		return visibleDoc{readable: true, reason: "owner"}
	}
	if doc.ProjectID == nil {
		// 没有项目归属的文档只有所有者能看（与 authorizeKnowledgeDocRead 一致）。
		return visibleDoc{readable: false, reason: "no-project"}
	}
	role := f.role(*doc.ProjectID)
	if role == "" {
		return visibleDoc{readable: false, reason: "not-member"}
	}
	if secret && role != SpaceRoleAdmin {
		return visibleDoc{readable: false, reason: "classified"}
	}
	return visibleDoc{readable: true, reason: "member"}
}

// filterSearchHitsByPermission 对检索命中的文档做权限二次过滤。
//
// 没有文档的命中（文件夹节点等）不受影响。
// 返回过滤后的命中与被过滤掉的条数，方便调用方记埋点。
func (s *KnowledgeService) filterSearchHitsByPermission(ownerID uuid.UUID, hits []KnowledgeSearchHit) ([]KnowledgeSearchHit, int) {
	if len(hits) == 0 {
		return hits, 0
	}
	ids := make([]uuid.UUID, 0, len(hits))
	seen := map[uuid.UUID]bool{}
	for _, hit := range hits {
		if hit.DocumentID == "" {
			continue
		}
	id, err := uuid.Parse(hit.DocumentID)
		if err != nil || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return hits, 0
	}

	var docs []model.CanvasDocument
	if err := s.db.Select("id", "owner_user_id", "project_id").Where("id IN ?", ids).Find(&docs).Error; err != nil {
		// 查不到文档信息时不过滤，避免因为一次读失败把结果清空。
		return hits, 0
	}
	docByID := make(map[uuid.UUID]model.CanvasDocument, len(docs))
	for _, doc := range docs {
		docByID[doc.ID] = doc
	}

	// 密级：secret 的文档只对所有者与空间 admin 可见。
	secret := map[uuid.UUID]bool{}
	var classified []model.KnowledgeDocPolicy
	if err := s.db.Select("doc_id", "classification").
		Where("doc_id IN ? AND classification = ?", ids, "secret").
		Find(&classified).Error; err == nil {
		for _, row := range classified {
			secret[row.DocID] = true
		}
	}

	filter := s.newSearchPermissionFilter(ownerID)
	out := make([]KnowledgeSearchHit, 0, len(hits))
	dropped := 0
	for _, hit := range hits {
		if hit.DocumentID == "" {
			out = append(out, hit)
			continue
		}
		id, err := uuid.Parse(hit.DocumentID)
		if err != nil {
			dropped++
			continue
		}
		doc, ok := docByID[id]
		if !ok {
			// 文档已被删除或对不上：命中的是幽灵，剔除。
			dropped++
			continue
		}
		if !filter.allow(doc, secret[id]).readable {
			dropped++
			continue
		}
		out = append(out, hit)
	}
	return out, dropped
}

// ReferencePermission 是「当前用户对某个被引用文档的权限」判定结果。
type ReferencePermission struct {
	DocumentID string `json:"documentId"`
	Readable   bool   `json:"readable"`
	// Reason 是不可读的原因：not-member / classified / no-project / not-found。
	Reason string `json:"reason,omitempty"`
}

// CheckReferencePermissions 批量判定当前用户对若干文档是否仍可读。
//
// 跨空间引用（同步块、@提及、嵌入块）会指向别的知识库里的文档。
// 一旦对方被移除成员、或文档密级改成机密，引用处就不能再显示标题与快照，
// 前端拿这个接口把引用降级成「无权查看」。
func (s *KnowledgeService) CheckReferencePermissions(ownerID uuid.UUID, docIDs []uuid.UUID) []ReferencePermission {
	out := make([]ReferencePermission, 0, len(docIDs))
	if len(docIDs) == 0 {
		return out
	}
	var docs []model.CanvasDocument
	if err := s.db.Select("id", "owner_user_id", "project_id").Where("id IN ?", docIDs).Find(&docs).Error; err != nil {
		// 查不到就按不可读处理：宁可降级，也不要泄露。
		for _, id := range docIDs {
			out = append(out, ReferencePermission{DocumentID: id.String(), Readable: false, Reason: "lookup-failed"})
		}
		return out
	}
	docByID := make(map[uuid.UUID]model.CanvasDocument, len(docs))
	for _, doc := range docs {
		docByID[doc.ID] = doc
	}
	var classified []model.KnowledgeDocPolicy
	secret := map[uuid.UUID]bool{}
	if err := s.db.Select("doc_id", "classification").
		Where("doc_id IN ? AND classification = ?", docIDs, "secret").
		Find(&classified).Error; err == nil {
		for _, row := range classified {
			secret[row.DocID] = true
		}
	}
	filter := s.newSearchPermissionFilter(ownerID)
	for _, id := range docIDs {
		item := ReferencePermission{DocumentID: id.String()}
		doc, ok := docByID[id]
		if !ok {
			item.Reason = "not-found"
			out = append(out, item)
			continue
		}
		verdict := filter.allow(doc, secret[id])
		item.Readable = verdict.readable
		if !verdict.readable {
			item.Reason = verdict.reason
		}
		out = append(out, item)
	}
	return out
}


// filterAskDocsByPermission 问答语料的文档级过滤，与检索侧口径对齐（条 77）：
//   1. secret 密级：仅文档所有者与空间 admin；
//   2. 挂在私有节点（含父级继承）上的文档：对无权用户不可见；
//   3. 无节点的散落文档：走 searchPermissionFilter（所有者或空间成员，secret 仍拦）。
func (s *KnowledgeService) filterAskDocsByPermission(userID uuid.UUID, docs []model.CanvasDocument) []model.CanvasDocument {
	if len(docs) == 0 {
		return docs
	}
	ids := make([]uuid.UUID, 0, len(docs))
	for _, d := range docs {
		ids = append(ids, d.ID)
	}
	secret := map[uuid.UUID]bool{}
	var classified []model.KnowledgeDocPolicy
	if err := s.db.Select("doc_id", "classification").
		Where("doc_id IN ? AND classification = ?", ids, "secret").
		Find(&classified).Error; err == nil {
		for _, row := range classified {
			secret[row.DocID] = true
		}
	}
	// 文档 → 挂接节点（可能多处）
	var nodes []model.KnowledgeNode
	_ = s.db.Where("document_id IN ? AND trashed_at IS NULL", ids).Find(&nodes)
	nodesByDoc := map[uuid.UUID][]model.KnowledgeNode{}
	for _, n := range nodes {
		if n.DocumentID == nil {
			continue
		}
		nodesByDoc[*n.DocumentID] = append(nodesByDoc[*n.DocumentID], n)
	}
	filter := s.newSearchPermissionFilter(userID)
	out := make([]model.CanvasDocument, 0, len(docs))
	for _, doc := range docs {
		if !filter.allow(doc, secret[doc.ID]).readable {
			continue
		}
		linked := nodesByDoc[doc.ID]
		if len(linked) == 0 {
			// 散落文档：成员级 allow 已通过即可
			out = append(out, doc)
			continue
		}
		visible := false
		for _, n := range linked {
			if s.nodeVisible(userID, n) {
				visible = true
				break
			}
		}
		if !visible {
			continue
		}
		out = append(out, doc)
	}
	return out
}

// filterAskAnswersByPermission 对已成答案再做一次文档级过滤（语义合并后兜底）。
func (s *KnowledgeService) filterAskAnswersByPermission(userID uuid.UUID, answers []KnowledgeAnswer) []KnowledgeAnswer {
	if len(answers) == 0 {
		return answers
	}
	ids := make([]uuid.UUID, 0, len(answers))
	for _, a := range answers {
		id, err := uuid.Parse(a.DocumentID)
		if err != nil {
			continue
		}
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return nil
	}
	var docs []model.CanvasDocument
	if err := s.db.Where("id IN ?", ids).Find(&docs).Error; err != nil {
		return nil
	}
	allowed := map[string]bool{}
	for _, d := range s.filterAskDocsByPermission(userID, docs) {
		allowed[d.ID.String()] = true
	}
	out := make([]KnowledgeAnswer, 0, len(answers))
	for _, a := range answers {
		if allowed[a.DocumentID] {
			out = append(out, a)
		}
	}
	return out
}
