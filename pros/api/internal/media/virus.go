package media

import (
	"bytes"
	"context"
	"errors"
	"os/exec"
	"strings"
	"time"
)

// ErrVirusDetected 上传内容命中病毒特征或外部扫描器拒绝。
var ErrVirusDetected = errors.New("virus or malware signature detected")

var eicarMarker = []byte("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")

// ScanUploadBytes 写入附件库前轻量扫描：EICAR、伪装 PE/ELF、可选 clamscan。
func ScanUploadBytes(name string, head []byte, full []byte) error {
	payload := head
	if len(full) > 0 {
		payload = full
	}
	if len(payload) == 0 {
		return nil
	}
	if bytes.Contains(payload, eicarMarker) {
		return ErrVirusDetected
	}
	lower := strings.ToLower(strings.TrimSpace(name))
	if looksLikeExecutable(payload) && !hasExecExt(lower) {
		return ErrVirusDetected
	}
	if path, err := exec.LookPath("clamscan"); err == nil && path != "" {
		return runClamscan(path, payload)
	}
	return nil
}

func hasExecExt(name string) bool {
	for _, ext := range []string{".exe", ".dll", ".so", ".dylib", ".bin"} {
		if strings.HasSuffix(name, ext) {
			return true
		}
	}
	return false
}

func looksLikeExecutable(b []byte) bool {
	if len(b) >= 2 && b[0] == 'M' && b[1] == 'Z' {
		return true
	}
	if len(b) >= 4 && b[0] == 0x7f && b[1] == 'E' && b[2] == 'L' && b[3] == 'F' {
		return true
	}
	return false
}

func runClamscan(bin string, payload []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, "--no-summary", "--stdout", "-")
	cmd.Stdin = bytes.NewReader(payload)
	out, err := cmd.CombinedOutput()
	text := string(out)
	if strings.Contains(text, "FOUND") {
		return ErrVirusDetected
	}
	if err != nil {
		// exit 1 = found; other errors: 不阻断上传
		if ee, ok := err.(*exec.ExitError); ok && ee.ExitCode() == 1 {
			return ErrVirusDetected
		}
		return nil
	}
	return nil
}
