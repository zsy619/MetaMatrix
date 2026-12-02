package media

import "testing"

func TestUploadSizeWarning(t *testing.T) {
	if UploadSizeWarning(0, MaxUploadBytes) != "" {
		t.Fatal("empty file")
	}
	if UploadSizeWarning(MaxUploadBytes/2, MaxUploadBytes) != "" {
		t.Fatal("half should stay quiet")
	}
	if UploadSizeWarning(MaxUploadBytes*9/10, MaxUploadBytes) == "" {
		t.Fatal("nine tenths should warn")
	}
	if UploadSizeWarning(MaxUploadBytes+1, MaxUploadBytes) != "" {
		t.Fatal("over the cap is rejected elsewhere")
	}
}
