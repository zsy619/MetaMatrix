package media

import "testing"

func TestScanUploadBytesEICAR(t *testing.T) {
	payload := []byte(`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`)
	if err := ScanUploadBytes("note.txt", payload, nil); err != ErrVirusDetected {
		t.Fatalf("want ErrVirusDetected, got %v", err)
	}
	if err := ScanUploadBytes("ok.txt", []byte("hello"), nil); err != nil {
		t.Fatal(err)
	}
}

func TestScanUploadBytesDisguisedPE(t *testing.T) {
	pe := []byte{'M', 'Z', 0x90, 0x00, 0x03}
	if err := ScanUploadBytes("report.pdf", pe, nil); err != ErrVirusDetected {
		t.Fatalf("disguised PE should fail, got %v", err)
	}
}
