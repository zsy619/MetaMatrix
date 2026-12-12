package service

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestAssertHead(t *testing.T) {
	id := uuid.New()
	raw := id.String()
	if err := assertHead(&id, &raw, true); err != nil {
		t.Fatal(err)
	}
	if err := assertHead(nil, nil, true); err != nil {
		t.Fatal(err)
	}
	other := uuid.New().String()
	if err := assertHead(&id, &other, true); err != ErrHeadConflict {
		t.Fatalf("mismatch = %v", err)
	}
	bad := "not-a-uuid"
	if err := assertHead(&id, &bad, true); err != ErrInvalidHead {
		t.Fatalf("bad uuid = %v", err)
	}
	if err := assertHead(nil, &raw, false); err != nil {
		t.Fatal("unchecked head should pass")
	}
}

func TestValidateMetaAndPayload(t *testing.T) {
	title := strings.Repeat("题", 256)
	if err := validateMeta(&title, nil, nil, nil); err != ErrValidation {
		t.Fatalf("title = %v", err)
	}
	notes := strings.Repeat("n", 8001)
	if err := validateMeta(nil, &notes, nil, nil); err != ErrValidation {
		t.Fatalf("notes = %v", err)
	}
	ok := "时间矩阵"
	if err := validateMeta(&ok, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	big := make([]byte, (2<<20)+1)
	for i := range big {
		big[i] = 'a'
	}
	big[0] = '"'
	big[len(big)-1] = '"'
	if err := validatePayload(big); err != nil {
		t.Fatalf("payload over 2MB should still save, got %v", err)
	}
	if err := validatePayload([]byte(`{"type":"time_matrix"}`)); err != nil {
		t.Fatal(err)
	}
}

// TestValidatePayloadDepth 回归「深层嵌套载荷」。
//
// 大小已经有 maxCanvasBytes 把关，但 2MB 足够塞下上万层数组：
// json.Unmarshal 会整棵展开，后续遍历 current_data 的递归代码会被放大。
func TestValidatePayloadDepth(t *testing.T) {
	deep := []byte(`{"type":"time_matrix","a":` + strings.Repeat("[", maxPayloadDepth+1) + strings.Repeat("]", maxPayloadDepth+1) + `}`)
	if err := validatePayload(deep); err != ErrPayloadTooDeep {
		t.Fatalf("超深载荷 = %v", err)
	}
	ok := []byte(`{"type":"time_matrix","a":` + strings.Repeat("[", maxPayloadDepth-1) + strings.Repeat("]", maxPayloadDepth-1) + `}`)
	if err := validatePayload(ok); err != nil {
		t.Fatalf("临界深度应放行：%v", err)
	}
	// 字符串里的括号不参与计数。
	if err := checkJSONDepth([]byte(`{"a":"[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[["}`), 4); err != nil {
		t.Fatalf("字符串里的括号被误判：%v", err)
	}
	// 转义引号不会提前结束字符串。
	if err := checkJSONDepth([]byte(`{"a":"\"[[[[\"[[[["}`), 2); err != nil {
		t.Fatalf("转义引号处理错误：%v", err)
	}
	// 数组与对象交替嵌套同样计数。
	if err := checkJSONDepth([]byte(`[{"a":[{"b":1}]}]`), 2); err != ErrPayloadTooDeep {
		t.Fatalf("交替嵌套 = %v", err)
	}
}

func TestHighlightSnippet(t *testing.T) {
	got := highlightSnippet("先看目标再看路径", "目标")
	if got != "先看«目标»再看路径" {
		t.Fatal(got)
	}
	if highlightSnippet("abc", "") != "abc" {
		t.Fatal("empty query")
	}
}

func TestRenameRejectsBlank(t *testing.T) {
	svc := NewDocumentsService(nil)
	if _, err := svc.Rename(uuid.New(), uuid.New(), "   "); err != ErrValidation {
		t.Fatalf("blank = %v", err)
	}
	if _, err := svc.Rename(uuid.New(), uuid.New(), strings.Repeat("题", maxTitleRunes+1)); err != ErrValidation {
		t.Fatalf("long = %v", err)
	}
}

func TestNormalizeBatchIDs(t *testing.T) {
	id := uuid.New().String()
	got, err := NormalizeBatchIDs([]string{id, id, "  " + id})
	if err != nil || len(got) != 1 {
		t.Fatalf("dedupe = %v %v", got, err)
	}
	if _, err = NormalizeBatchIDs(nil); err != ErrValidation {
		t.Fatalf("empty = %v", err)
	}
	if _, err = NormalizeBatchIDs([]string{"nope"}); err != ErrValidation {
		t.Fatalf("bad = %v", err)
	}
	many := make([]string, 51)
	for i := range many {
		many[i] = uuid.New().String()
	}
	if _, err = NormalizeBatchIDs(many); err != ErrValidation {
		t.Fatalf("oversize = %v", err)
	}
}

func TestNormalizeListPage(t *testing.T) {
	limit, offset, paged, err := NormalizeListPage("", "")
	if err != nil || paged || limit != 0 || offset != 0 {
		t.Fatalf("unpaged = %d %d %v %v", limit, offset, paged, err)
	}
	limit, offset, paged, err = NormalizeListPage("20", "40")
	if err != nil || !paged || limit != 20 || offset != 40 {
		t.Fatalf("page = %d %d %v %v", limit, offset, paged, err)
	}
	limit, _, paged, err = NormalizeListPage("500", "")
	if err != nil || !paged || limit != maxListLimit {
		t.Fatalf("clamp = %d %v %v", limit, paged, err)
	}
	if _, _, _, err = NormalizeListPage("0", ""); err != ErrValidation {
		t.Fatalf("zero limit = %v", err)
	}
	if _, _, _, err = NormalizeListPage("x", ""); err != ErrValidation {
		t.Fatalf("bad limit = %v", err)
	}
	if _, _, _, err = NormalizeListPage("", "-1"); err != ErrValidation {
		t.Fatalf("neg offset = %v", err)
	}
}
