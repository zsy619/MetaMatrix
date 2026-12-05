package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

// 死链检查：目标文档被删（回收站 / 彻底删除）后，源文档里的 @ 提到与嵌入就打不开了。
func TestDanglingReferencesDetectTrashedAndMissingTargets(t *testing.T) {
	db, owner, projectID, svc, first, _ := openScopeSQLite(t)

	source, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "引用方", "")
	if err != nil {
		t.Fatal(err)
	}
	trashed, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "被回收的文档", "")
	if err != nil {
		t.Fatal(err)
	}
	alive, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "还活着", "")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	missingID := uuid.New()
	rows := []pageReferencesSQLite{
		{
			ID: uuid.New(), SourceDocID: *source.DocumentID, TargetDocID: *trashed.DocumentID,
			RefType: "mention", TargetLabel: "被回收的文档", CreatedAt: now,
		},
		{
			ID: uuid.New(), SourceDocID: *source.DocumentID, TargetDocID: missingID,
			RefType: "embed", TargetLabel: "", CreatedAt: now,
		},
		{
			ID: uuid.New(), SourceDocID: *source.DocumentID, TargetDocID: *alive.DocumentID,
			RefType: "mention", TargetLabel: "还活着", CreatedAt: now,
		},
	}
	for i := range rows {
		if err := db.Create(&rows[i]).Error; err != nil {
			t.Fatal(err)
		}
	}

	// 目标还活着时只有那条「指向不存在文档」的引用是死链。
	refs, err := svc.DanglingReferences(projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(refs) != 1 || refs[0].Reason != DanglingTargetMissing {
		t.Fatalf("只应报出彻底删除的那条：%+v", refs)
	}

	// 软删除（进回收站）。
	if err := db.Where("id = ?", *trashed.DocumentID).Delete(&backupDocumentSQLite{}).Error; err != nil {
		t.Fatal(err)
	}
	refs, err = svc.DanglingReferences(projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(refs) != 2 {
		t.Fatalf("死链条数 = %d，期望 2（回收站 + 彻底删除）：%+v", len(refs), refs)
	}
	reasons := map[string]bool{}
	for _, ref := range refs {
		reasons[ref.Reason] = true
		if ref.SourceDocID != *source.DocumentID || ref.SourceTitle != "引用方" {
			t.Fatalf("源文档信息不对：%+v", ref)
		}
	}
	if !reasons[DanglingTargetTrashed] || !reasons[DanglingTargetMissing] {
		t.Fatalf("两种失效原因都应被识别：%+v", refs)
	}

	// 健康度里带上限与文案。
	summary, err := svc.SpaceSummary(owner, projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, item := range summary.Health {
		if item.Kind != "dangling_ref" {
			continue
		}
		found++
		if item.DocID != source.DocumentID.String() {
			t.Fatalf("健康度条目应指向源文档：%+v", item)
		}
	}
	if found != 2 {
		t.Fatalf("健康度里的失效引用 = %d，期望 2", found)
	}
}

// 源文档自己被删掉后，它的引用行对用户不可见，不该算死链。
func TestDanglingReferencesIgnoreDeletedSources(t *testing.T) {
	db, owner, projectID, svc, first, _ := openScopeSQLite(t)

	source, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "引用方", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&pageReferencesSQLite{
		ID:          uuid.New(),
		SourceDocID: *source.DocumentID,
		TargetDocID: uuid.New(),
		RefType:     "mention",
		CreatedAt:   time.Now().UTC(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Where("id = ?", *source.DocumentID).Delete(&backupDocumentSQLite{}).Error; err != nil {
		t.Fatal(err)
	}
	refs, err := svc.DanglingReferences(projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(refs) != 0 {
		t.Fatalf("源文档已删的引用不应上报：%+v", refs)
	}
}

// 健康度条数上限：超出的部分只给一条汇总提示。
func TestDanglingHealthItemsCap(t *testing.T) {
	refs := make([]DanglingRef, maxDanglingRefItems+5)
	for i := range refs {
		refs[i] = DanglingRef{
			SourceDocID: uuid.New(),
			SourceTitle: "源",
			TargetDocID: uuid.New(),
			RefType:     "mention",
			Reason:      DanglingTargetMissing,
		}
	}
	items := danglingHealthItems(refs)
	if len(items) != maxDanglingRefItems+1 {
		t.Fatalf("条目数 = %d，期望 %d", len(items), maxDanglingRefItems+1)
	}
	if items[len(items)-1].Message != "另有 5 条失效引用没有列出" {
		t.Fatalf("汇总提示不对：%s", items[len(items)-1].Message)
	}
	if danglingHealthItems(nil) == nil {
		t.Fatal("空输入应返回空切片而不是 nil")
	}
}

func TestDanglingMessage(t *testing.T) {
	cases := []struct {
		ref  DanglingRef
		want string
	}{
		{DanglingRef{RefType: "mention", TargetLabel: "预算表", Reason: DanglingTargetTrashed}, "@ 提到的「预算表」已进回收站，链接打不开"},
		{DanglingRef{RefType: "embed", Reason: DanglingTargetTrashed}, "嵌入的文档已进回收站，链接打不开"},
		{DanglingRef{RefType: "mention", TargetLabel: "预算表", Reason: DanglingTargetMissing}, "@ 提到的「预算表」已不存在，链接打不开"},
		{DanglingRef{RefType: "embed", Reason: DanglingTargetMissing}, "嵌入的文档已不存在，链接打不开"},
	}
	for _, tc := range cases {
		if got := danglingMessage(tc.ref); got != tc.want {
			t.Fatalf("文案不对：\n got %s\nwant %s", got, tc.want)
		}
	}
}
