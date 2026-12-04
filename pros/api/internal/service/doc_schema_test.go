package service

import (
	"encoding/json"
	"errors"
	"testing"

	"metamatrix/api/internal/model"

	"gorm.io/datatypes"
)

func TestNormalizePayloadSchema(t *testing.T) {
	cases := []struct {
		name    string
		in      string
		version int
		same    bool
		err     error
	}{
		{name: "missing", in: `{"html":"<p>a</p>"}`, version: 1, same: true},
		{name: "null field", in: `{"schemaVersion":null,"html":"a"}`, version: 1, same: true},
		{name: "current one", in: `{"schemaVersion":1,"id":"t"}`, version: 1, same: true},
		{name: "current two", in: `{"schemaVersion":2,"type":"y_model"}`, version: 2, same: true},
		{name: "non object", in: `[1,2]`, version: 1, same: true},
		{name: "future", in: `{"schemaVersion":3}`, err: ErrSchemaTooNew},
		{name: "illegal json", in: `{`, err: ErrValidation},
		{name: "fraction", in: `{"schemaVersion":1.5}`, err: ErrValidation},
		{name: "string", in: `{"schemaVersion":"2"}`, err: ErrValidation},
		{name: "bool", in: `{"schemaVersion":true}`, err: ErrValidation},
		{name: "zero", in: `{"schemaVersion":0}`, err: ErrValidation},
		{name: "negative", in: `{"schemaVersion":-1}`, err: ErrValidation},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out, version, err := normalizePayloadSchema([]byte(tc.in))
			if tc.err != nil {
				if !errors.Is(err, tc.err) {
					t.Fatalf("err = %v, want %v", err, tc.err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if version != tc.version {
				t.Fatalf("version = %d, want %d", version, tc.version)
			}
			if tc.same && string(out) != tc.in {
				t.Fatalf("payload was rewritten:\n got %s\nwant %s", out, tc.in)
			}
		})
	}
}

func TestMigratePayloadChainRewritesOnlyWhenRegistered(t *testing.T) {
	migrations := map[int]payloadMigration{
		1: func(obj map[string]any) error {
			obj["migratedFrom"] = 1
			return nil
		},
	}
	obj := map[string]any{"schemaVersion": float64(1), "html": "x"}
	version, changed, err := migratePayload(obj, migrations, CurrentPayloadSchemaVersion)
	if err != nil {
		t.Fatal(err)
	}
	if !changed || version != 2 {
		t.Fatalf("version=%d changed=%v", version, changed)
	}
	if obj["migratedFrom"] != 1 {
		t.Fatalf("migration did not run: %#v", obj)
	}
	if obj["schemaVersion"] != 2 {
		t.Fatalf("schemaVersion = %#v, want 2", obj["schemaVersion"])
	}

	// 空链停在原版本，不把 1 伪装成 2。
	obj = map[string]any{"schemaVersion": float64(1)}
	version, changed, err = migratePayload(obj, map[int]payloadMigration{}, CurrentPayloadSchemaVersion)
	if err != nil || changed || version != 1 {
		t.Fatalf("empty chain version=%d changed=%v err=%v", version, changed, err)
	}
}

func TestDocumentHTMLServesNewerSchema(t *testing.T) {
	doc := &model.CanvasDocument{
		CurrentData: datatypes.JSON(`{"html":"<p>仍可读</p>","schemaVersion":9}`),
	}
	if got := documentHTML(doc); got != "<p>仍可读</p>" {
		t.Fatalf("html = %q", got)
	}
	html, ok := currentDataHTML(doc.CurrentData)
	if !ok || html != "<p>仍可读</p>" {
		t.Fatalf("currentDataHTML = %q ok=%v", html, ok)
	}
}

func TestUpdateRejectsFutureSchemaWithoutWrite(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)
	before := string(doc.CurrentData)
	version := doc.SaveVersion
	_, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData:         json.RawMessage(`{"type":"dual-triangle","schemaVersion":9,"id":"t","sections":[]}`),
		ExpectedSaveVersion: &version,
	})
	if !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("err = %v, want ErrSchemaTooNew", err)
	}
	fresh, err := svc.GetOwned(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if fresh.SaveVersion != version {
		t.Fatalf("saveVersion = %d, want %d", fresh.SaveVersion, version)
	}
	if string(fresh.CurrentData) != before {
		t.Fatalf("payload was written: %s", fresh.CurrentData)
	}
	if fresh.SchemaVersion != doc.SchemaVersion {
		t.Fatalf("schema column changed to %d", fresh.SchemaVersion)
	}
}

func TestUpdateKeepsBytesWhenSchemaIsReadable(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)
	version := doc.SaveVersion
	payload := json.RawMessage(`{"html":"<p>no schema</p>","markdown":"no schema"}`)
	updated, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{
		CurrentData:         payload,
		ExpectedSaveVersion: &version,
	})
	if err != nil {
		t.Fatal(err)
	}
	if string(updated.CurrentData) != string(payload) {
		t.Fatalf("payload rewritten:\n got %s\nwant %s", updated.CurrentData, payload)
	}
	if updated.SchemaVersion != 1 {
		t.Fatalf("schema column = %d, want 1", updated.SchemaVersion)
	}
}

func TestCreateAcceptsCanvasSchemaTwoAndRejectsFuture(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, _ := newDocumentFixture(t, db)
	title := "Y"
	payload := json.RawMessage(`{"type":"y_model","schemaVersion":2,"id":"y"}`)
	created, err := svc.Create(ownerID, CreateDocumentInput{Title: &title, Data: payload})
	if err != nil {
		t.Fatal(err)
	}
	if created.SchemaVersion != 2 {
		t.Fatalf("schema column = %d, want 2", created.SchemaVersion)
	}
	if string(created.CurrentData) != string(payload) {
		t.Fatalf("payload rewritten: %s", created.CurrentData)
	}

	futureTitle := "未来"
	_, err = svc.Create(ownerID, CreateDocumentInput{
		Title: &futureTitle,
		Data:  json.RawMessage(`{"type":"dual-triangle","schemaVersion":3,"id":"future","sections":[]}`),
	})
	if !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("future create err = %v, want ErrSchemaTooNew", err)
	}
}
