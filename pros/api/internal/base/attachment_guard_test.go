package base

import "testing"

func TestRejectBlockedAttachments(t *testing.T) {
	if err := rejectBlockedAttachments([]any{map[string]any{"name": "报告.pdf"}}); err != nil {
		t.Fatal(err)
	}
	if err := rejectBlockedAttachments([]any{map[string]any{"name": "木马.exe"}}); err == nil {
		t.Fatal("可执行文件应被拒绝")
	}
}
