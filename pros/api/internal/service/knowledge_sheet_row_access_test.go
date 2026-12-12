package service

import "testing"

func TestSheetRowShareCrossMatrixRejectSemantics(t *testing.T) {
	// 条 56：分享 edit 也不能看 restricted / 设可见范围 / 经分享改行。
	cases := []struct {
		actor  SheetRowActor
		action SheetRowAction
		want   bool
	}{
		{SheetRowActorSpaceAdmin, SheetRowActionSeeRestricted, true},
		{SheetRowActorSpaceEditor, SheetRowActionSeeRestricted, true},
		{SheetRowActorSpaceViewer, SheetRowActionSeeRestricted, false},
		{SheetRowActorShareViewer, SheetRowActionSeeRestricted, false},
		{SheetRowActorShareEditor, SheetRowActionSeeRestricted, false},
		{SheetRowActorShareAnon, SheetRowActionSeeRestricted, false},
		{SheetRowActorSpaceEditor, SheetRowActionSetVisibility, true},
		{SheetRowActorSpaceViewer, SheetRowActionSetVisibility, false},
		{SheetRowActorShareEditor, SheetRowActionSetVisibility, false},
		{SheetRowActorShareAnon, SheetRowActionSetVisibility, false},
		{SheetRowActorShareEditor, SheetRowActionMutateViaShare, false},
		{SheetRowActorSpaceEditor, SheetRowActionMutateViaShare, false},
	}
	for _, c := range cases {
		got, note := SheetRowAccessAllowed(c.actor, c.action)
		if got != c.want {
			t.Fatalf("%s × %s: got %v want %v (%s)", c.actor, c.action, got, c.want, note)
		}
	}
	if SheetRowActorForShareRole("edit") != SheetRowActorShareEditor {
		t.Fatalf("edit role mapping")
	}
	if SheetRowActorForShareRole("view") != SheetRowActorShareViewer {
		t.Fatalf("view role mapping")
	}
	rows := SheetRowShareCrossMatrix()
	if len(rows) != 18 {
		t.Fatalf("matrix size = %d, want 18", len(rows))
	}
	// PermissionMatrix 必须挂上对照表，设置页才能看到。
	pm := PermissionMatrix()
	found := 0
	for _, r := range pm {
		if r.Action == string(SheetRowActionSeeRestricted) || r.Action == string(SheetRowActionSetVisibility) {
			found++
		}
	}
	if found < 12 {
		t.Fatalf("PermissionMatrix missing sheet-row rows, found %d", found)
	}
}
