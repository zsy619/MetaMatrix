package service

import (
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// activityLogsLite 用"旧列宽"复现历史故障：action 是 varchar(96)。
// 写超长 action 时第一次插入会失败，Record 应当截断后重试成功。
type activityLogsLite struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	UserID    uuid.UUID `gorm:"type:uuid;not null"`
	Category  string    `gorm:"type:varchar(32);not null"`
	Action    string    `gorm:"type:varchar(96);not null;check:chk_al_action,length(action)<=96"`
	Status    string    `gorm:"type:varchar(16);not null"`
	Method    string    `gorm:"type:varchar(8)"`
	Path      string    `gorm:"type:varchar(255);check:chk_al_path,length(path)<=255"`
	Detail    string    `gorm:"type:varchar(500);check:chk_al_detail,length(detail)<=500"`
	IP        string    `gorm:"type:varchar(64)"`
	UserAgent string    `gorm:"type:varchar(255);check:chk_al_path,length(path)<=255"`
	RequestID string    `gorm:"type:varchar(64)"`
	CreatedAt time.Time `gorm:"not null"`
}

func (activityLogsLite) TableName() string { return "core_activity_logs" }

func newActivityLogTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+uuid.New().String()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("db handle: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := db.AutoMigrate(&activityLogsLite{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return db
}

// TestActivityRecordTruncatesOverlongFields 超长字段应被截断后落库，而不是丢弃。
func TestActivityRecordTruncatesOverlongFields(t *testing.T) {
	db := newActivityLogTestDB(t)
	svc := NewActivityService(db)

	before := AuditWriteFailures()
	svc.Record(model.ActivityLog{
	UserID:   uuid.New(),
	Category: "operation",
		Action:   strings.Repeat("A", 300),
		Status:   "success",
		Detail:   strings.Repeat("D", 900),
		Path:     strings.Repeat("P", 400),
})

	var got activityLogsLite
	if err := db.First(&got).Error; err != nil {
		t.Fatalf("expected truncated audit row to exist: %v", err)
	}
	if len([]rune(got.Action)) != auditActionMax {
		t.Fatalf("action not truncated: got %d runes, want %d", len([]rune(got.Action)), auditActionMax)
	}
	if len([]rune(got.Detail)) != auditDetailMax {
		t.Fatalf("detail not truncated: got %d runes, want %d", len([]rune(got.Detail)), auditDetailMax)
	}
	if len([]rune(got.Path)) != auditPathMax {
		t.Fatalf("path not truncated: got %d runes, want %d", len([]rune(got.Path)), auditPathMax)
	}
	if AuditWriteFailures() <= before {
		t.Fatalf("failure counter not incremented")
	}
}

// TestActivityRecordNormalWriteKeepsFullText 正常写入不应截断内容。
func TestActivityRecordNormalWriteKeepsFullText(t *testing.T) {
	db := newActivityLogTestDB(t)
	svc := NewActivityService(db)

	action := "POST /projects/x/knowledge/nodes"
	svc.Record(model.ActivityLog{
		UserID:   uuid.New(),
		Category: "operation",
		Action:   action,
		Status:   "success",
	})

	var got activityLogsLite
	if err := db.First(&got).Error; err != nil {
		t.Fatalf("expected audit row: %v", err)
	}
	if got.Action != action {
		t.Fatalf("action altered: got %q", got.Action)
	}
}
