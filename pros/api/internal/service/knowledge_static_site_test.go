package service

import (
	"strings"
	"testing"
)

func TestStaticSiteShouldSkipMediaFile(t *testing.T) {
	maxFile := int64(16 << 20)
	maxSite := int64(128 << 20)
	if skip, reason := staticSiteShouldSkipMediaFile(maxFile+1, maxFile, 0, maxSite); !skip || reason == "" {
		t.Fatalf("oversize file should skip, got skip=%v reason=%q", skip, reason)
	}
	if skip, _ := staticSiteShouldSkipMediaFile(1024, maxFile, maxSite-512, maxSite); !skip {
		t.Fatal("site budget overflow should skip")
	}
	if skip, reason := staticSiteShouldSkipMediaFile(1024, maxFile, 0, maxSite); skip || reason != "" {
		t.Fatalf("small file should pack, got skip=%v reason=%q", skip, reason)
	}
}

func TestRewriteStaticSiteMediaRefsURL(t *testing.T) {
	id := "11111111-1111-1111-1111-111111111111"
	html := `<p style="background:url(/media/` + id + `)"><img src="/media/` + id + `"></p>`
	got := rewriteStaticSiteMediaRefs(html, func(assetID string) (string, bool) {
		if assetID != id {
			t.Fatalf("unexpected id %s", assetID)
		}
		return "../media/" + assetID + ".png", true
	})
	wantURL := "url(../media/" + id + ".png)"
	wantSrc := `src="../media/` + id + `.png"`
	if !strings.Contains(got, wantURL) || !strings.Contains(got, wantSrc) {
		t.Fatalf("rewrite failed: %s", got)
	}
	ids := collectStaticSiteMediaIDs(html)
	if len(ids) != 1 || ids[0] != id {
		t.Fatalf("collect ids=%v", ids)
	}
	// resolve 拒绝时保留原链接
	kept := rewriteStaticSiteMediaRefs(`url(/media/`+id+`)`, func(string) (string, bool) { return "", false })
	if kept != `url(/media/`+id+`)` {
		t.Fatalf("keep original, got %s", kept)
	}
}

