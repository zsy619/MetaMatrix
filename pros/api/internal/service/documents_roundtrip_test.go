package service

import (
	"encoding/json"
	"strings"
	"testing"
)

// 序列化往返幂等：文档载荷存进去、读出来、再存一次，必须完全等价。
//
// 这条链路出过一次真实事故：内容哈希走 json.Unmarshal → interface{}，
// 所有数字都被压成 float64，超过 2^53 的整数四舍五入。
// 于是 9007199254740993 与 9007199254740992 的哈希完全相同，
// 服务端认定「内容没变」→ 不重写 current_data → 用户那次真实修改被静默丢弃，
// 而客户端拿到的是 200 与一个新的 saveVersion。
//
// 这里用两条用例把语义钉死：
//   - 幂等：读回再存，不得产生新修订；
//   - 敏感：大整数只差最后一位，必须被识别为变化并落库。

// roundTripPayload 造一个可往返的画布载荷。
func roundTripPayload(seq int64) json.RawMessage {
	return json.RawMessage(`{"type":"dual-triangle","schemaVersion":1,"id":"round-trip","seq":` +
		roundTripSeq(seq) + `,"sections":[{"id":"panel-1","title":"面板","items":[{"id":"item-1","text":"往返"}]}]}`)
}

func roundTripSeq(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// TestDocumentRoundTripIsIdempotent 读回再存不得产生新修订。
func TestDocumentRoundTripIsIdempotent(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	first, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: roundTripPayload(1),
		Checkpoint:  true,
	})
	if err != nil {
		t.Fatalf("首次保存失败：%v", err)
	}
	revisions, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(revisions) == 0 {
		t.Fatal("首次保存应当产生一个自动检查点")
	}
	before := len(revisions)

	// 模拟客户端「读回 → 原样再存」。
	stored, err := svc.GetOwned(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: json.RawMessage(stored.CurrentData),
		Checkpoint:  true,
	})
	if err != nil {
		t.Fatalf("回写失败：%v", err)
	}
	if second.SaveVersion != first.SaveVersion+1 {
		t.Fatalf("版本号应继续推进：%d → %d", first.SaveVersion, second.SaveVersion)
	}
	after, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != before {
		t.Fatalf("内容没变却多出了修订：%d → %d", before, len(after))
	}
}

// TestDocumentBigIntegerChangeIsNotSwallowed 大整数只差一位也必须被识别为变化。
func TestDocumentBigIntegerChangeIsNotSwallowed(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	const before = int64(9007199254740993)
	const after = int64(9007199254740992)

	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: roundTripPayload(before),
		Checkpoint:  true,
	}); err != nil {
		t.Fatalf("首次保存失败：%v", err)
	}
	revisionsBefore, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}

	// 只差最后一位，但内容确实变了。
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData: roundTripPayload(after),
		Checkpoint:  true,
	}); err != nil {
		t.Fatalf("二次保存失败：%v", err)
	}

	stored, err := svc.GetOwned(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(stored.CurrentData), "9007199254740992") {
		t.Fatalf("大整数的修改被吞掉了，current_data = %s", stored.CurrentData)
	}
	revisionsAfter, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(revisionsAfter) != len(revisionsBefore)+1 {
		t.Fatalf("内容变了却没有生成新修订：%d → %d", len(revisionsBefore), len(revisionsAfter))
	}
}

// TestDocumentPayloadHashIsStableAcrossKeyOrder 只改 key 顺序不得算作内容变化。
func TestDocumentPayloadHashIsStableAcrossKeyOrder(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	ordered := json.RawMessage(`{"type":"dual-triangle","schemaVersion":1,"id":"order","sections":[]}`)
	shuffled := json.RawMessage(`{"sections":[],"id":"order","schemaVersion":1,"type":"dual-triangle"}`)

	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: ordered, Checkpoint: true}); err != nil {
		t.Fatal(err)
	}
	revisionsBefore, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: shuffled, Checkpoint: true}); err != nil {
		t.Fatal(err)
	}
	revisionsAfter, err := svc.ListRevisions(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(revisionsAfter) != len(revisionsBefore) {
		t.Fatalf("仅 key 顺序不同却被当成内容变化：%d → %d", len(revisionsBefore), len(revisionsAfter))
	}
}
