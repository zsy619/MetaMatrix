package media

import "testing"

func TestAllowlistRejectsUnlistedExt(t *testing.T) {
	SetAllowlist([]string{"pdf", "png"})
	t.Cleanup(func() { SetAllowlist(nil) })
	if err := CheckExtensionAllowed("pdf"); err != nil {
		t.Fatal(err)
	}
	if err := CheckExtensionAllowed("docx"); err == nil {
		t.Fatal("expected docx rejected by allowlist")
	}
	if err := CheckExtensionAllowed("exe"); err == nil {
		t.Fatal("expected exe blocked")
	}
}

func TestProjectAllowlistOverridesGlobal(t *testing.T) {
	SetAllowlist([]string{"pdf"})
	SetProjectAllowlist("p1", []string{"docx"})
	t.Cleanup(func() {
		SetAllowlist(nil)
		SetProjectAllowlist("p1", nil)
	})
	if err := CheckExtensionAllowedForProject("p1", "docx"); err != nil {
		t.Fatal(err)
	}
	if err := CheckExtensionAllowedForProject("p1", "pdf"); err == nil {
		t.Fatal("project allowlist should reject pdf")
	}
	if err := CheckExtensionAllowedForProject("other", "pdf"); err != nil {
		t.Fatal("other project should use global pdf")
	}
}
