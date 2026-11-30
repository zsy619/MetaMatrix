package feishu

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestFilenameFromDisposition(t *testing.T) {
	cases := map[string]string{
		`attachment; filename="contract.pdf"`:                        "contract.pdf",
		`attachment; filename*=UTF-8''%E5%90%88%E5%90%8C.pdf`:        "合同.pdf",
		`attachment; filename="plain.txt"; filename*=UTF-8''ok.xlsx`: "ok.xlsx",
		"": "",
	}
	for header, want := range cases {
		if got := filenameFromDisposition(header); got != want {
			t.Fatalf("header %q: got %q want %q", header, got, want)
		}
	}
}

func TestDownloadDriveFile(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "tenant_access_token"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"tenant_access_token": "t-123", "expire": 7200},
			})
		case strings.HasSuffix(r.URL.Path, "/files/filetok/download"):
			if got := r.Header.Get("Authorization"); got != "Bearer t-123" {
				t.Errorf("missing auth: %s", got)
			}
			w.Header().Set("Content-Disposition", `attachment; filename="scan.pdf"`)
			w.Header().Set("Content-Type", "application/pdf")
			_, _ = w.Write([]byte("%PDF-fake"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)

	client := New("app", "secret")
	client.BaseURL = srv.URL
	file, err := client.DownloadDriveFile(context.Background(), "filetok")
	if err != nil {
		t.Fatalf("download: %v", err)
	}
	if file.Name != "scan.pdf" || string(file.Data) != "%PDF-fake" {
		t.Fatalf("file = %+v", file)
	}
	if file.MimeType != "application/pdf" {
		t.Fatalf("mime = %q", file.MimeType)
	}
}

func TestExportToFileSheetXLSX(t *testing.T) {
	polls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "tenant_access_token"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"tenant_access_token": "t-123", "expire": 7200},
			})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/export_tasks"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"ticket": "tick-1"},
			})
		case r.Method == http.MethodGet && strings.Contains(r.URL.Path, "/export_tasks/tick-1"):
			polls++
			status := 2
			token := ""
			if polls >= 2 {
				status = 0
				token = "exp-file"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"result": map[string]any{
					"job_status": status,
					"file_token": token,
					"file_name":  "预算.xlsx",
				}},
			})
		case strings.HasSuffix(r.URL.Path, "/export_tasks/file/exp-file/download"):
			w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
			_, _ = w.Write([]byte("xlsx-bytes"))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(r.URL.Path))
		}
	}))
	t.Cleanup(srv.Close)

	client := New("app", "secret")
	client.BaseURL = srv.URL
	client.PollWait = time.Nanosecond
	file, err := client.ExportToFile(context.Background(), "sht123", "sheet", "xlsx")
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	if file.Name != "预算.xlsx" || string(file.Data) != "xlsx-bytes" {
		t.Fatalf("file = %+v", file)
	}
	if polls < 2 {
		t.Fatalf("expected to poll through in-progress status, polls=%d", polls)
	}
}

func TestDownloadDriveFileReportsHTTPError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "tenant_access_token") {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"tenant_access_token": "t-123", "expire": 7200},
			})
			return
		}
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"code":1069902,"msg":"no permission"}`))
	}))
	t.Cleanup(srv.Close)
	client := New("app", "secret")
	client.BaseURL = srv.URL
	_, err := client.DownloadDriveFile(context.Background(), "missing")
	if err == nil || !strings.Contains(err.Error(), "403") {
		t.Fatalf("want visible http error, got %v", err)
	}
}
