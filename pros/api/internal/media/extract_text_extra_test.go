package media

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func TestExtractPDFHexString(t *testing.T) {
	// <48656C6C6F> = Hello
	raw := []byte("%PDF-1.4\nBT <48656C6C6F> Tj ET\n")
	got := ExtractSearchText("hex.pdf", "application/pdf", raw)
	if !strings.Contains(got, "Hello") {
		t.Fatalf("expected hex literal Hello, got %q", got)
	}
}

func TestExtractPDFHexStringWithSpaces(t *testing.T) {
	raw := []byte("%PDF-1.4\nBT <48 65 6C 6C 6F 48 65 78> Tj ET\n")
	got := ExtractSearchText("hex2.pdf", "application/pdf", raw)
	if !strings.Contains(got, "HelloHex") {
		t.Fatalf("expected spaced hex HelloHex, got %q", got)
	}
}

func TestExtractPDFUTF16BELiteral(t *testing.T) {
	// (FE FF 00 48 00 69) = "Hi"
	raw := []byte("%PDF-1.4\nBT (\xfe\xff\x00H\x00i) Tj ET\n")
	got := ExtractSearchText("u16.pdf", "application/pdf", raw)
	if !strings.Contains(got, "Hi") {
		t.Fatalf("expected UTF-16BE Hi, got %q", got)
	}
}

func TestExtractXLSXSharedStrings(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("xl/sharedStrings.xml")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w.Write([]byte(`<?xml version="1.0"?><sst><si><t>AlphaMarker</t></si><si><t>BetaMarker</t></si></sst>`))
	w2, err := zw.Create("xl/worksheets/sheet1.xml")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w2.Write([]byte(`<?xml version="1.0"?><worksheet><sheetData><row><c t="inlineStr"><is><t>InlineMarker</t></is></c></row></sheetData></worksheet>`))
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	got := ExtractSearchText("demo.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf.Bytes())
	if !strings.Contains(got, "AlphaMarker") || !strings.Contains(got, "BetaMarker") {
		t.Fatalf("expected shared strings, got %q", got)
	}
	if !strings.Contains(got, "InlineMarker") {
		t.Fatalf("expected inline sheet text, got %q", got)
	}
}

func TestExtractPPTXSlideText(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("ppt/slides/slide1.xml")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w.Write([]byte(`<?xml version="1.0"?><p:sld><a:t>SlideHelloMarker</a:t><a:t>MoreText</a:t></p:sld>`))
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	got := ExtractSearchText("demo.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", buf.Bytes())
	if !strings.Contains(got, "SlideHelloMarker") || !strings.Contains(got, "MoreText") {
		t.Fatalf("expected pptx text, got %q", got)
	}
}

func TestPDFToTextAvailableDoesNotPanic(t *testing.T) {
	_ = PDFToTextAvailable()
}
