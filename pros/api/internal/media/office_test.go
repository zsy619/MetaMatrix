package media

import (
	"bytes"
	"context"
	"errors"
	"io"
	"path/filepath"
	"strings"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// Office 预览：类型判断、转换器缺失时的降级信号、PDF 原件直通。
func TestOfficePreview_UnsupportedType(t *testing.T) {
	svc, userID, assetID := testService(t)
	assetID = seedAsset(t, svc, userID, assetID, "说明.txt", "text/plain", []byte("hello"))
	_, err := svc.OfficePreview(context.Background(), userID, assetID)
	if !errors.Is(err, ErrOfficeUnsupported) {
		t.Fatalf("expected ErrOfficeUnsupported, got %v", err)
	}
}

func TestOfficePreview_ConverterMissing(t *testing.T) {
	svc, userID, assetID := testService(t)
	assetID = seedAsset(t, svc, userID, assetID, "报告.docx",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document", []byte("docx-bytes"))
	// 显式指向不存在的 soffice，并且清空 PATH，确保不会误用环境里的转换器。
	svc.OfficeSoffice = filepath.Join(t.TempDir(), "no-soffice-here")
	t.Setenv("PATH", "")
	if got := svc.officeSoffice(); got != "" {
		t.Fatalf("expected no converter, got %q", got)
	}
	_, err := svc.OfficePreview(context.Background(), userID, assetID)
	if !errors.Is(err, ErrOfficeConverterMissing) {
		t.Fatalf("expected ErrOfficeConverterMissing, got %v", err)
	}
}

func TestOfficePreview_PdfPassthrough(t *testing.T) {
	svc, userID, assetID := testService(t)
	payload := []byte("%PDF-1.7\n%fake\n")
	assetID = seedAsset(t, svc, userID, assetID, "手册.pdf", "application/pdf", payload)
	out, err := svc.OfficePreview(context.Background(), userID, assetID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	defer out.Body.Close()
	body, _ := io.ReadAll(out.Body)
	if string(body) != string(payload) {
		t.Fatalf("pdf bytes mismatch: %q", string(body))
	}
	if out.Converted {
		t.Fatal("pdf should not be marked as converted")
	}
	if out.FileName != "手册.pdf" {
		t.Fatalf("unexpected file name %q", out.FileName)
	}
}

func TestOfficePdfName(t *testing.T) {
	cases := map[string]string{
		"报告.docx":       "报告.pdf",
		"/tmp/a/b.pptx": "b.pdf",
		"":              "preview.pdf",
	}
	for in, want := range cases {
		if got := officePdfName(in); got != want {
			t.Fatalf("officePdfName(%q) = %q, want %q", in, got, want)
		}
	}
}

// seedAsset 往素材库里塞一个文件，返回资产 id。
func seedAsset(t *testing.T, svc *Service, userID, assetID uuid.UUID, name, mime string, body []byte) uuid.UUID {
	t.Helper()
	if assetID == uuid.Nil {
		assetID = uuid.New()
	}
	rel, sha, size, err := WriteHashed(svc.Root, userID.String(), "file", strings.TrimPrefix(filepath.Ext(name), "."), bytes.NewReader(body))
	if err != nil {
		t.Fatalf("write hashed: %v", err)
	}
	row := &model.MediaAsset{
		ID:           assetID,
		UserID:       userID,
		MediaType:    "file",
		OriginalName: name,
		StoragePath:  rel,
		StorageDisk:  "local",
		MimeType:     mime,
		SizeBytes:    size,
		SHA256:       sha,
		Status:       "ready",
	}
	if _, err := svc.Store.InsertOrGet(context.Background(), row); err != nil {
		t.Fatalf("insert asset: %v", err)
	}
	return assetID
}
