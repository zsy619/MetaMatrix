package base

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// ReviseLine 是一键修订报告里的一行。
type ReviseLine struct {
	Done bool   `json:"done"`
	Text string `json:"text"`
}

// ReviseReport 是一键修订的结果。已自动处理的事标 Done，仍要人处理的事不标。
type ReviseReport struct {
	Lines []ReviseLine `json:"lines"`
}

// ReviseTable 对一张表做一次能自动完成的修订。
//
// 做三件事：
//  1. 把附件、成员、关联等 JSON 投影里缺的可搜文本补上；
//  2. 重算引用 / 汇总，并补算随日期变化的公式；
//  3. 清掉视图里重复、超限或指向已删字段的排序和分组。
//
// 对外收集表仍不收附件和成员、分享页仍是旧快照，这些写进报告，不在这一次里改数据。
func (s *Service) ReviseTable(ctx context.Context, userID, projectID, tableID uuid.UUID) (*ReviseReport, error) {
	if err := s.assertAccess(userID, projectID, RoleEditor); err != nil {
		return nil, err
	}
	table, idx, err := s.loadTableSchema(ctx, userID, projectID, tableID)
	if err != nil {
		return nil, err
	}
	report := &ReviseReport{}

	filled, err := s.backfillSearchableText(ctx, tableID)
	if err != nil {
		return nil, err
	}
	if filled > 0 {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: fmt.Sprintf("已为 %d 条附件、成员或关联补上可搜文本", filled)})
	} else {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: "附件、成员和关联的可搜文本已是最新"})
	}

	if err := s.EnsureTableTimeRecalc(ctx, tableID); err != nil {
		report.Lines = append(report.Lines, ReviseLine{Text: "随日期变化的公式这次没有补算成功：" + err.Error()})
	} else {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: "已核对随日期变化的公式"})
	}

	updated, err := s.recalcComputedFields(ctx, table, idx)
	if err != nil {
		return nil, err
	}
	if len(s.collectComputedSpecs(idx)) == 0 {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: "这张表没有引用或汇总字段"})
	} else if updated > 0 {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: fmt.Sprintf("已重算 %d 条记录的引用和汇总", updated)})
	} else {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: "引用和汇总已是最新"})
	}

	cleaned, err := s.tidyTableViews(ctx, tableID, idx)
	if err != nil {
		return nil, err
	}
	if cleaned > 0 {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: fmt.Sprintf("已从 %d 个视图里去掉重复、超限或失效的排序和分组", cleaned)})
	} else {
		report.Lines = append(report.Lines, ReviseLine{Done: true, Text: "视图里的排序和分组没有需要清理的规则"})
	}

	if note := publicFormGap(idx, s.tableHasOpenForm(ctx, tableID)); note != "" {
		report.Lines = append(report.Lines, ReviseLine{Text: note})
	}
	report.Lines = append(report.Lines, ReviseLine{Text: "分享页仍读取旧版表格快照，这次不会改分享数据"})
	return report, nil
}

func (s *Service) tableHasOpenForm(ctx context.Context, tableID uuid.UUID) bool {
	var n int64
	err := s.db.WithContext(ctx).Model(&BaseView{}).
		Where("table_id = ? AND status = 1 AND type = ? AND form_token <> ''", tableID, "form").
		Count(&n).Error
	return err == nil && n > 0
}

func publicFormGap(idx *fieldIndex, open bool) string {
	if !open || idx == nil {
		return ""
	}
	var names []string
	for _, field := range idx.byID {
		switch FieldType(field.Type) {
		case FieldAttachment, FieldUser, FieldUserGroup, FieldLink, FieldDoc:
			names = append(names, field.Name)
		}
	}
	if len(names) == 0 {
		return ""
	}
	return "对外收集链接仍不收附件、成员和关联，这些字段要在表内填写"
}

func (s *Service) backfillSearchableText(ctx context.Context, tableID uuid.UUID) (int, error) {
	updated := 0
	var last uuid.UUID
	for {
		var rows []BaseRecordValue
		q := s.db.WithContext(ctx).
			Where("table_id = ? AND value_type = ?", tableID, ProjectedJSON).
			Order("id").Limit(200)
		if last != uuid.Nil {
			q = q.Where("id > ?", last)
		}
		if err := q.Find(&rows).Error; err != nil {
			return updated, err
		}
		if len(rows) == 0 {
			return updated, nil
		}
		for i := range rows {
			last = rows[i].ID
			if !fillSearchableText(&rows[i]) {
				continue
			}
			if err := s.db.WithContext(ctx).Model(&BaseRecordValue{}).
				Where("id = ?", rows[i].ID).
				Update("value_text", rows[i].ValueText).Error; err != nil {
				return updated, err
			}
			updated++
		}
		if len(rows) < 200 {
			return updated, nil
		}
	}
}

// fillSearchableText 用 JSON 里的名称和编号补可搜文本。文本已经一致时返回 false。
func fillSearchableText(row *BaseRecordValue) bool {
	if row == nil || row.ValueType != ProjectedJSON || len(row.ValueJSON) == 0 {
		return false
	}
	var decoded any
	if err := json.Unmarshal(row.ValueJSON, &decoded); err != nil {
		return false
	}
	next := searchableJSONText(decoded)
	if next == row.ValueText {
		return false
	}
	row.ValueText = next
	return true
}

func (s *Service) tidyTableViews(ctx context.Context, tableID uuid.UUID, idx *fieldIndex) (int, error) {
	known := map[string]bool{}
	if idx != nil {
		for id := range idx.byID {
			known[id.String()] = true
		}
	}
	var views []BaseView
	if err := s.db.WithContext(ctx).Where("table_id = ? AND status = 1", tableID).Find(&views).Error; err != nil {
		return 0, err
	}
	cleaned := 0
	for _, view := range views {
		cfg := map[string]any{}
		if len(view.Config) > 0 {
			if err := json.Unmarshal(view.Config, &cfg); err != nil {
				return cleaned, err
			}
		}
		dropped := tidyViewConfig(cfg, known)
		if dropped == 0 {
			continue
		}
		raw, err := json.Marshal(cfg)
		if err != nil {
			return cleaned, err
		}
		if err := s.db.WithContext(ctx).Model(&BaseView{}).Where("id = ?", view.ID).Updates(map[string]any{
			"config":  datatypes.JSON(raw),
			"version": gorm.Expr("version + 1"),
		}).Error; err != nil {
			return cleaned, err
		}
		cleaned++
	}
	return cleaned, nil
}

// tidyViewConfig 去掉排序和分组里的重复项、超限项和指向已删字段的项。
// 返回丢掉的规则条数。known 为空时不按字段是否存在过滤。
func tidyViewConfig(cfg map[string]any, known map[string]bool) int {
	if cfg == nil {
		return 0
	}
	dropped := 0
	dropped += replaceRuleList(cfg, "sorts", MaxSorts, known)
	dropped += replaceRuleList(cfg, "groups", MaxGroups, known)
	if query, ok := cfg["query"].(map[string]any); ok {
		dropped += replaceRuleList(query, "sorts", MaxSorts, known)
		dropped += replaceRuleList(query, "groups", MaxGroups, known)
	}
	if personal, ok := cfg["personal"].(map[string]any); ok {
		for _, item := range personal {
			bucket, ok := item.(map[string]any)
			if !ok {
				continue
			}
			dropped += replaceRuleList(bucket, "sorts", MaxSorts, known)
			dropped += replaceRuleList(bucket, "groups", MaxGroups, known)
			if query, ok := bucket["query"].(map[string]any); ok {
				dropped += replaceRuleList(query, "sorts", MaxSorts, known)
				dropped += replaceRuleList(query, "groups", MaxGroups, known)
			}
		}
	}
	return dropped
}

func replaceRuleList(cfg map[string]any, key string, max int, known map[string]bool) int {
	raw, ok := cfg[key]
	if !ok || raw == nil {
		return 0
	}
	next, dropped := tidyRuleList(raw, max, known)
	if dropped == 0 {
		return 0
	}
	cfg[key] = next
	return dropped
}

func tidyRuleList(raw any, max int, known map[string]bool) (any, int) {
	items, ok := raw.([]any)
	if !ok {
		return raw, 0
	}
	seen := map[string]bool{}
	out := make([]any, 0, len(items))
	dropped := 0
	for _, item := range items {
		rule, ok := item.(map[string]any)
		if !ok {
			dropped++
			continue
		}
		fieldID, _ := rule["fieldId"].(string)
		if fieldID == "" || seen[fieldID] || len(out) >= max || (len(known) > 0 && !known[fieldID]) {
			dropped++
			continue
		}
		seen[fieldID] = true
		out = append(out, rule)
	}
	return out, dropped
}
