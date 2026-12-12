package service

import (
	"testing"
)

func TestNormalizePublicSiteSlug(t *testing.T) {
	ok, err := NormalizePublicSiteSlug(" Docs-Demo ")
	if err != nil || ok != "docs-demo" {
		t.Fatalf("got %q err=%v", ok, err)
	}
	if _, err := NormalizePublicSiteSlug("Bad_Slug"); err == nil {
		t.Fatal("underscore should fail")
	}
	if _, err := NormalizePublicSiteSlug("a"); err == nil {
		t.Fatal("too short")
	}
}

func TestNormalizePublicDomain(t *testing.T) {
	ok, err := NormalizePublicDomain("https://Docs.Example.com/path")
	if err != nil || ok != "docs.example.com" {
		t.Fatalf("got %q err=%v", ok, err)
	}
	if _, err := NormalizePublicDomain("127.0.0.1"); err == nil {
		t.Fatal("IP should fail")
	}
}
