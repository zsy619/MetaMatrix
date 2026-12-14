package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"sort"
	"strings"
	"time"

	"metamatrix/api/internal/ai"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// 知识库 6.0 智能化：写作补全（103）、录音转写与字幕转文档（104）、
// 会议纪要（105）、向量检索召回（106）。
//
// 所有能力都遵循同一原则：配置了外部模型就走模型，没配置就本地降级，
// 功能不因缺少外部服务而消失。

const (
	// chunkSize 是一个向量切片的目标字数。
	chunkSize = 420
	// embedDim 是本地哈希嵌入的维度。
	embedDim = 256
)

// SetAIClient 注入 AI 客户端。没调用时所有能力走本地降级。
func (s *KnowledgeService) SetAIClient(c *ai.Client) { s.ai = c }

// AIEnabled 报告外部模型是否已配置。
func (s *KnowledgeService) AIEnabled() bool { return s.ai != nil && s.ai.Enabled() }

// AIClient 返回注入的 AI 客户端（调用前先检查 AIEnabled）。
func (s *KnowledgeService) AIClient() *ai.Client { return s.ai }

// aiMode 返回当前模式：ai 或 local。
func (s *KnowledgeService) aiMode() string {
	if s.ai != nil && s.ai.Enabled() {
		return "ai"
	}
	return "local"
}

// ---------------------------------------------------------------- 写作补全（103）

// WritingSuggestion 是一次写作补全的结果。
type WritingSuggestion struct {
	Text string `json:"text"`
	// Mode 是 ai（模型生成）或 local（从知识库里找到的参考句）。
	Mode string `json:"mode"`
	// Source 是参考句的出处文档标题（local 模式）。
	Source string `json:"source"`
	// AIGenerated 为 true 表示这段文字是模型生成的，前端插入时要打标记。
	AIGenerated bool `json:"aiGenerated"`
	// SensitiveKinds 是这段文字里命中的敏感信息类别（手机号 / 身份证 / 银行卡…）。
	//
	// 模型续写同样可能编出看似真实的号码：本地参考句来自自己的文档，
	// 模型输出则完全不可信，所以两者都扫，前端据此提醒。
	SensitiveKinds []string `json:"sensitiveKinds,omitempty"`
	// SnapshotVersionID 是「AI 改写前」的正文快照版本 id（清单 015）。
	// 前端插入 AI 文字后可用它一键撤回；为空表示这次没落快照（本地模式或无改动）。
	SnapshotVersionID string `json:"snapshotVersionId,omitempty"`
}

// aiSnapshotLabel 是 AI 改写前快照的版本备注，便于在历史版本里识别与筛选。
const aiSnapshotLabel = "ai-snapshot"

// snapshotBeforeAI 在 AI 改写前落一条完整正文快照（kb_doc_versions）。
//
// 为什么复用历史版本表而不是新表：这条快照的语义就是「某次改动前的正文」，
// 与历史版本完全一致，能直接复用现有的列表 / 对比 / 分节回写能力。
// 落库失败只返回空 id，不影响本次建议生成（快照是回退手段，不是前置条件）。
func (s *KnowledgeService) snapshotBeforeAI(doc *model.CanvasDocument, source string) string {
	if doc == nil {
		return ""
	}
	html := documentHTML(doc)
	if strings.TrimSpace(html) == "" {
		return ""
	}
	label := aiSnapshotLabel
	if source = strings.TrimSpace(source); source != "" {
		label = aiSnapshotLabel + ":" + truncateRunes(source, 24)
	}
	row := &model.KnowledgeDocVersion{
		ID:           uuid.New(),
		DocumentID:   doc.ID,
		Title:        doc.Title,
		HTML:         html,
		AuthorUserID: doc.OwnerUserID,
		SaveVersion:  doc.SaveVersion,
		Label:        label,
		CreatedAt:    time.Now().UTC(),
	}
	if err := s.db.Create(row).Error; err != nil {
		return ""
	}
	return row.ID.String()
}

// sensitiveKindsOf 扫一段文字里的敏感信息类别（去重、保持顺序）。
func sensitiveKindsOf(text string) []string {
	hits := ScanSensitive(text)
	if len(hits) == 0 {
		return nil
	}
	seen := map[string]bool{}
	kinds := make([]string, 0, len(hits))
	for _, hit := range hits {
		if hit.Kind == "" || seen[hit.Kind] {
			continue
		}
		seen[hit.Kind] = true
		kinds = append(kinds, hit.Kind)
	}
	return kinds
}

// SuggestWriting 给出下一句写作建议。
//
// AI 模式：把当前段落喂给模型，让它续写一句。
// 本地模式：在本人其它文档里找与当前段落关键词重合的句子作为参考，
// 没有模型也能用。
func (s *KnowledgeService) SuggestWriting(ctx context.Context, ownerID, docID uuid.UUID, paragraph string) (*WritingSuggestion, error) {
	doc, err := s.docs().GetOwned(ownerID, docID)
	if err != nil {
		return nil, err
	}
	paragraph = strings.TrimSpace(paragraph)
	if paragraph == "" {
		paragraph = truncateRunes(strings.TrimSpace(stripHTML(doc.ContentText)), 200)
	}
	if s.ai != nil && s.ai.Enabled() {
		prompt := "文档标题：" + doc.Title + "\n" +
			"当前段落：" + paragraph + "\n" +
			"请续写一句话（不超过 40 字），直接给出正文。"
		out, err := s.ai.Complete(ctx, prompt, 120)
		if err == nil && strings.TrimSpace(out) != "" {
			text := strings.TrimSpace(out)
			return &WritingSuggestion{
				Text:              text,
				Mode:              "ai",
				AIGenerated:       true,
				SensitiveKinds:    sensitiveKindsOf(text),
				SnapshotVersionID: s.snapshotBeforeAI(doc, "ai"),
			}, nil
		}
	}
	ref, title := s.referenceSentence(ownerID, docID, paragraph)
	if ref == "" {
		return &WritingSuggestion{Text: "", Mode: "local"}, nil
	}
	return &WritingSuggestion{
		Text:              ref,
		Mode:              "local",
		Source:            title,
		SensitiveKinds:    sensitiveKindsOf(ref),
		SnapshotVersionID: s.snapshotBeforeAI(doc, "local"),
	}, nil
}

// StreamWriting 流式写作建议（清单 016）：边收边回调，首块到达时才落快照。
//
// 与 SuggestWriting 的关系：同一套 prompt 与降级策略，只是把一次性返回换成增量回调。
// 快照延迟到第一块才写，避免「模型失败但历史里多出一条空快照」。
func (s *KnowledgeService) StreamWriting(ctx context.Context, ownerID, docID uuid.UUID, paragraph string, onDelta func(string) error) (string, error) {
	doc, err := s.docs().GetOwned(ownerID, docID)
	if err != nil {
		return "", err
	}
	paragraph = strings.TrimSpace(paragraph)
	if paragraph == "" {
		paragraph = truncateRunes(strings.TrimSpace(stripHTML(doc.ContentText)), 200)
	}
	snapshotID := ""
	emit := func(delta string) error {
		if delta == "" {
			return nil
		}
		if snapshotID == "" {
			snapshotID = s.snapshotBeforeAI(doc, "ai-stream")
		}
		return onDelta(delta)
	}
	if s.ai != nil && s.ai.Enabled() {
		prompt := "文档标题：" + doc.Title + "\n" +
			"当前段落：" + paragraph + "\n" +
			"请续写一句话（不超过 40 字），直接给出正文。"
		if err := s.ai.CompleteStream(ctx, prompt, 120, emit); err == nil {
			return snapshotID, nil
		}
	}
	// 模型不可用 / 失败：退回本地参考句，一次吐出。
	if ref, _ := s.referenceSentence(ownerID, docID, paragraph); ref != "" {
		if err := emit(ref); err != nil {
			return snapshotID, err
		}
	}
	return snapshotID, nil
}

// referenceSentence 在本人其它文档里找与当前段落最相关的一句话。
func (s *KnowledgeService) referenceSentence(ownerID, docID uuid.UUID, paragraph string) (string, string) {
	terms := map[string]bool{}
	for _, t := range tokenize(paragraph) {
		terms[t] = true
	}
	if len(terms) == 0 {
		return "", ""
	}
	var docs []model.CanvasDocument
	if err := s.db.Select("id, title, content_text").
		Where("owner_user_id = ? AND id <> ? AND deleted_at IS NULL", ownerID, docID).
		Limit(200).Find(&docs).Error; err != nil {
		return "", ""
	}
	best, bestTitle, bestScore := "", "", 0
	for _, d := range docs {
		for _, sentence := range splitSentences(strings.TrimSpace(stripHTML(d.ContentText))) {
			score := 0
			for _, t := range tokenize(sentence) {
				if terms[t] {
					score++
				}
			}
			if score > bestScore && len([]rune(sentence)) >= 8 {
				bestScore, best, bestTitle = score, sentence, d.Title
			}
		}
	}
	return best, bestTitle
}

// ---------------------------------------------------------------- 向量检索（106）

// SemanticHit 是一条向量召回结果。
type SemanticHit struct {
	DocumentID string  `json:"documentId"`
	Title      string  `json:"title"`
	Snippet    string  `json:"snippet"`
	Score      float64 `json:"score"`
}

// chunkHash 算切片文本的哈希（清单 058）。
//
// 用 SHA-256 而不是简单求和：切片文本可能重复，
// 哈希必须唯一标识「内容完全相同」，否则会误判成没变。
func chunkHash(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// IndexDocChunks 重建一篇文档的向量索引。
//
// 切片按段落合并到约 chunkSize 字；每片算一个向量。
// 外部模型可用时用真嵌入，否则用本地哈希嵌入（字符二元组 TF，256 维）。
//
// 清单 058：**增量** —— 只重算内容变了的切片。
// 之前每次都「全删 + 全量重算」，外部 embedding 是按调用计费的，
// 等于每保存一次就按全文再付一次钱。现在按 content_hash 比对：
// 没变的切片保留原向量，变的才重新嵌入。
func (s *KnowledgeService) IndexDocChunks(ctx context.Context, ownerID, projectID, docID uuid.UUID) (int, error) {
	doc, err := s.docs().GetOwned(ownerID, docID)
	if err != nil {
		return 0, err
	}
	text := strings.TrimSpace(stripHTML(doc.ContentText))
	chunks := splitChunks(text, chunkSize)
	now := time.Now().UTC()
	if len(chunks) == 0 {
		if err := s.db.Where("doc_id = ?", docID).Delete(&model.KnowledgeChunk{}).Error; err != nil {
			return 0, err
		}
		return 0, nil
	}
	// 已有切片：按 seq 找到「同一位置的那一片」，用于判断是否需要重算。
	//
	// 为什么按 seq 而不是按哈希匹配：同一位置的切片内容变了应该**原地更新**
	// （行 ID 不变），而不是删掉旧行、插入新行 —— 后者会让「这一片变没变」
	// 变成无法判断，也破坏下游按行引用的稳定性。
	var existing []model.KnowledgeChunk
	if err := s.db.Where("doc_id = ?", docID).Find(&existing).Error; err != nil {
		return 0, err
	}
	oldBySeq := make(map[int]model.KnowledgeChunk, len(existing))
	for _, row := range existing {
		oldBySeq[row.Seq] = row
	}
	// 1) 先算出每片的新哈希，标出哪些要重算。
	hashes := make([]string, len(chunks))
	needEmbed := make([]int, 0, len(chunks))
	for i, chunk := range chunks {
		hashes[i] = chunkHash(chunk)
		old, ok := oldBySeq[i]
		if ok && len(old.Embedding) > 0 && old.ContentHash == hashes[i] {
			continue // 内容没变：复用旧向量
		}
		needEmbed = append(needEmbed, i)
	}
	// 2) 只对需要重算的切片调嵌入。
	fresh := map[int][]float64{}
	if len(needEmbed) > 0 {
		pending := make([]string, 0, len(needEmbed))
		for _, i := range needEmbed {
			pending = append(pending, chunks[i])
		}
		vectors := s.embedChunks(ctx, pending)
		for k, i := range needEmbed {
			if k < len(vectors) {
				fresh[i] = vectors[k]
			}
		}
	}
	// 3) 写回：位置没变就复用旧行 ID；内容没变的直接沿用旧向量。
	rows := make([]model.KnowledgeChunk, 0, len(chunks))
	for i, chunk := range chunks {
		row := model.KnowledgeChunk{
			ID: uuid.New(), ProjectID: projectID, DocID: docID, Seq: i,
			Text: chunk, ContentHash: hashes[i], UpdatedAt: now,
		}
		old, existed := oldBySeq[i]
		if existed {
			row.ID = old.ID
			if old.ContentHash == hashes[i] && len(old.Embedding) > 0 {
				row.Embedding = old.Embedding
			} else {
				row.Embedding = mustJSONVector(fresh[i])
			}
		} else {
			row.Embedding = mustJSONVector(fresh[i])
		}
		rows = append(rows, row)
	}
	// 4) 清掉这次不存在的旧切片（文档变短了）。
	keep := make(map[uuid.UUID]struct{}, len(rows))
	for _, row := range rows {
		keep[row.ID] = struct{}{}
	}
	stale := make([]uuid.UUID, 0)
	for _, row := range existing {
		if _, ok := keep[row.ID]; !ok {
			stale = append(stale, row.ID)
		}
	}
	if len(stale) > 0 {
		if err := s.db.Where("id IN ?", stale).Delete(&model.KnowledgeChunk{}).Error; err != nil {
			return 0, err
		}
	}
	// 5) upsert：有 ID 的走更新（复用向量），没有的走插入。
	for _, row := range rows {
		if err := s.db.Save(&row).Error; err != nil {
			return 0, err
		}
	}
	return len(rows), nil
}

// indexSpaceChunks 给空间里最近的文档建向量索引。
func (s *KnowledgeService) indexSpaceChunks(ctx context.Context, ownerID, projectID uuid.UUID, limit int) error {
	var docs []model.CanvasDocument
	if err := s.db.Select("id").
		Where("project_id = ? AND canvas_type = 'doc' AND deleted_at IS NULL", projectID).
		Order("updated_at DESC").Limit(limit).Find(&docs).Error; err != nil {
		return err
	}
	for _, d := range docs {
		if _, err := s.IndexDocChunks(ctx, ownerID, projectID, d.ID); err != nil {
			continue
		}
	}
	return nil
}

// embedChunks 批量算向量：优先用外部模型，失败或未配置时本地兜底。
func (s *KnowledgeService) embedChunks(ctx context.Context, chunks []string) [][]float64 {
	if s.ai != nil && s.ai.Enabled() {
		if vectors, err := s.ai.Embed(ctx, chunks); err == nil && len(vectors) == len(chunks) {
			out := make([][]float64, len(vectors))
			for i, v := range vectors {
				out[i] = normalize(v)
			}
			return out
		}
	}
	out := make([][]float64, len(chunks))
	for i, c := range chunks {
		out[i] = localEmbed(c)
	}
	return out
}

// SemanticSearch 在空间内做向量召回。
func (s *KnowledgeService) SemanticSearch(ctx context.Context, ownerID, projectID uuid.UUID, query string, limit int, includeArchived bool) ([]SemanticHit, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return []SemanticHit{}, nil
	}
	var chunks []model.KnowledgeChunk
	if err := s.db.Where("project_id = ?", projectID).Find(&chunks).Error; err != nil {
		return nil, err
	}
	if len(chunks) == 0 {
		// 空间还没有向量索引：按需给最近更新的文档建索引。
		if err := s.indexSpaceChunks(ctx, ownerID, projectID, 30); err != nil {
			return []SemanticHit{}, nil
		}
		if err := s.db.Where("project_id = ?", projectID).Find(&chunks).Error; err != nil {
			return nil, err
		}
		if len(chunks) == 0 {
			return []SemanticHit{}, nil
		}
	}
	qvec := localEmbed(query)
	if s.ai != nil && s.ai.Enabled() {
		if vectors, err := s.ai.Embed(ctx, []string{query}); err == nil && len(vectors) == 1 {
			qvec = normalize(vectors[0])
		}
	}
	// 条 057：按向量维度分组，分别用对应维度的查询向量比较。
	//
	// 背景：cosine 只取前 min(len) 维，所以维度不同的向量**不能**直接比。
	// 旧实现不管维度就比：索引用 AI（1536 维）、查询时 AI 不可用退回本地哈希
	// （256 维）时，会拿 256 维去和 1536 维的前 256 维比，
	// 得到一个无意义的低分（实测 0.025），被当成「不相关」丢掉 ——
	// 表现就是「明明索引过却搜不到」。
	//
	// 现在按维度分组：
	//   - 256 维（本地哈希嵌入）用 localEmbed；
	//   - 其他维度（AI 嵌入）用 AI 查询向量；
	// 这样索引期与查询期用的模型不一致时，两批向量各自都能被正确比较。
	byDim := map[int][]model.KnowledgeChunk{}
	for _, c := range chunks {
		vec := decodeVector(c.Embedding)
		if len(vec) == 0 {
			continue
		}
		byDim[len(vec)] = append(byDim[len(vec)], c)
	}
	list := make([]scoredChunk, 0, len(chunks))
	for dim, group := range byDim {
		gq := queryVectorForDim(ctx, s, dim, query, qvec)
		if gq == nil {
			// 拿不到这个维度的查询向量，这一组整体跳过（宁可少召回也不给错分）。
			continue
		}
		for _, c := range group {
			vec := decodeVector(c.Embedding)
			list = append(list, scoredChunk{chunk: c, score: cosine(gq, vec)})
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].score > list[j].score })
	if len(list) > limit {
		list = list[:limit]
	}
	titles := map[uuid.UUID]string{}
	var docs []model.CanvasDocument
	s.db.Select("id, title").Where("id IN ?", chunkDocIDs(list)).Find(&docs)
	for _, d := range docs {
		titles[d.ID] = d.Title
	}
	out := make([]SemanticHit, 0, len(list))
	for _, item := range list {
		if item.score <= 0.01 {
			continue
		}
		out = append(out, SemanticHit{
			DocumentID: item.chunk.DocID.String(),
			Title:      titles[item.chunk.DocID],
			Snippet:    truncateRunes(item.chunk.Text, 160),
			Score:      item.score,
		})
	}
	if !includeArchived {
		out = s.dropArchivedOnlySemantic(projectID, out)
	}
	return out, nil
}

// dropArchivedOnlySemantic 去掉「目录里只剩归档节点」的文档。没挂进目录的文档留下。
func (s *KnowledgeService) dropArchivedOnlySemantic(projectID uuid.UUID, hits []SemanticHit) []SemanticHit {
	if len(hits) == 0 || s.db == nil {
		return hits
	}
	ids := make([]string, 0, len(hits))
	for _, hit := range hits {
		if hit.DocumentID != "" {
			ids = append(ids, hit.DocumentID)
		}
	}
	if len(ids) == 0 {
		return hits
	}
	type row struct {
		DocumentID uuid.UUID
		ArchivedAt *time.Time
	}
	var rows []row
	if err := s.db.Table("kb_nodes").
		Select("document_id, archived_at").
		Where("project_id = ? AND trashed_at IS NULL AND document_id IN ?", projectID, ids).
		Find(&rows).Error; err != nil {
		return hits
	}
	live := map[string]bool{}
	archived := map[string]bool{}
	for _, row := range rows {
		id := row.DocumentID.String()
		if row.ArchivedAt == nil {
			live[id] = true
		} else {
			archived[id] = true
		}
	}
	return omitArchivedSemanticHits(hits, live, archived, false)
}

// omitArchivedSemanticHits 保留仍有未归档节点的文档，以及没有目录节点的文档。
func omitArchivedSemanticHits(hits []SemanticHit, live, archived map[string]bool, includeArchived bool) []SemanticHit {
	if includeArchived {
		return hits
	}
	out := make([]SemanticHit, 0, len(hits))
	for _, hit := range hits {
		if archived[hit.DocumentID] && !live[hit.DocumentID] {
			continue
		}
		out = append(out, hit)
	}
	return out
}

// chunkDocIDs 收集命中切片涉及的文档 ID。
func chunkDocIDs(items []scoredChunk) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	out := []uuid.UUID{}
	for _, item := range items {
		if seen[item.chunk.DocID] {
			continue
		}
		seen[item.chunk.DocID] = true
		out = append(out, item.chunk.DocID)
	}
	return out
}

// ---------------------------------------------------------------- 会议纪要（105）

// MeetingInput 是一次会议的输入。
type MeetingInput struct {
	Title     string   `json:"title"`
	Time      string   `json:"time"`
	Attendees []string `json:"attendees"`
	Agenda    string   `json:"agenda"`
	Notes     string   `json:"notes"`
	// Transcript 是会议转写文本。
	Transcript string `json:"transcript"`
	// Source 是日程来源（ics 文本或事件标题），用于「日程触发纪要」。
	Source string `json:"source"`
}

// MeetingAction 是一条待办。
type MeetingAction struct {
	Text  string `json:"text"`
	Owner string `json:"owner"`
	Due   string `json:"due"`
}

// MeetingMinutes 是一份会议纪要。
type MeetingMinutes struct {
	Title     string          `json:"title"`
	Time      string          `json:"time"`
	Attendees []string        `json:"attendees"`
	Topics    []string        `json:"topics"`
	Decisions []string        `json:"decisions"`
	Actions   []MeetingAction `json:"actions"`
	Summary   string          `json:"summary"`
	Mode      string          `json:"mode"`
	// AIGenerated 为 true 表示这份纪要是模型整理的，落成文档时要打标记。
	AIGenerated bool `json:"aiGenerated"`
	// SensitiveKinds 是纪要正文里命中的敏感信息类别（会议里念出的手机号等）。
	SensitiveKinds []string `json:"sensitiveKinds,omitempty"`
}

// annotateMinutes 补上生成标识与敏感词类别。
func annotateMinutes(m *MeetingMinutes) *MeetingMinutes {
	if m == nil {
		return m
	}
	m.AIGenerated = m.Mode == "ai"
	parts := make([]string, 0, len(m.Decisions)+len(m.Actions)+2)
	parts = append(parts, m.Summary)
	parts = append(parts, m.Decisions...)
	for _, action := range m.Actions {
		parts = append(parts, action.Text, action.Owner)
	}
	m.SensitiveKinds = sensitiveKindsOf(strings.Join(parts, "\n"))
	return m
}

// BuildMeetingMinutes 从会议记录生成纪要。
//
// 有模型时让模型整理，没有模型时用规则抽取：议题取标题行，
// 结论取含「结论/决定/确定/因此」的句子，待办取含「负责/待办/完成/截止/@人」的句子。
func (s *KnowledgeService) BuildMeetingMinutes(ctx context.Context, in MeetingInput) (*MeetingMinutes, error) {
	source := strings.TrimSpace(in.Transcript)
	if strings.TrimSpace(in.Notes) != "" {
		if source == "" {
			source = strings.TrimSpace(in.Notes)
		} else {
			source = source + "\n" + strings.TrimSpace(in.Notes)
		}
	}
	if source == "" {
		source = strings.TrimSpace(in.Agenda)
	}
	attendees := in.Attendees
	if attendees == nil {
		attendees = []string{}
	}
	minutes := &MeetingMinutes{
		Title: in.Title, Time: in.Time, Attendees: attendees,
		Topics: []string{}, Decisions: []string{}, Actions: []MeetingAction{}, Mode: "local",
	}
	if minutes.Title == "" {
		minutes.Title = "会议纪要"
	}
	sentences := splitSentences(strings.TrimSpace(stripHTML(source)))
	for _, sentence := range sentences {
		lower := strings.ToLower(sentence)
		switch {
		case strings.Contains(sentence, "结论") || strings.Contains(sentence, "决定") ||
			strings.Contains(sentence, "确定") || strings.Contains(sentence, "因此"):
			minutes.Decisions = append(minutes.Decisions, sentence)
		case strings.Contains(sentence, "负责") || strings.Contains(sentence, "待办") ||
			strings.Contains(sentence, "跟进") || strings.Contains(sentence, "完成") ||
			strings.Contains(sentence, "截止") || strings.Contains(lower, "todo"):
			minutes.Actions = append(minutes.Actions, MeetingAction{Text: sentence})
		}
	}
	// 「张三负责 xxx」这种句式：负责人取「负责」前面的名字。
	for i := range minutes.Actions {
		if minutes.Actions[i].Owner != "" {
			continue
		}
		idx := strings.Index(minutes.Actions[i].Text, "负责")
		if idx <= 0 {
			continue
		}
		owner := strings.TrimSpace(minutes.Actions[i].Text[:idx])
		owner = strings.Trim(owner, "，,：: ")
		if len([]rune(owner)) > 12 {
			owner = string([]rune(owner)[len([]rune(owner))-12:])
		}
		if owner != "" {
			minutes.Actions[i].Owner = owner
		}
	}
	for _, line := range strings.Split(source, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			minutes.Topics = append(minutes.Topics, strings.TrimSpace(strings.TrimLeft(trimmed, "# ")))
			continue
		}
		// 「@张三 负责 xxx」这类句式补全负责人。
		if idx := strings.Index(trimmed, "@"); idx >= 0 {
			rest := trimmed[idx+1:]
			end := strings.IndexAny(rest, " \t，,：:")
			name := rest
			if end > 0 {
				name = rest[:end]
			}
			for i := range minutes.Actions {
				if minutes.Actions[i].Owner == "" && strings.Contains(minutes.Actions[i].Text, trimmed) {
					minutes.Actions[i].Owner = name
				}
			}
		}
	}
	if len(minutes.Topics) == 0 {
		minutes.Topics = extractKeywords(source, 5)
	}
	minutes.Summary = summarizeText(source, 180)
	if s.ai != nil && s.ai.Enabled() {
		prompt := "把下面的会议记录整理成 JSON，字段：title,time,attendees(数组),topics(数组)," +
			"decisions(数组),actions(数组，元素含 text/owner/due),summary。\n\n会议记录：\n" + source
		if out, err := s.ai.Complete(ctx, prompt, 900); err == nil {
			if parsed, ok := parseMinutesJSON(out); ok {
				parsed.Mode = "ai"
				return annotateMinutes(parsed), nil
			}
		}
	}
	return annotateMinutes(minutes), nil
}

// ---------------------------------------------------------------- 录音与字幕转文档（104）

// TranscribeAudio 把录音转成文字。
//
// 有模型时走 speech-to-text；没有模型时返回明确错误，让前端提示改用字幕导入。
func (s *KnowledgeService) TranscribeAudio(ctx context.Context, ownerID, projectID uuid.UUID, filename string, data []byte) (string, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return "", err
	}
	if len(data) == 0 {
		return "", ErrValidation
	}
	if len(data) > 32<<20 {
		return "", ErrValidation
	}
	if s.ai == nil || !s.ai.Enabled() {
		return "", ErrValidation
	}
	text, err := s.ai.Transcribe(ctx, filename, data)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(text), nil
}

// CreateDocFromTranscript 用转写文本（或字幕）创建一篇文档节点。
func (s *KnowledgeService) CreateDocFromTranscript(ownerID, projectID uuid.UUID, parentID *uuid.UUID, title, transcript string) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = "录音转写"
	}
	transcript = strings.TrimSpace(transcript)
	if transcript == "" {
		return nil, ErrValidation
	}
	paragraphs := make([]string, 0, 16)
	for _, line := range strings.Split(transcript, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		paragraphs = append(paragraphs, "<p>"+escapeHTML(line)+"</p>")
	}
	htmlDoc := "<h1>" + escapeHTML(title) + "</h1>" + strings.Join(paragraphs, "")
	content := datatypes.JSON([]byte(`{"type":"doc","html":` + mustJSONString(htmlDoc) + `}`))
	text := strings.Join(paragraphs, "")

	now := time.Now().UTC()
	docID := uuid.New()
	revID := uuid.New()
	hash := hashPayload([]byte(content))
	doc := &model.CanvasDocument{
		ID:             docID,
		OwnerUserID:    ownerID,
		CanvasType:     "doc",
		Title:          title,
		SchemaVersion:  1,
		SaveVersion:    1,
		CurrentData:    content,
		ContentText:    text,
		HeadRevisionID: &revID,
		ProjectID:      &projectID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	rev := &model.CanvasRevision{
		ID:           revID,
		DocumentID:   docID,
		RevisionType: "snapshot",
		Payload:      content,
		AuthorUserID: &ownerID,
		Label:        ptrString("transcript"),
		ContentHash:  &hash,
		CreatedAt:    now,
	}
	if err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(doc).Error; err != nil {
			return err
		}
		return tx.Create(rev).Error
	}); err != nil {
		return nil, err
	}
	return s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID:   parentID,
		NodeType:   "doc",
		Title:      title,
		Icon:       "🎙️",
		DocumentID: &docID,
	})
}

// mustJSONString 把字符串序列化成 JSON 字符串字面量。
func mustJSONString(s string) string {
	raw, err := json.Marshal(s)
	if err != nil {
		return `""`
	}
	return string(raw)
}

// scoredChunk 是带相似度的切片。
type scoredChunk struct {
	chunk model.KnowledgeChunk
	score float64
}

// mustJSONVector 把向量序列化成 JSON 数组。
func mustJSONVector(vec []float64) datatypes.JSON {
	raw, err := json.Marshal(vec)
	if err != nil {
		return datatypes.JSON([]byte("[]"))
	}
	return datatypes.JSON(raw)
}

// parseMinutesJSON 解析模型输出的会议纪要 JSON。
//
// 模型经常带 markdown 代码块或前后解释，这里只截取最外层的 JSON 对象。
func parseMinutesJSON(raw string) (*MeetingMinutes, bool) {
	raw = strings.TrimSpace(raw)
	start := strings.Index(raw, "{")
	end := strings.LastIndex(raw, "}")
	if start < 0 || end <= start {
		return nil, false
	}
	var parsed struct {
		Title     string          `json:"title"`
		Time      string          `json:"time"`
		Attendees []string        `json:"attendees"`
		Topics    []string        `json:"topics"`
		Decisions []string        `json:"decisions"`
		Actions   []MeetingAction `json:"actions"`
		Summary   string          `json:"summary"`
	}
	if err := json.Unmarshal([]byte(raw[start:end+1]), &parsed); err != nil {
		return nil, false
	}
	return &MeetingMinutes{
		Title: parsed.Title, Time: parsed.Time, Attendees: parsed.Attendees,
		Topics: parsed.Topics, Decisions: parsed.Decisions,
		Actions: parsed.Actions, Summary: parsed.Summary, Mode: "ai",
	}, true
}

// ---------------------------------------------------------------- 向量工具

// localEmbed 是本地哈希嵌入：字符二元组 TF → 256 维 → L2 归一化。
//
// 没有外部 embedding 服务时也能跑：同义/共现词会有一定重合，
// 至少比纯关键词多一层召回。
func localEmbed(text string) []float64 {
	vec := make([]float64, embedDim)
	chars := []rune(strings.ToLower(strings.TrimSpace(text)))
	if len(chars) == 0 {
		return vec
	}
	for i := 0; i < len(chars); i++ {
		vec[int(chars[i])%embedDim] += 1
		if i+1 < len(chars) {
			bi := chars[i]*31 + chars[i+1]
			vec[int(bi%embedDim)] += 0.5
		}
	}
	return normalize(vec)
}

func normalize(vec []float64) []float64 {
	var sum float64
	for _, v := range vec {
		sum += v * v
	}
	if sum == 0 {
		return vec
	}
	norm := math.Sqrt(sum)
	out := make([]float64, len(vec))
	for i, v := range vec {
		out[i] = v / norm
	}
	return out
}

func cosine(a, b []float64) float64 {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	n := len(a)
	if len(b) < n {
		n = len(b)
	}
	var dot float64
	for i := 0; i < n; i++ {
		dot += a[i] * b[i]
	}
	return dot
}

// queryVectorForDim 取一个指定维度的查询向量。
//
// dim == embedDim（本地哈希嵌入维度）时用 localEmbed；
// 其他维度需要外部模型，这时才调 AI —— 避免为不需要的维度白花钱。
//
// 返回 nil 表示拿不到这个维度的查询向量。
func queryVectorForDim(ctx context.Context, s *KnowledgeService, dim int, query string, fallback []float64) []float64 {
	if dim == embedDim {
		return localEmbed(query)
	}
	if s.ai != nil && s.ai.Enabled() {
		if vectors, err := s.ai.Embed(ctx, []string{query}); err == nil && len(vectors) == 1 && len(vectors[0]) == dim {
			return normalize(vectors[0])
		}
	}
	// 拿不到外部向量时，只有当 fallback 的维度恰好匹配才能用。
	if len(fallback) == dim {
		return fallback
	}
	return nil
}

func decodeVector(raw datatypes.JSON) []float64 {
	if len(raw) == 0 {
		return nil
	}
	var out []float64
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil
	}
	return out
}

// splitChunks 按段落切块，长段落再按句号切。
func splitChunks(text string, size int) []string {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	paragraphs := strings.Split(text, "\n")
	chunks := []string{}
	current := ""
	for _, p := range paragraphs {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if len([]rune(current))+len([]rune(p)) < size {
			if current != "" {
				current += "\n"
			}
			current += p
			continue
		}
		if current != "" {
			chunks = append(chunks, current)
			current = ""
		}
		if len([]rune(p)) <= size {
			current = p
			continue
		}
		sentences := splitSentences(p)
		for _, s := range sentences {
			if len([]rune(current))+len([]rune(s)) > size && current != "" {
				chunks = append(chunks, current)
				current = ""
			}
			if current != "" {
				current += " "
			}
			current += s
		}
	}
	if strings.TrimSpace(current) != "" {
		chunks = append(chunks, current)
	}
	return chunks
}

func summarizeText(text string, limit int) string {
	text = strings.TrimSpace(text)
	if text == "" {
		return ""
	}
	sentences := splitSentences(text)
	out := ""
	for _, s := range sentences {
		if len([]rune(out))+len([]rune(s)) > limit {
			break
		}
		if out != "" {
			out += " "
		}
		out += s
	}
	return out
}
