package service

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestRelatedDocsReason(t *testing.T) {
	_, owner, project, svc, fixture := buildDSLFixture(t)

	rows, err := svc.RelatedDocs(owner, project.ID, fixture.docA, 10)
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]RelatedDoc{}
	for _, row := range rows {
		byID[row.DocID] = row
	}
	// C 引用了 A：A 的推荐里应该有 C，理由是「被 N 篇文档引用」。
	related, ok := byID[fixture.docC.String()]
	if !ok {
		t.Fatalf("rows = %+v", rows)
	}
	if !strings.Contains(related.Reason, "被 1 篇文档引用") {
		t.Fatalf("reason = %q", related.Reason)
	}
	if related.Score <= 0 {
		t.Fatalf("score = %v", related.Score)
	}
	// 同一作者也是一个判据。
	sameAuthor, ok := byID[fixture.docB.String()]
	if !ok || !strings.Contains(sameAuthor.Reason, "同一作者") {
		t.Fatalf("same author row = %+v", sameAuthor)
	}
}

func TestRelatedDocsRejectsOtherProject(t *testing.T) {
	db, owner, project, svc, fixture := buildDSLFixture(t)
	other, err := NewProjectsService(db).Create(owner, "别的项目", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RelatedDocs(owner, other.ID, fixture.docA, 10); !errors.Is(err, ErrDocumentNotFound) {
		t.Fatalf("err = %v", err)
	}
	if _, err := svc.RelatedDocs(owner, project.ID, uuid.New(), 10); !errors.Is(err, ErrDocumentNotFound) {
		t.Fatalf("err = %v", err)
	}
}

func TestAskSpaceCitedReturnsSentenceCitation(t *testing.T) {
	_, owner, project, svc, _ := buildDSLFixture(t)

	answers, err := svc.AskSpaceCited(owner, project.ID, "预算超支多少", 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(answers) == 0 {
		t.Fatal("answers must not be empty")
	}
	found := false
	for _, answer := range answers {
		if answer.DocumentID == "" {
			t.Fatalf("answer = %+v", answer)
		}
		for _, cite := range answer.Citations {
			if cite.Quote == "" || cite.End <= cite.Start {
				t.Fatalf("citation = %+v", cite)
			}
			if strings.Contains(cite.Quote, "预算") {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("no citation mentions 预算: %+v", answers)
	}
}
