package base

import "testing"

func TestApplyAutomationsSetsFieldOnce(t *testing.T) {
	settings := []byte(`{"automations":[{"whenField":"status","equals":"完成","setField":"done","setValue":"是"}]}`)
	data := map[string]any{"status": "完成", "done": ""}
	if applyAutomations(settings, data) != 1 || data["done"] != "是" {
		t.Fatalf("data=%v", data)
	}
	if applyAutomations(settings, data) != 0 {
		t.Fatal("已经写上的值不应再改一遍")
	}
}
