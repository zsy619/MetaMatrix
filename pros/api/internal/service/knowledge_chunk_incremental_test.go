package service

import (
	"context"
	"strings"
	"testing"

	"metamatrix/api/internal/model"
)

// longPara 造一段超过切片长度（420 字）的段落。
//
// 注意两点：① 正文纯文本会去掉标签，段落之间**没有换行**，
// 所以切片只能靠句号切分，测试文本必须带句号；
// ② 标记放在句号之后，保证被改的那一段能被独立识别。
func longPara(marker string) string {
	return "<p>" + marker + "。" + strings.Repeat("这是用来撑长段落的测试内容。", 40) + "</p>"
}

// 清单 058：重复索引时只重算内容变了的切片。

func TestIndexDocChunksSkipsUnchangedChunks(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	doc := aiTestDoc(t, db, svc, owner, longPara("甲")+longPara("乙"))
	docID := doc.ID

	n, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID)
	if err != nil {
		t.Fatal(err)
	}
	if n == 0 {
		t.Fatal("expected chunks")
	}
	var rows []model.KnowledgeChunk
	if err := db.Where("doc_id = ?", docID).Order("seq ASC").Find(&rows).Error; err != nil {
		t.Fatal(err)
	}
	if len(rows) != n {
		t.Fatalf("rows = %d, want %d", len(rows), n)
	}
	for _, row := range rows {
		if row.ContentHash == "" {
			t.Fatalf("chunk %d 缺 content_hash", row.Seq)
		}
		if row.ContentHash != chunkHash(row.Text) {
			t.Fatalf("chunk %d hash 不匹配", row.Seq)
		}
		if len(row.Embedding) == 0 {
			t.Fatalf("chunk %d 缺向量", row.Seq)
		}
	}
	firstEmbeddings := map[string]string{}
	for _, row := range rows {
		firstEmbeddings[row.ID.String()] = string(row.Embedding)
	}

	// 重复索引：内容没变 → 行 ID 与向量都应保持不变（不再重算）。
	n2, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID)
	if err != nil {
		t.Fatal(err)
	}
	if n2 != n {
		t.Fatalf("二次索引 chunks = %d, want %d", n2, n)
	}
	var rows2 []model.KnowledgeChunk
	if err := db.Where("doc_id = ?", docID).Order("seq ASC").Find(&rows2).Error; err != nil {
		t.Fatal(err)
	}
	for _, row := range rows2 {
		prev, ok := firstEmbeddings[row.ID.String()]
		if !ok {
			t.Fatalf("chunk %d 的 ID 变了（不该重建未变的切片）", row.Seq)
		}
		if prev != string(row.Embedding) {
			t.Fatalf("chunk %d 的向量变了（不该重算未变的切片）", row.Seq)
		}
	}
}

func TestIndexDocChunksRecomputesChangedChunkOnly(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	doc := aiTestDoc(t, db, svc, owner, longPara("甲")+longPara("乙"))
	docID := doc.ID

	if _, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID); err != nil {
		t.Fatal(err)
	}
	var before []model.KnowledgeChunk
	if err := db.Where("doc_id = ?", docID).Order("seq ASC").Find(&before).Error; err != nil {
		t.Fatal(err)
	}
	if len(before) < 2 {
		t.Fatalf("chunks = %d, want >= 2", len(before))
	}
	unchangedID := before[0].ID
	unchangedEmbedding := string(before[0].Embedding)
	changedSeq := before[1].Seq
	changedID := before[1].ID
	changedEmbedding := string(before[1].Embedding)

	// 改第二段：第一段应保持不变，第二段应换新向量。
	if _, err := svc.docs().Update(owner, docID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(longPara("甲") + longPara("乙改")),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID); err != nil {
		t.Fatal(err)
	}
	var after []model.KnowledgeChunk
	if err := db.Where("doc_id = ?", docID).Order("seq ASC").Find(&after).Error; err != nil {
		t.Fatal(err)
	}
	var gotUnchanged, gotChanged model.KnowledgeChunk
	for _, row := range after {
		if row.Seq == changedSeq {
			gotChanged = row
		} else if row.ID == unchangedID {
			gotUnchanged = row
		}
	}
	if gotUnchanged.ID != unchangedID || string(gotUnchanged.Embedding) != unchangedEmbedding {
		t.Fatalf("未变的切片被重算了: id=%v", gotUnchanged.ID)
	}
	if gotChanged.ID != changedID {
		t.Fatalf("变化的切片 ID 应保持（行级更新），got %v want %v", gotChanged.ID, changedID)
	}
	if string(gotChanged.Embedding) == changedEmbedding {
		t.Fatal("变化的切片向量应重算")
	}
}

func TestIndexDocChunksRemovesStaleChunks(t *testing.T) {
	db, owner, project, svc := openKnowledgeV6SQLite(t)
	doc := aiTestDoc(t, db, svc, owner, longPara("甲")+longPara("乙")+longPara("丙"))
	docID := doc.ID

	if _, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID); err != nil {
		t.Fatal(err)
	}
	var before int64
	if err := db.Model(&model.KnowledgeChunk{}).Where("doc_id = ?", docID).Count(&before).Error; err != nil {
		t.Fatal(err)
	}
	if before == 0 {
		t.Fatal("expected chunks")
	}

	// 文档变短：多余的切片要被删掉。
	if _, err := svc.docs().Update(owner, docID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(longPara("甲")),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.IndexDocChunks(context.Background(), owner, project.ID, docID); err != nil {
		t.Fatal(err)
	}
	var after []model.KnowledgeChunk
	if err := db.Where("doc_id = ?", docID).Find(&after).Error; err != nil {
		t.Fatal(err)
	}
	if int64(len(after)) >= before {
		t.Fatalf("变短后应删除多余切片: before=%d after=%d", before, len(after))
	}
}
