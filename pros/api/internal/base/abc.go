package base

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"metamatrix/api/internal/kbabc"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// assertUniqueFields 在字段配置 unique=true 时拒绝与其他记录重复的非空值。
func (s *Service) assertUniqueFields(ctx context.Context, tableID, recordID uuid.UUID, idx *fieldIndex, patch map[string]any) error {
	for id, meta := range idx.byID {
		unique, _ := meta.Config["unique"].(bool)
		if !unique {
			continue
		}
		raw, ok := patch[id.String()]
		if !ok || raw == nil {
			continue
		}
		text := strings.TrimSpace(fmt.Sprint(raw))
		if text == "" || text == "<nil>" {
			continue
		}
		var count int64
		err := s.db.WithContext(ctx).Model(&BaseRecordValue{}).
			Where("table_id = ? AND field_id = ? AND value_text = ? AND record_id <> ?", tableID, id, text, recordID).
			Count(&count).Error
		if err != nil {
			return err
		}
		if count > 0 {
			return fmt.Errorf("%w: %s 的值已存在", ErrFieldValueInvalid, meta.Name)
		}
	}
	return nil
}

// noteStatusSpans 在单选字段变化时关闭上一段并打开新的停留区间。
func (s *Service) noteStatusSpans(ctx context.Context, projectID, recordID uuid.UUID, patch map[string]any) {
	if len(patch) == 0 {
		return
	}
	now := time.Now().UTC()
	for key, value := range patch {
		fieldID, err := uuid.Parse(key)
		if err != nil {
			continue
		}
		var field BaseField
		if err := s.db.WithContext(ctx).Select("type").Where("id = ?", fieldID).First(&field).Error; err != nil || field.Type != string(FieldSingleSelect) {
			continue
		}
		text := strings.TrimSpace(fmt.Sprint(value))
		var open BaseStatusSpan
		err = s.db.WithContext(ctx).
			Where("record_id = ? AND field_id = ? AND ended_at IS NULL", recordID, fieldID).
			First(&open).Error
		if err == nil {
			if open.Value == text {
				continue
			}
			_ = s.db.WithContext(ctx).Model(&open).Update("ended_at", now).Error
		}
		if text == "" {
			continue
		}
		_ = s.db.WithContext(ctx).Create(&BaseStatusSpan{
			ID: uuid.New(), ProjectID: projectID, RecordID: recordID, FieldID: fieldID, Value: text, StartedAt: now,
		}).Error
	}
}

// StatusDurations 返回某记录各状态值的累计停留秒数。
func (s *Service) StatusDurations(ctx context.Context, userID, projectID, recordID uuid.UUID) (map[string]int64, error) {
	if _, err := s.scopeLoadRecord(ctx, userID, projectID, recordID); err != nil {
		return nil, err
	}
	var rows []BaseStatusSpan
	if err := s.db.WithContext(ctx).Where("record_id = ?", recordID).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := map[string]int64{}
	now := time.Now().UTC()
	for _, row := range rows {
		end := now
		if row.EndedAt != nil {
			end = *row.EndedAt
		}
		sec := int64(end.Sub(row.StartedAt).Seconds())
		if sec < 0 {
			sec = 0
		}
		key := row.FieldID.String() + ":" + row.Value
		out[key] += sec
	}
	return out, nil
}

// AggregateTable 在当前用户可见的记录上做透视 / 计数，最多 5000 行。
func (s *Service) AggregateTable(ctx context.Context, userID, projectID, tableID uuid.UUID, rowField, colField, valField, agg string) ([]kbabc.PivotCell, error) {
	if err := s.assertAccess(userID, projectID, RoleViewer); err != nil {
		return nil, err
	}
	var table BaseTable
	if err := s.db.WithContext(ctx).Where("id = ?", tableID).First(&table).Error; err != nil {
		return nil, ErrRecordNotFound
	}
	var app model.BaseApp
	if err := s.db.WithContext(ctx).Where("id = ? AND project_id = ?", table.BaseID, projectID).First(&app).Error; err != nil {
		return nil, ErrRecordNotFound
	}
	q := s.applyRecordScope(s.db.WithContext(ctx).Where("table_id = ? AND deleted_at IS NULL", tableID), userID, projectID, "")
	var records []BaseRecord
	if err := q.Limit(5000).Find(&records).Error; err != nil {
		return nil, err
	}
	rows := make([]map[string]string, 0, len(records))
	for _, rec := range records {
		data := map[string]any{}
		_ = json.Unmarshal(rec.Data, &data)
		flat := map[string]string{}
		for key, value := range data {
			flat[key] = strings.TrimSpace(fmt.Sprint(value))
		}
		rows = append(rows, flat)
	}
	if agg == "" {
		agg = "count"
	}
	return kbabc.Pivot(rows, rowField, colField, valField, agg), nil
}

// FillRecordSummary 把其他字段收成一段文字写进目标字段。
func (s *Service) FillRecordSummary(ctx context.Context, userID, projectID, recordID, fieldID uuid.UUID) (*RecordRow, error) {
	rec, err := s.scopeLoadRecord(ctx, userID, projectID, recordID)
	if err != nil {
		return nil, err
	}
	table, idx, err := s.loadTableSchema(ctx, userID, projectID, rec.TableID)
	if err != nil {
		return nil, err
	}
	_ = table
	data := map[string]any{}
	_ = json.Unmarshal(rec.Data, &data)
	pairs := make([][2]string, 0, len(idx.byID))
	for id, meta := range idx.byID {
		if meta.Type == "button" || meta.Type == "formula" {
			continue
		}
		pairs = append(pairs, [2]string{meta.Name, strings.TrimSpace(fmt.Sprint(data[id.String()]))})
	}
	summary := kbabc.SummarizeFields(pairs, "")
	return s.UpdateRecord(ctx, userID, projectID, recordID, RecordInput{Fields: map[string]any{fieldID.String(): summary}})
}

// IssueRecordShare 签发一条记录的只读链接。
func (s *Service) IssueRecordShare(ctx context.Context, userID, projectID, recordID uuid.UUID) (*BaseRecordShare, error) {
	if err := s.assertAccess(userID, projectID, RoleEditor); err != nil {
		return nil, err
	}
	if _, err := s.scopeLoadRecord(ctx, userID, projectID, recordID); err != nil {
		return nil, err
	}
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	row := &BaseRecordShare{
		ID: uuid.New(), ProjectID: projectID, RecordID: recordID, Token: hex.EncodeToString(buf),
		CreatedBy: userID, CreatedAt: time.Now().UTC(),
	}
	if err := s.db.WithContext(ctx).Create(row).Error; err != nil {
		return nil, err
	}
	return row, nil
}

// PublicRecord 凭令牌读取一条记录的字段文本。过期或不可见返回不存在。
func (s *Service) PublicRecord(ctx context.Context, token string) (map[string]any, error) {
	var share BaseRecordShare
	if err := s.db.WithContext(ctx).Where("token = ?", strings.TrimSpace(token)).First(&share).Error; err != nil {
		return nil, ErrRecordNotFound
	}
	if share.ExpiresAt != nil && share.ExpiresAt.Before(time.Now().UTC()) {
		return nil, ErrRecordNotFound
	}
	rec, err := s.scopeLoadRecord(ctx, share.CreatedBy, share.ProjectID, share.RecordID)
	if err != nil {
		return nil, ErrRecordNotFound
	}
	data := map[string]any{}
	_ = json.Unmarshal(rec.Data, &data)
	return map[string]any{"recordId": rec.ID, "fields": data, "updatedAt": rec.UpdatedAt}, nil
}

// SaveExternalSource 记住一张表的 JSON 地址和字段映射。
func (s *Service) SaveExternalSource(ctx context.Context, userID, projectID, tableID uuid.UUID, rawURL, mapping string) (*BaseExternalSource, error) {
	if err := s.assertAccess(userID, projectID, RoleEditor); err != nil {
		return nil, err
	}
	if err := kbabc.RejectPrivateHost(rawURL); err != nil {
		return nil, fmt.Errorf("%w: %s", ErrFieldValueInvalid, err.Error())
	}
	if mapping == "" {
		mapping = "{}"
	}
	now := time.Now().UTC()
	row := BaseExternalSource{ID: uuid.New(), ProjectID: projectID, TableID: tableID, URL: rawURL, Mapping: mapping, UpdatedAt: now}
	err := s.db.WithContext(ctx).Where("table_id = ?", tableID).
		Assign(map[string]any{"url": rawURL, "mapping": mapping, "project_id": projectID, "updated_at": now}).
		FirstOrCreate(&row).Error
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// PullExternalSource 拉取 JSON 数组并按映射新建记录，最多 200 行。
func (s *Service) PullExternalSource(ctx context.Context, userID, projectID, tableID uuid.UUID) (int, error) {
	var src BaseExternalSource
	if err := s.db.WithContext(ctx).Where("table_id = ? AND project_id = ?", tableID, projectID).First(&src).Error; err != nil {
		return 0, ErrRecordNotFound
	}
	body, err := fetchPublicJSON(ctx, src.URL)
	if err != nil {
		_ = s.db.Model(&src).Update("last_error", err.Error()).Error
		return 0, fmt.Errorf("%w: %s", ErrFieldValueInvalid, err.Error())
	}
	var rows []map[string]any
	if err := json.Unmarshal(body, &rows); err != nil {
		return 0, fmt.Errorf("%w: 外部数据须是 JSON 数组", ErrFieldValueInvalid)
	}
	mapping := map[string]string{}
	_ = json.Unmarshal([]byte(src.Mapping), &mapping)
	if len(rows) > 200 {
		rows = rows[:200]
	}
	created := 0
	for _, item := range rows {
		fields := map[string]any{}
		for from, fieldID := range mapping {
			if value, ok := item[from]; ok {
				fields[fieldID] = value
			}
		}
		if len(fields) == 0 {
			continue
		}
		if _, err := s.CreateRecord(ctx, userID, projectID, tableID, RecordInput{Fields: fields}); err != nil {
			continue
		}
		created++
	}
	now := time.Now().UTC()
	_ = s.db.Model(&src).Updates(map[string]any{"last_sync_at": now, "last_error": "", "updated_at": now}).Error
	return created, nil
}

func fetchPublicJSON(ctx context.Context, rawURL string) ([]byte, error) {
	if err := kbabc.RejectPrivateHost(rawURL); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	ips, err := net.LookupIP(resp.Request.URL.Hostname())
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		if kbabc.IsPrivateIP(ip) {
			return nil, fmt.Errorf("不允许访问内网地址")
		}
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("外部数据返回 %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 1<<20))
}

// TouchCellPresence 记下谁正停在哪个单元格。
func (s *Service) TouchCellPresence(ctx context.Context, userID, projectID, tableID, recordID, fieldID uuid.UUID, name string) error {
	if err := s.assertAccess(userID, projectID, RoleViewer); err != nil {
		return err
	}
	now := time.Now().UTC()
	row := BaseCellPresence{TableID: tableID, UserID: userID, RecordID: recordID, FieldID: fieldID, Name: name, LastSeen: now}
	return s.db.WithContext(ctx).Where("table_id = ? AND user_id = ?", tableID, userID).
		Assign(map[string]any{"record_id": recordID, "field_id": fieldID, "name": name, "last_seen": now}).
		FirstOrCreate(&row).Error
}

// ListCellPresence 返回 30 秒内的单元格光标。
func (s *Service) ListCellPresence(ctx context.Context, userID, projectID, tableID uuid.UUID) ([]BaseCellPresence, error) {
	if err := s.assertAccess(userID, projectID, RoleViewer); err != nil {
		return nil, err
	}
	var rows []BaseCellPresence
	err := s.db.WithContext(ctx).Where("table_id = ? AND last_seen > ?", tableID, time.Now().UTC().Add(-30*time.Second)).Find(&rows).Error
	return rows, err
}

// fireAutomationWebhooks 在规则带 webhook 时通知外部地址。失败只记在调用方日志，不回滚记录。
func (s *Service) fireAutomationWebhooks(projectID, recordID uuid.UUID, patch map[string]any) {
	var rec BaseRecord
	if err := s.db.Where("id = ?", recordID).First(&rec).Error; err != nil {
		return
	}
	var table BaseTable
	if err := s.db.Select("settings").Where("id = ?", rec.TableID).First(&table).Error; err != nil {
		return
	}
	var bag struct {
		Automations []struct {
			WhenField string `json:"whenField"`
			Equals    string `json:"equals"`
			Webhook   string `json:"webhook"`
		} `json:"automations"`
	}
	_ = json.Unmarshal(table.Settings, &bag)
	data := map[string]any{}
	_ = json.Unmarshal(rec.Data, &data)
	for _, rule := range bag.Automations {
		if strings.TrimSpace(rule.Webhook) == "" {
			continue
		}
		if _, touched := patch[rule.WhenField]; !touched && rule.WhenField != "" {
			continue
		}
		if rule.Equals != "" && fmt.Sprint(data[rule.WhenField]) != rule.Equals {
			continue
		}
		if kbabc.RejectPrivateHost(rule.Webhook) != nil {
			continue
		}
		payload, _ := json.Marshal(map[string]any{"projectId": projectID, "recordId": recordID, "fields": data})
		req, err := http.NewRequest(http.MethodPost, rule.Webhook, bytes.NewReader(payload))
		if err != nil {
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		client := &http.Client{Timeout: 4 * time.Second}
		resp, err := client.Do(req)
		if err == nil {
			resp.Body.Close()
		}
	}
}
