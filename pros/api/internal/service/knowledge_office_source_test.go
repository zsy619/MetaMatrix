package service

import (
	"testing"

	"github.com/google/uuid"
)

// Office 原件要保留的类型：docx / xlsx / pptx / pdf。
func TestIsOfficeSourceExt(t *testing.T) {
	for _, name := range []string{"a.docx", "A.DOCX", "b.xlsx", "c.pptx", "d.pdf"} {
		if !IsOfficeSourceExt(name) {
			t.Fatalf("%s 应该保留原件", name)
		}
	}
	for _, name := range []string{"a.md", "b.txt", "c.html", "d.doc", "e.zip"} {
		if IsOfficeSourceExt(name) {
			t.Fatalf("%s 不需要保留原件", name)
		}
	}
}

// 没有注入素材库时不报错，直接跳过（原样预览降级，在线文档正文仍然可用）。
func TestSaveOfficeSourceWithoutMediaLibrary(t *testing.T) {
	svc := &KnowledgeService{}
	source, err := svc.saveOfficeSource(uuid.New(), "a.docx", []byte("docx"))
	if err != nil {
		t.Fatalf("不应该报错：%v", err)
	}
	if source != nil {
		t.Fatalf("没有素材库时不应返回原件信息：%v", source)
	}
}

// 非 Office 类型不落素材库。
func TestSaveOfficeSourceSkipsNonOffice(t *testing.T) {
	svc := &KnowledgeService{}
	source, err := svc.saveOfficeSource(uuid.New(), "a.md", []byte("# md"))
	if err != nil {
		t.Fatalf("不应该报错：%v", err)
	}
	if source != nil {
		t.Fatalf("md 不应返回原件信息：%v", source)
	}
}
