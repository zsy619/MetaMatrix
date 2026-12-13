package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// 条 057：向量维度不匹配时不该给错分。
//
// 背景：cosine() 只取前 min(len) 维，所以维度不同的向量不能直接比。
//
// 触发路径（真实存在）：
//   - 索引期 AI 可用 → chunk 存 1536 维的 AI 向量；
//   - 查询期 AI 不可用（未配置 / 网络失败 / 模型限流）→ 退回 256 维本地哈希；
//   - 旧实现直接比 → 拿 256 维和 1536 维的前 256 维比，
//     得到无意义的低分（实测 0.025），被当成「不相关」丢掉。
//
// 表现：明明索引过，却一条都搜不到，而且没有任何报错。
//
// 修复后按维度分组比较：256 维那组用 localEmbed 比，
// 其他维度那组用 AI 查询向量比 —— 两批向量各自都能被正确比较。

// TestSemanticSearchSkipsMismatchedDimension 确认维度不符的向量不会被错误地打分。
func TestSemanticSearchSkipsMismatchedDimension(t *testing.T) {
	_, owner, project, svc := openKnowledgeV6SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "维度错配", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	if err := svc.db.Exec("UPDATE kb_documents SET content_text = ? WHERE id = ?",
		"增长来自渠道优化。", docID).Error; err != nil {
		t.Fatal(err)
	}
	// 建一个「AI 维度」的 chunk：1536 维，与本地 256 维不符。
	aiVec := make([]float64, 1536)
	for i := range aiVec {
		aiVec[i] = 0.01
	}
	if err := svc.db.Create(&model.KnowledgeChunk{
		ID:        uuid.New(),
		ProjectID: project.ID,
		DocID:     docID,
		Seq:       0,
		Text:      "增长来自渠道优化。",
		Embedding: mustJSONVector(aiVec),
		UpdatedAt: time.Now().UTC(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	// 查询：本地 256 维。维度不符的那批不该拿到一个「看起来有点分」的错误分数。
	hits, err := svc.SemanticSearch(t.Context(), owner, project.ID, "渠道优化", 5, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, hit := range hits {
		// 1536 维那批如果被错误打分，分数会落在 0.01~0.1 的区间
		// （256 维向量和 1536 维常向量的余弦），这正是错误召回的信号。
		if hit.Score > 0.01 && hit.Score < 0.2 {
			t.Fatalf("维度不符的向量拿到了无意义的分数 %v: %+v", hit.Score, hit)
		}
	}
}

// TestSemanticSearchUsesLocalDimension 确认本地维度的 chunk 仍能正常召回。
func TestSemanticSearchUsesLocalDimension(t *testing.T) {
	_, owner, project, svc := openKnowledgeV6SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "本地维度", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	if err := svc.db.Exec("UPDATE kb_documents SET content_text = ? WHERE id = ?",
		"增长来自渠道优化，转化率提升明显。", docID).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.IndexDocChunks(t.Context(), owner, project.ID, docID); err != nil {
		t.Fatal(err)
	}
	hits, err := svc.SemanticSearch(t.Context(), owner, project.ID, "渠道优化", 5, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) == 0 {
		t.Fatal("本地维度的 chunk 应能正常召回")
	}
	if hits[0].Score <= 0.2 {
		t.Fatalf("本地维度应有较高相似度，实际 %v", hits[0].Score)
	}
}

// TestCosineMismatchedDimensions 确认 cosine 在维度不同时给出的是无意义分数
// （这条是上面修复的根因，锁住它以防有人改回旧行为）。
func TestCosineMismatchedDimensions(t *testing.T) {
	chunk := make([]float64, 1536)
	for i := range chunk {
		chunk[i] = 0.01
	}
	q := localEmbed("预算超支")
	score := cosine(q, chunk)
	// 维度不同时的分数落在 (0, 0.2) 这种「看起来像低相关但其实无意义」的区间。
	if score <= 0 || score >= 0.2 {
		t.Fatalf("维度不同时 cosine = %v，期望落在 (0,0.2) 的无意义区间", score)
	}
}

// TestQueryVectorForDim 确认按维度取查询向量的选择正确。
func TestQueryVectorForDim(t *testing.T) {
	svc := &KnowledgeService{}
	// 本地维度 → localEmbed
	got := queryVectorForDim(t.Context(), svc, embedDim, "预算", nil)
	if got == nil || len(got) != embedDim {
		t.Fatalf("本地维度应返回 %d 维向量，得到 %v", embedDim, got)
	}
	// 没有 AI 客户端时，其他维度拿不到向量 → nil（这一组会被跳过）
	if got := queryVectorForDim(t.Context(), svc, 1536, "预算", nil); got != nil {
		t.Fatalf("无 AI 时应返回 nil，得到 %v", got)
	}
	// fallback 维度恰好匹配时可以复用
	fallback := make([]float64, 1536)
	if got := queryVectorForDim(t.Context(), svc, 1536, "预算", fallback); got == nil {
		t.Fatal("维度匹配的 fallback 应被复用")
	}
}

// TestMustJSONVectorRoundTrip 确认向量编解码不丢维度。
func TestMustJSONVectorRoundTrip(t *testing.T) {
	vec := localEmbed("预算")
	raw := mustJSONVector(vec)
	if len(decodeVector(raw)) != len(vec) {
		t.Fatalf("维度丢失：写入 %d，读回 %d", len(vec), len(decodeVector(raw)))
	}
	var empty datatypes.JSON
	if decodeVector(empty) != nil {
		t.Fatal("空输入应返回 nil")
	}
}
