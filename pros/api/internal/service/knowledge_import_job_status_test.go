package service

import "testing"

func TestInferKbImportJobStatus(t *testing.T) {
	if inferKbImportJobStatus(5, 5, 0) != "succeeded" {
		t.Fatal("no fail => succeeded")
	}
	if inferKbImportJobStatus(5, 2, 3) != "partial" {
		t.Fatal("some fail => partial")
	}
	if inferKbImportJobStatus(5, 0, 5) != "failed" {
		t.Fatal("all fail => failed")
	}
	if inferKbImportJobStatus(3, 0, 2) != "failed" {
		t.Fatal("done 0 with fails => failed")
	}
}

func TestCreateImportJobInfersPartialWhenFailedWithoutStatus(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)

	job, err := svc.CreateImportJobRecord(owner, project.ID, "feishu", 5, map[string]any{
		"failed": float64(2),
		"rows":   []any{},
	})
	if err != nil {
		t.Fatal(err)
	}
	if job.Status != "partial" {
		t.Fatalf("status=%q want partial", job.Status)
	}
	if job.Failed != 2 || job.Done != 3 {
		t.Fatalf("done/failed = %d/%d", job.Done, job.Failed)
	}

	cancelled, err := svc.CancelImportJobRecord(owner, project.ID, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if cancelled.Status != "cancelled" {
		t.Fatalf("cancel status=%q", cancelled.Status)
	}

	okJob, err := svc.CreateImportJobRecord(owner, project.ID, "notion", 2, map[string]any{
		"status": "succeeded",
		"done":   float64(2),
		"failed": float64(0),
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CancelImportJobRecord(owner, project.ID, okJob.ID); err == nil {
		t.Fatal("succeeded job must not cancel")
	}
}


func TestUpdateImportJobRecord(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)

	job, err := svc.CreateImportJobRecord(owner, project.ID, "local", 3, map[string]any{
		"status": "running",
		"done":   float64(0),
		"failed": float64(0),
	})
	if err != nil {
		t.Fatal(err)
	}
	if job.Status != "running" {
		t.Fatalf("create status=%q", job.Status)
	}

	upd, err := svc.UpdateImportJobRecord(owner, project.ID, job.ID, "partial", 2, 1, map[string]any{"note": "bg"})
	if err != nil {
		t.Fatal(err)
	}
	if upd.Status != "partial" || upd.Done != 2 || upd.Failed != 1 {
		t.Fatalf("got status=%s done=%d failed=%d", upd.Status, upd.Done, upd.Failed)
	}
}
