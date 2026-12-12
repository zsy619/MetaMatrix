package base

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
)

// RecordComment 是返回给界面的一条评论。
type RecordComment struct {
	ID        uuid.UUID  `json:"id"`
	RecordID  uuid.UUID  `json:"recordId"`
	FieldID   *uuid.UUID `json:"fieldId,omitempty"`
	AuthorID  uuid.UUID  `json:"authorId"`
	Body      string     `json:"body"`
	CreatedAt time.Time  `json:"createdAt"`
}

func (s *Service) ListRecordComments(ctx context.Context, userID, projectID, recordID uuid.UUID) ([]RecordComment, error) {
	if err := s.assertAccess(userID, projectID, RoleViewer); err != nil {
		return nil, err
	}
	if _, err := s.scopeLoadRecord(ctx, userID, projectID, recordID); err != nil {
		return nil, err
	}
	var rows []BaseRecordComment
	if err := s.db.WithContext(ctx).Where("record_id = ?", recordID).Order("created_at ASC").Limit(200).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]RecordComment, 0, len(rows))
	for _, row := range rows {
		out = append(out, RecordComment{ID: row.ID, RecordID: row.RecordID, FieldID: row.FieldID, AuthorID: row.AuthorID, Body: row.Body, CreatedAt: row.CreatedAt})
	}
	return out, nil
}

func (s *Service) AddRecordComment(ctx context.Context, userID, projectID, recordID uuid.UUID, body string, fieldID *uuid.UUID) (*RecordComment, error) {
	if err := s.assertAccess(userID, projectID, RoleViewer); err != nil {
		return nil, err
	}
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, ErrFieldValueInvalid
	}
	rec, err := s.scopeLoadRecord(ctx, userID, projectID, recordID)
	if err != nil {
		return nil, err
	}
	row := BaseRecordComment{
		ID: uuid.New(), TenantID: projectID, ProjectID: projectID, TableID: rec.TableID,
		RecordID: recordID, FieldID: fieldID, AuthorID: userID, Body: body, CreatedAt: time.Now(),
	}
	if err := s.db.WithContext(ctx).Create(&row).Error; err != nil {
		return nil, err
	}
	return &RecordComment{ID: row.ID, RecordID: row.RecordID, FieldID: row.FieldID, AuthorID: row.AuthorID, Body: row.Body, CreatedAt: row.CreatedAt}, nil
}
