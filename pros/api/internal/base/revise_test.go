package base

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestFillSearchableTextKeepsNames(t *testing.T) {
	row := &BaseRecordValue{
		ValueType: ProjectedJSON,
		ValueJSON: []byte(`[{"name":"合同.pdf","id":"a1"}]`),
	}
	if !fillSearchableText(row) {
		t.Fatal("空的可搜文本应被补上")
	}
	if !strings.Contains(row.ValueText, "合同.pdf") {
		t.Fatalf("可搜文本 = %q", row.ValueText)
	}
	if fillSearchableText(row) {
		t.Fatal("内容没变时不应再写一遍")
	}
}

func TestTidyViewConfigDropsDupesAndMissingFields(t *testing.T) {
	keep := uuid.New().String()
	gone := uuid.New().String()
	cfg := map[string]any{
		"sorts": []any{
			map[string]any{"fieldId": keep, "order": "asc"},
			map[string]any{"fieldId": keep, "order": "desc"},
			map[string]any{"fieldId": gone, "order": "asc"},
		},
		"groups": []any{
			map[string]any{"fieldId": keep, "order": "asc"},
			map[string]any{"fieldId": keep, "order": "asc"},
			map[string]any{"fieldId": uuid.New().String(), "order": "asc"},
			map[string]any{"fieldId": uuid.New().String(), "order": "asc"},
			map[string]any{"fieldId": uuid.New().String(), "order": "asc"},
		},
	}
	dropped := tidyViewConfig(cfg, map[string]bool{keep: true})
	if dropped != 6 {
		t.Fatalf("丢掉 %d 条，想要 6", dropped)
	}
	sorts := cfg["sorts"].([]any)
	if len(sorts) != 1 {
		t.Fatalf("排序剩下 %d 条", len(sorts))
	}
	groups := cfg["groups"].([]any)
	if len(groups) != 1 {
		t.Fatalf("分组剩下 %d 条，上限是 3 且失效字段应去掉", len(groups))
	}
	if tidyViewConfig(cfg, map[string]bool{keep: true}) != 0 {
		t.Fatal("清干净后再跑不应再改")
	}
}

func TestPublicFormGapMentionsRichFields(t *testing.T) {
	id := uuid.New()
	idx := &fieldIndex{byID: map[uuid.UUID]FieldMeta{
		id: {ID: id.String(), Name: "合同", Type: string(FieldAttachment)},
	}}
	if publicFormGap(idx, false) != "" {
		t.Fatal("没有开放收集链接时不必提示")
	}
	note := publicFormGap(idx, true)
	if !strings.Contains(note, "附件") {
		t.Fatalf("提示 = %q", note)
	}
}
