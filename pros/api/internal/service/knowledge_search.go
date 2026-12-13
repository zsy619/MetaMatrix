package service

// 知识库检索：超时降级 + 消除 N+1 查询。
//
// 之前 searchSpaceExtended 有三个问题：
//  1. 全文命中靠 `LOWER(content_text) LIKE '%kw%'` 全表扫描 kb_documents，
//     文档一多就会把请求拖到十几秒，前端只能干等；
//  2. 每条结果都单独查一次作者名、一次正文（snippet）、一次字数，
//     limit=30 就是 90 次往返；
//  3. 没有任何降级策略，超时后直接失败。
//
// 现在：
//  - 主查询带超时（knowledgeSearchTimeout），超时后自动降级为「只按标题命中」，
//    并在结果里标记 degraded，前端可提示用户；
//  - 作者、正文片段、字数都改成批量查（3 次查询拿齐），snippet 在内存里算。

import (
	"context"
	"errors"
	"log"
	"sort"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// knowledgeSearchTimeout 是单次检索的墙钟上限。
// 超过就降级为只按标题命中，宁可少召回也不让用户一直转圈。
// 做成变量是为了测试里能压到极小值来验证降级路径。
var knowledgeSearchTimeout = 2 * time.Second

// knowledgeSearchFallbackTimeout 是降级检索（只扫标题）的墙钟上限。
// 降级路径不扫正文，速度快得多，给的预算比全量路径宽一些。
var knowledgeSearchFallbackTimeout = 3 * time.Second

// ilike 返回"不区分大小写包含"的 SQL 片段。
//
// Postgres：`<col> ILIKE`，能命中 pg_trgm 的 GIN 索引；
// 其它方言（单测用的 SQLite）：`LOWER(<col>) LIKE`，语义等价但走不了索引。
func (s *KnowledgeService) ilike(col string) string {
	if s != nil && s.db != nil && strings.EqualFold(s.db.Dialector.Name(), "postgres") {
		return col + " ILIKE"
	}
	return "LOWER(" + col + ") LIKE"
}

// isPostgres 报告当前连接是不是 PostgreSQL。
//
// PostgreSQL 侧用 ILIKE（能命中 pg_trgm 的 GIN 索引），
// SQLite（单测）退回 LOWER(...) LIKE —— 语义等价但走不了索引。
func (s *KnowledgeService) isPostgres() bool {
	return s != nil && s.db != nil && strings.EqualFold(s.db.Dialector.Name(), "postgres")
}

// likeArg 构造「包含」的匹配参数。
//
// PostgreSQL 侧转义 % _ \（ILIKE 默认以 \ 为转义符），避免用户搜 "%" 匹配到全部；
// SQLite 侧不转义（LOWER(x) LIKE 没有 ESCAPE 子句，转义反而会变成字面反斜杠）。
func (s *KnowledgeService) likeArg(term string) string {
	term = strings.ToLower(term)
	if s.isPostgres() {
		return "%" + escapeLike(term) + "%"
	}
	return "%" + term + "%"
}

// searchSpaceExtendedCtx 检索节点与文档。fullText=false 时只按标题类字段命中（降级模式）。
func (s *KnowledgeService) searchSpaceExtendedCtx(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	f KnowledgeSearchFilter,
	fullText bool,
) ([]KnowledgeSearchHit, error) {
	return s.searchSpaceExtendedDSLCtx(ctx, ownerID, projectID, f, fullText, nil)
}

// searchSpaceExtendedDSLCtx 是检索主实现。
//
// dsl 非 nil 时整棵条件树会被编译成一条 SQL 布尔表达式直接下推到数据库，
// 不再走「先查一批再在内存里过滤」的老路（老的布尔过滤见 filterSearchHits）。
func (s *KnowledgeService) searchSpaceExtendedDSLCtx(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	f KnowledgeSearchFilter,
	fullText bool,
	dsl *SearchNode,
) ([]KnowledgeSearchHit, error) {
	if projectID != nil {
		if err := s.assertSpaceAccess(ownerID, *projectID, SpaceRoleViewer); err != nil {
			return nil, err
		}
	}
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 30
	}
	rawQuery := f.Query
	// 条 051：两条检索路径（项目内检索 / 全局检索）统一用 DSL 解析。
	//
	// 之前这里用的是另一套解析器（knowledge_workspace.go 的 title:/tag:/from:），
	// 于是同一个检索串在两个入口有两种语义，
	// 而且老解析器不认识 OR / NOT / 排除 / 前缀，
	// 老路径还会把整串当成一个 ILIKE 模式（"%预算 OR 费用%"）→ 永远搜不到。
	//
	// 现在统一走 ParseSearchDSL：语法一套，语义一致。
	if dsl == nil && strings.TrimSpace(f.Query) != "" {
		parsed, err := ParseSearchDSL(f.Query)
		if err == nil {
			dsl = parsed
		}
		// 解析失败（语法错误）时退回原路径：
		// 至少还能按整串做模糊匹配，比直接报错更宽容。
	}
	query := strings.TrimSpace(f.Query)
	// matchTerms 是「用于截片段的关键词」：取条件树里的关键词。
	var matchTerms []string
	if dsl != nil {
		matchTerms = searchDSLTerms(dsl)
	} else if query != "" {
		matchTerms = []string{query}
	}
	matchTerm := ""
	if len(matchTerms) > 0 {
		matchTerm = matchTerms[0]
	}
	db := s.db.WithContext(ctx)
	// Postgres 用 ILIKE（能命中 pg_trgm 索引）；SQLite（单测）退回 LOWER(...) LIKE。
	titleMatch := s.ilike("title")
	summaryMatch := s.ilike("summary")
	aliasMatch := s.ilike("alias")
	pinyinMatch := s.ilike("pinyin")
	contentMatch := s.ilike("content_text")
	commentMatch := s.ilike("content")

	q := db.Where("trashed_at IS NULL")
	if projectID != nil {
		q = q.Where("project_id = ?", *projectID)
	} else {
		ids, err := s.accessibleProjectIDs(ownerID)
		if err != nil {
			return nil, err
		}
		if len(ids) == 0 {
			return []KnowledgeSearchHit{}, nil
		}
		q = q.Where("project_id IN ?", ids)
	}
	if f.SpaceID != nil {
		// 知识库内检索：只在该知识库的节点里找，
		// 否则「在当前知识库里搜」却搜出别的库的内容，会让人以为串库了。
		q = q.Where("space_id = ?", *f.SpaceID)
	}
	q = s.excludeArchivedSpaces(q, false)
	if f.FolderID != nil && projectID != nil {
		ids := s.folderSubtreeIDs(*projectID, *f.FolderID)
		if len(ids) == 0 {
			return []KnowledgeSearchHit{}, nil
		}
		q = q.Where("id IN ?", ids)
	}
	if f.NodeType != "" {
		q = q.Where("node_type = ?", f.NodeType)
	}
	if f.AuthorID != "" {
		author, err := uuid.Parse(f.AuthorID)
		if err != nil {
			return nil, ErrValidation
		}
		q = q.Where("created_by = ?", author)
	}
	if dsl != nil {
		// 整棵条件树编译成一条 SQL 布尔表达式，AND/OR/NOT 全部在数据库里求值。
		clause, args := newSearchCompiler(s, fullText, false, projectID).compile(dsl)
		if clause == "" {
			return []KnowledgeSearchHit{}, nil
		}
		q = q.Where(clause, args...)
	}
	if f.From != nil {
		q = q.Where("updated_at >= ?", *f.From)
	}
	if f.To != nil {
		q = q.Where("updated_at <= ?", *f.To)
	}
	if query != "" && dsl == nil {
		// 没有 DSL（解析失败或空查询）：按整串做模糊匹配。
		// 拼音列由前端用 pinyin-pro 生成，中文场景可直接按拼音或首字母命中。
		//
		// 用 ILIKE（而不是 LOWER(x) LIKE）：ILIKE 能命中 pg_trgm 的 GIN 索引，
		// 避免大表全表扫描；相关索引由 ensureKnowledgeSearchIndexes 建。
		tLike := s.likeArg(query)
		cond := titleMatch + " ? OR " + summaryMatch + " ? OR " + aliasMatch + " ? OR " + pinyinMatch + " ?"
		condArgs := []any{tLike, tLike, tLike, tLike}
		if fullText {
			// 正文与评论命中要扫 kb_documents.content_text，是最贵的一段，
			// 只有在全量模式下才拼进去。
			cond += " OR document_id IN (SELECT id FROM kb_documents WHERE " + contentMatch + " ?)" +
				" OR document_id IN (SELECT doc_id FROM kb_comments WHERE " + commentMatch + " ?)"
			condArgs = append(condArgs, tLike, tLike)
		}
		q = q.Where("("+cond+")", condArgs...)
	}
	if !f.IncludeArchived {
		q = q.Where("archived_at IS NULL")
	}
	// 条 063：权限过滤在 SQL 之后做，所以这里要多取一些候选，
	// 否则「取 limit 条 → 过滤掉几条」会让结果不足 limit 且不回补。
	// 三倍余量：过滤 + hidden 块剔除（后者也会丢命中）都要留空间。
	fetchLimit := f.Limit * 3
	if fetchLimit < f.Limit {
		// limit 为负数时按 0 处理，避免算出负的 Limit。
		fetchLimit = 0
	}
	var nodes []model.KnowledgeNode
	if err := q.Order("updated_at DESC").Limit(fetchLimit).Find(&nodes).Error; err != nil {
		return nil, err
	}
	// 条 053：候选取回来后按相关性分排序。
	// 之前只按 updated_at DESC 排 —— 检索结果与「相关程度」完全无关，
	// 标题命中「预算」的文档会被正文里偶然出现「预算」的、
	// 但更新更近的文档挤下去。
	// 分数要在拿到正文后才能算，所以放在这里（SQL 里算不了正文子串匹配）。
	relTerms := searchRelevanceTerms(dsl, query)
	nodeScores := map[string]float64{}
	if len(relTerms) > 0 {
		bodies := s.docBodies(ownerID, nodeDocIDs(nodes))
		for i := range nodes {
			score := s.nodeRelevance(nodes[i], bodies, relTerms)
			nodeScores[nodes[i].ID.String()] = score
		}
		sort.SliceStable(nodes, func(i, j int) bool {
			si, sj := nodeScores[nodes[i].ID.String()], nodeScores[nodes[j].ID.String()]
			if si != sj {
				return si > sj
			}
			return nodes[i].UpdatedAt.After(nodes[j].UpdatedAt)
		})
	}

	hits := make([]KnowledgeSearchHit, 0, len(nodes))
	docIDs := make([]uuid.UUID, 0, len(nodes))
	for _, n := range nodes {
		// 私有节点（visibility=private 且不在名单内）对无权用户不可见，
		// 搜索结果同样不能泄漏它的标题。
		if !s.nodeVisible(ownerID, n) {
			continue
		}
		// 不在这里按 limit 截断：后面还有权限二次过滤与 hidden 块剔除，
		// 提前截断会让最终结果不足 limit 条。这里只做软上限，避免候选过多。
		if len(hits) >= fetchLimit {
			break
		}
		hit := KnowledgeSearchHit{
			NodeID:    n.ID.String(),
			Title:     n.Title,
			Summary:   n.Summary,
			Score:     nodeScores[n.ID.String()],
			NodeType:  n.NodeType,
			AuthorID:  authorID(n.CreatedBy),
			Tags:      n.Alias,
			UpdatedAt: n.UpdatedAt,
		}
		if n.SpaceID != nil {
			hit.SpaceID = n.SpaceID.String()
		}
		if n.DocumentID != nil {
			hit.DocumentID = n.DocumentID.String()
			docIDs = append(docIDs, *n.DocumentID)
		}
		hits = append(hits, hit)
	}

	// 未挂进目录的文档也要能被搜到（跨类型检索）。
	if query != "" || dsl != nil {
		// 散落文档：按项目 ACL 收口（有权项目内可见），不再仅限本人 owner_user_id。
		docQ := db
		if dsl != nil {
			// 散落文档没有节点行，按 kb_documents 的列重新编译一份条件。
			clause, args := newSearchCompiler(s, fullText, true, projectID).compile(dsl)
			if clause != "" {
				docQ = docQ.Where(clause, args...)
			}
		} else {
			// 没有 DSL（只有空查询或解析失败）：按整串做模糊匹配。
			if query != "" {
				if fullText {
					docQ = docQ.Where(contentMatch+" ?", s.likeArg(query))
				} else {
					docQ = docQ.Where(titleMatch+" ?", s.likeArg(query))
				}
			}
		}
		if projectID != nil {
			docQ = docQ.Where("project_id = ?", *projectID)
		} else {
			ids, err := s.accessibleProjectIDs(ownerID)
			if err != nil {
				return nil, err
			}
			if len(ids) == 0 {
				return hits, nil
			}
			docQ = docQ.Where("project_id IN ?", ids)
		}
		docQ = s.excludeArchivedSpaces(docQ, true)
		// 归档节点的文档不能从「未挂目录」这条路漏回来。
		if !f.IncludeArchived {
			docQ = docQ.Where(`id NOT IN (
				SELECT document_id FROM kb_nodes
				WHERE document_id IS NOT NULL AND archived_at IS NOT NULL AND trashed_at IS NULL
			)`)
		}
		var loose []model.CanvasDocument
		// 与节点查询同理：权限过滤在后，这里要多取候选。
		if err := docQ.Order("updated_at DESC").Limit(fetchLimit).Find(&loose).Error; err != nil {
			return nil, err
		}
		known := map[string]bool{}
		for _, hit := range hits {
			known[hit.DocumentID] = true
		}
		for _, doc := range loose {
			if len(hits) >= fetchLimit {
				break
			}
			if known[doc.ID.String()] {
				continue
			}
			hit := KnowledgeSearchHit{
				DocumentID: doc.ID.String(),
				Title:      doc.Title,
				NodeType:   "loose-" + doc.CanvasType,
				AuthorID:   doc.OwnerUserID.String(),
				UpdatedAt:  doc.UpdatedAt,
				Snippet:    snippetFromTerms(doc.ContentText, matchTerms),
				Words:      len([]rune(strings.TrimSpace(stripHTML(doc.ContentText)))),
			}
			// 条 053：散落文档也要算相关性分，
			// 否则它们永远排在节点命中后面（分数为 0）。
			if len(relTerms) > 0 {
				hit.Score = scoreRelevance(relevanceInput{
					Title: doc.Title,
					Body:  doc.ContentText,
				}, relTerms)
			}
			hits = append(hits, hit)
		}
	}

	// 作者名批量查（原来每条结果一次查询）。
	authors := s.userNames(hitAuthorIDs(hits))
	for i := range hits {
		if hits[i].AuthorID != "" {
			hits[i].Author = authors[hits[i].AuthorID]
		}
	}

	// 正文批量查：一次拿齐 content_text，snippet 与字数都在内存里算。
	docs := s.docBodies(ownerID, docIDs)
	for i := range hits {
		docID := hits[i].DocumentID
		if docID == "" {
			continue
		}
		body, ok := docs[docID]
		if !ok {
			continue
		}
		hits[i].Snippet = snippetFromTerms(body, matchTerms)
		hits[i].Words = len([]rune(strings.TrimSpace(stripHTML(body))))
	}

	s.fillSpaceNames(hits)
	s.fillFolderPaths(hits)
	s.attachCommentAnchors(hits, matchTerm)

	// 权限二次过滤：SQL 跑完到结果返回之间，成员资格 / 密级可能刚变。
	// 命中里带着标题与正文片段，越权就是实质泄露，所以返回前再判一次。
	hits, droppedByPermission := s.filterSearchHitsByPermission(ownerID, hits)
	if droppedByPermission > 0 {
		log.Printf("knowledge search dropped %d hit(s) by permission for user %s", droppedByPermission, ownerID)
	}

	// 条 50：非所有者/管理员看不到 hidden 块——摘要剔除隐藏正文；
	// 若关键词只命中隐藏段则丢掉该命中（标题/摘要/标签/评论命中仍保留）。
	hits = s.redactSearchHitsForHiddenBlocks(ownerID, hits, matchTerms)

	// 条 053：按相关性排序必须在**截断之前**。
	// 否则「先取前 limit 条（按更新时间）再排序」等于按更新时间取前 limit 条，
	// 相关性再高也排不进去。
	if f.Sort != "word" && f.Sort != "title" && len(relTerms) > 0 {
		sort.SliceStable(hits, func(i, j int) bool {
			if hits[i].Score != hits[j].Score {
				return hits[i].Score > hits[j].Score
			}
			return hits[i].UpdatedAt.After(hits[j].UpdatedAt)
		})
	}

	// 条 063：过滤完成后再按 limit 截断。
	// 之前是先截断到 limit 再过滤，越权命中被剔掉后不回补，
	// 结果条数会少于 limit（用户会看到「明明有更多却搜不出来」）。
	// 现在多取了候选，过滤后仍能凑满 limit 条。
	if len(hits) > f.Limit {
		hits = hits[:f.Limit]
	}

	switch f.Sort {
	case "word":
		sort.SliceStable(hits, func(i, j int) bool { return hits[i].Words > hits[j].Words })
	case "title":
		sort.SliceStable(hits, func(i, j int) bool { return hits[i].Title < hits[j].Title })
	}
	if dsl != nil {
		// DSL 模式的条件已经在 SQL 里求过值，不能再套老的内存布尔过滤，
		// 否则 OR/NOT 语义会被老的 AND 语义二次裁掉。
		return hits, nil
	}
	// 条 051：DSL 模式的条件已经在 SQL 里求过值，不能再套老的内存布尔过滤，
	// 否则 OR/NOT 语义会被老的 AND 语义二次裁掉。
	if dsl != nil {
		return hits, nil
	}
	return filterSearchHits(rawQuery, hits), nil
}

// attachCommentAnchors 给命中了评论正文的结果带上评论 id。
func (s *KnowledgeService) attachCommentAnchors(hits []KnowledgeSearchHit, query string) {
	query = strings.TrimSpace(query)
	if query == "" {
		return
	}
	like := "%" + strings.ToLower(query) + "%"
	for i := range hits {
		if hits[i].DocumentID == "" {
			continue
		}
		var ids []string
		err := s.db.Table("kb_comments").
			Where("doc_id = ? AND "+s.ilike("content")+" ?", hits[i].DocumentID, like).
			Limit(1).Pluck("id", &ids).Error
		if err != nil || len(ids) == 0 {
			continue
		}
		hits[i].CommentID = ids[0]
	}
}

// fillSpaceNames 按知识库 id 补上名称，检索结果才能按库分组。
func (s *KnowledgeService) fillSpaceNames(hits []KnowledgeSearchHit) {
	cache := map[string]string{}
	for i := range hits {
		id := hits[i].SpaceID
		if id == "" {
			continue
		}
		name, ok := cache[id]
		if !ok {
			var names []string
			if err := s.db.Table("kb_spaces").Where("id = ?", id).Limit(1).Pluck("name", &names).Error; err != nil || len(names) == 0 {
				name = ""
			} else {
				name = names[0]
			}
			cache[id] = name
		}
		hits[i].SpaceName = name
	}
}

// usersByName 按显示名、邮箱或邮箱前缀精确匹配用户（不区分大小写），供 from: 语法使用。
func (s *KnowledgeService) usersByName(name string) []uuid.UUID {
	name = strings.ToLower(strings.TrimSpace(name))
	if name == "" {
		return nil
	}
	var rows []model.User
	if err := s.db.Select("id", "display_name", "email").
		Where("LOWER(display_name) = ? OR LOWER(email) = ? OR LOWER(email) LIKE ?", name, name, name+"@%").
		Limit(20).Find(&rows).Error; err != nil {
		return nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, u := range rows {
		ids = append(ids, u.ID)
	}
	return ids
}

// hitAuthorIDs 收集结果里出现过的作者 ID（去重）。
func hitAuthorIDs(hits []KnowledgeSearchHit) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	out := make([]uuid.UUID, 0, len(hits))
	for _, hit := range hits {
		if hit.AuthorID == "" {
			continue
		}
		id, err := uuid.Parse(hit.AuthorID)
		if err != nil || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

// userNames 批量取作者显示名，返回 userID → 显示名。
func (s *KnowledgeService) userNames(ids []uuid.UUID) map[string]string {
	out := map[string]string{}
	if len(ids) == 0 {
		return out
	}
	var rows []model.User
	if err := s.db.Select("id", "display_name", "email").
		Where("id IN ?", ids).Find(&rows).Error; err != nil {
		return out
	}
	for _, u := range rows {
		name := u.DisplayName
		if name == "" {
			name = u.Email
		}
		out[u.ID.String()] = name
	}
	return out
}

// docBodies 批量取本人文档的正文，返回 documentID → content_text。
func (s *KnowledgeService) docBodies(ownerID uuid.UUID, ids []uuid.UUID) map[string]string {
	out := map[string]string{}
	if len(ids) == 0 {
		return out
	}
	var rows []model.CanvasDocument
	if err := s.db.Select("id", "content_text").
		Where("owner_user_id = ? AND id IN ?", ownerID, ids).
		Find(&rows).Error; err != nil {
		return out
	}
	for _, doc := range rows {
		out[doc.ID.String()] = doc.ContentText
	}
	return out
}

// snippetFromText 从正文里截取命中关键词的一段文字。
func snippetFromText(contentText, query string) string {
	text := strings.TrimSpace(stripHTML(contentText))
	if text == "" {
		return ""
	}
	if query == "" {
		return truncateRunes(text, 120)
	}
	if idx := strings.Index(strings.ToLower(text), strings.ToLower(query)); idx >= 0 {
		start := idx - 40
		if start < 0 {
			start = 0
		}
		return truncateRunes(text[start:], 160)
	}
	return truncateRunes(text, 120)
}

// snippetFromTerms 从正文里截取命中任一关键词的一段文字。
//
// 与 snippetFromText 的区别：一次给多个词（DSL 的关键词列表），
// 按出现顺序挑第一个真正命中的词来定位。
func snippetFromTerms(contentText string, terms []string) string {
	text := strings.TrimSpace(stripHTML(contentText))
	if text == "" {
		return ""
	}
	if len(terms) == 0 {
		return truncateRunes(text, 120)
	}
	lower := strings.ToLower(text)
	for _, t := range terms {
	t = strings.TrimSpace(t)
		if t == "" {
			continue
		}
		if idx := strings.Index(lower, strings.ToLower(t)); idx >= 0 {
			start := idx - 40
			if start < 0 {
				start = 0
			}
			return truncateRunes(text[start:], 160)
		}
	}
	return truncateRunes(text, 120)
}

// searchSpaceExtendedTimeout 检索入口：超时后降级为只按标题命中。
func (s *KnowledgeService) searchSpaceExtendedTimeout(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	f KnowledgeSearchFilter,
) ([]KnowledgeSearchHit, error) {
	return s.searchSpaceExtendedTimeoutDSL(ctx, ownerID, projectID, f, nil)
}

// searchSpaceExtendedTimeoutDSL 是带 DSL 的检索入口：超时后降级为只按标题类字段命中。
func (s *KnowledgeService) searchSpaceExtendedTimeoutDSL(
	ctx context.Context,
	ownerID uuid.UUID,
	projectID *uuid.UUID,
	f KnowledgeSearchFilter,
	dsl *SearchNode,
) ([]KnowledgeSearchHit, error) {
	runCtx, cancel := context.WithTimeout(ctx, knowledgeSearchTimeout)
	defer cancel()
	hits, err := s.searchSpaceExtendedDSLCtx(runCtx, ownerID, projectID, f, true, dsl)
	if err == nil {
		return hits, nil
	}
	if !errors.Is(err, context.DeadlineExceeded) && !errors.Is(runCtx.Err(), context.DeadlineExceeded) {
		return nil, err
	}
	// 全文扫正文太慢：降级为只按标题命中，宁可少召回也不让请求挂死。
	fallbackCtx, fallbackCancel := context.WithTimeout(context.Background(), knowledgeSearchFallbackTimeout)
	defer fallbackCancel()
	fallbackHits, fallbackErr := s.searchSpaceExtendedDSLCtx(fallbackCtx, ownerID, projectID, f, false, dsl)
	if fallbackErr != nil {
		return nil, fallbackErr
	}
	for i := range fallbackHits {
		fallbackHits[i].Degraded = true
	}
	return fallbackHits, nil
}

// folderSubtreeIDs 返回文件夹自身和未删除的子孙。文件夹不在目录里时为空。
func (s *KnowledgeService) folderSubtreeIDs(projectID, folderID uuid.UUID) []uuid.UUID {
	type row struct {
		ID       uuid.UUID
		ParentID *uuid.UUID
	}
	var nodes []row
	if err := s.db.Table("kb_nodes").Select("id, parent_id").
		Where("project_id = ? AND trashed_at IS NULL", projectID).Find(&nodes).Error; err != nil {
		return nil
	}
	byParent := map[uuid.UUID][]uuid.UUID{}
	found := false
	for _, n := range nodes {
		if n.ID == folderID {
			found = true
		}
		if n.ParentID != nil {
			byParent[*n.ParentID] = append(byParent[*n.ParentID], n.ID)
		}
	}
	if !found {
		return nil
	}
	out := []uuid.UUID{folderID}
	var walk func(uuid.UUID)
	walk = func(id uuid.UUID) {
		for _, child := range byParent[id] {
			out = append(out, child)
			walk(child)
		}
	}
	walk(folderID)
	return out
}

// excludeArchivedSpaces 让已归档知识库里的文档不再出现在全项目搜索里。
// 表还不存在时保持原查询，避免把检索语句做失败。
func (s *KnowledgeService) excludeArchivedSpaces(q *gorm.DB, documents bool) *gorm.DB {
	if s.db == nil || !s.db.Migrator().HasTable("kb_spaces") {
		return q
	}
	if documents {
		return q.Where(`id NOT IN (
			SELECT n.document_id FROM kb_nodes n
			WHERE n.document_id IS NOT NULL
				AND n.space_id IN (SELECT id FROM kb_spaces WHERE archived_at IS NOT NULL)
				AND n.document_id NOT IN (
					SELECT n2.document_id FROM kb_nodes n2
					WHERE n2.document_id IS NOT NULL
						AND (n2.space_id IS NULL OR n2.space_id NOT IN (SELECT id FROM kb_spaces WHERE archived_at IS NOT NULL))
				)
		)`)
	}
	return q.Where(`space_id IS NULL OR space_id NOT IN (SELECT id FROM kb_spaces WHERE archived_at IS NOT NULL)`)
}
