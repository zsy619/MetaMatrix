package base

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/google/uuid"
)

// 对外表单只接受可以直接填写的类型，不接收公式、成员、附件和关联。
var publicFormTypes = map[string]bool{
	string(FieldText): true, string(FieldLongText): true, string(FieldNumber): true,
	string(FieldCurrency): true, string(FieldPercent): true, string(FieldRating): true,
	string(FieldDate): true, string(FieldDateTime): true, string(FieldCheckbox): true,
	string(FieldSingleSelect): true, string(FieldMultiSelect): true,
	string(FieldEmail): true, string(FieldPhone): true, string(FieldURL): true,
	string(FieldAttachment): true, string(FieldUser): true, string(FieldUserGroup): true, string(FieldLink): true,
}

// IssueFormLink 给表单视图签发或取回对外收集链接。
func (s *Service) IssueFormLink(ctx context.Context, userID, projectID, viewID uuid.UUID) (string, error) {
	if err := s.assertAccess(userID, projectID, RoleEditor); err != nil {
		return "", err
	}
	var view BaseView
	if err := s.db.WithContext(ctx).Where("id = ? AND status = 1", viewID).First(&view).Error; err != nil {
		return "", ErrViewNotFound
	}
	if view.Type != "form" {
		return "", fmt.Errorf("%w: 只有表单视图可以对外收集", ErrFieldValueInvalid)
	}
	var table BaseTable
	if err := s.db.WithContext(ctx).Where("id = ?", view.TableID).First(&table).Error; err != nil {
		return "", ErrTableNotFound
	}
	var app BaseApp
	if err := s.db.WithContext(ctx).Where("id = ? AND status = 1", table.BaseID).First(&app).Error; err != nil {
		return "", ErrBaseNotFound
	}
	if app.ProjectID != projectID {
		return "", ErrBaseNotFound
	}
	if strings.TrimSpace(view.FormToken) != "" {
		return view.FormToken, nil
	}
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	token := hex.EncodeToString(buf)
	if err := s.db.WithContext(ctx).Model(&BaseView{}).Where("id = ?", view.ID).Update("form_token", token).Error; err != nil {
		return "", err
	}
	return token, nil
}

// SubmitPublicForm 凭收集链接新建一条记录。匿名访客不能改已有记录。
func (s *Service) SubmitPublicForm(ctx context.Context, token string, fields map[string]any) (*RecordRow, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, ErrViewNotFound
	}
	var view BaseView
	if err := s.db.WithContext(ctx).Where("form_token = ? AND status = 1", token).First(&view).Error; err != nil {
		return nil, ErrViewNotFound
	}
	if view.Type != "form" {
		return nil, ErrViewNotFound
	}
	var table BaseTable
	if err := s.db.WithContext(ctx).Where("id = ?", view.TableID).First(&table).Error; err != nil {
		return nil, err
	}
	var app BaseApp
	if err := s.db.WithContext(ctx).Where("id = ? AND status = 1", table.BaseID).First(&app).Error; err != nil {
		return nil, err
	}
	idx, err := s.loadFieldIndex(ctx, table.ID)
	if err != nil {
		return nil, err
	}
	allowed := map[string]FieldMeta{}
	for _, field := range idx.byID {
		if publicFormTypes[field.Type] {
			allowed[field.ID] = field
		}
	}
	clean := map[string]any{}
	for id, value := range fields {
		field, ok := allowed[id]
		if !ok {
			return nil, fmt.Errorf("%w: 这个表单不接受该字段", ErrFieldValueInvalid)
		}
		if field.Type == string(FieldAttachment) {
			if err := rejectBlockedAttachments(value); err != nil {
				return nil, fmt.Errorf("%w: %s", ErrFieldValueInvalid, err.Error())
			}
		}
		if field.Required && publicValueEmpty(field.Type, value) {
			return nil, fmt.Errorf("%w: %s 为必填", ErrFieldValueInvalid, field.Name)
		}
		clean[id] = value
	}
	for _, field := range allowed {
		if !field.Required {
			continue
		}
		if publicValueEmpty(field.Type, clean[field.ID]) {
			return nil, fmt.Errorf("%w: %s 为必填", ErrFieldValueInvalid, field.Name)
		}
	}
	return s.CreateRecord(ctx, view.OwnerID, app.ProjectID, table.ID, RecordInput{Fields: clean})
}

func publicValueEmpty(kind string, value any) bool {
	if kind == string(FieldCheckbox) {
		return false
	}
	if value == nil {
		return true
	}
	switch v := value.(type) {
	case string:
		return strings.TrimSpace(v) == ""
	case []any:
		return len(v) == 0
	case []string:
		return len(v) == 0
	default:
		return false
	}
}

// PublicFormField 是对外表单上的一题。
type PublicFormField struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Type     string   `json:"type"`
	Required bool     `json:"required"`
	Options  []string `json:"options,omitempty"`
}

// PublicFormSchema 是打开收集链接时能看到的题目，不含已有记录。
type PublicFormSchema struct {
	Title  string            `json:"title"`
	Fields []PublicFormField `json:"fields"`
}

// DescribePublicForm 返回收集链接对应的题目。
func (s *Service) DescribePublicForm(ctx context.Context, token string) (*PublicFormSchema, error) {
	token = strings.TrimSpace(token)
	var view BaseView
	if err := s.db.WithContext(ctx).Where("form_token = ? AND status = 1", token).First(&view).Error; err != nil {
		return nil, ErrViewNotFound
	}
	var table BaseTable
	if err := s.db.WithContext(ctx).Where("id = ?", view.TableID).First(&table).Error; err != nil {
		return nil, ErrTableNotFound
	}
	idx, err := s.loadFieldIndex(ctx, table.ID)
	if err != nil {
		return nil, err
	}
	fields := make([]PublicFormField, 0, len(idx.byID))
	for _, field := range idx.byID {
		if !publicFormTypes[field.Type] {
			continue
		}
		item := PublicFormField{ID: field.ID, Name: field.Name, Type: field.Type, Required: field.Required}
		if raw, ok := field.Config["options"].([]any); ok {
			for _, opt := range raw {
				item.Options = append(item.Options, fmt.Sprint(opt))
			}
		}
		fields = append(fields, item)
	}
	return &PublicFormSchema{Title: table.Name, Fields: fields}, nil
}

// RetryMigration 清除失败标记并再跑一次旧表迁移。
func (s *Service) RetryMigration(ctx context.Context, userID, projectID, baseID uuid.UUID) (*BaseInfo, error) {
	if err := s.assertAccess(userID, projectID, RoleEditor); err != nil {
		return nil, err
	}
	var app BaseApp
	if err := s.db.WithContext(ctx).Where("id = ? AND project_id = ? AND status = 1", baseID, projectID).First(&app).Error; err != nil {
		return nil, ErrBaseNotFound
	}
	if !strings.HasPrefix(app.Migrated, "failed:") {
		return baseInfoOf(&app), nil
	}
	if app.NodeID == nil {
		return nil, fmt.Errorf("%w: 没有可重试的旧表", ErrFieldValueInvalid)
	}
	if err := s.db.WithContext(ctx).Model(&app).Update("migrated", "").Error; err != nil {
		return nil, err
	}
	if err := s.MigrateIfNeeded(ctx, userID, projectID, *app.NodeID); err != nil {
		_ = s.MarkMigrationFailed(ctx, app.ID, err.Error())
		info := baseInfoOf(&app)
		info.Migrated = "failed:" + err.Error()
		return info, err
	}
	if err := s.db.WithContext(ctx).Where("id = ?", app.ID).First(&app).Error; err != nil {
		return nil, err
	}
	return baseInfoOf(&app), nil
}
