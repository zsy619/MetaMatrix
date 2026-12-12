package service

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"

	"metamatrix/api/internal/model"
)

// 条 56：未挂 Base 的纯知识表行级可见范围。
//
// 行对象可带 "visibility": "restricted"（缺省或 "space" 表示空间内可见）。
// 根级 "rowVisibility": {rowKey: "restricted"} 作为镜像保存，避免前端 migrateSheet
// 重建行对象时丢掉行上的 visibility；rowKey 优先取行 id，没有 id 时用 "#序号"。
//
// 可见规则：
//   - 空间编辑者及以上（含项目所有者）：看全部行，并可设置行可见范围；
//   - 空间浏览者：看不到 restricted 行；
//   - 公开分享访客：看不到 restricted 行。

const sheetRowRestricted = "restricted"

func sheetRowKey(row map[string]any, index int) string {
	if id, ok := row["id"].(string); ok && strings.TrimSpace(id) != "" {
		return id
	}
	return "#" + strconv.Itoa(index)
}

func decodeSheetObject(raw []byte) (map[string]any, bool) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var obj map[string]any
	if err := dec.Decode(&obj); err != nil || obj == nil {
		return nil, false
	}
	return obj, true
}

func sheetRowVisibilityMirror(obj map[string]any) map[string]string {
	out := map[string]string{}
	if m, ok := obj["rowVisibility"].(map[string]any); ok {
		for k, v := range m {
			if s, ok := v.(string); ok {
				out[k] = s
			}
		}
	}
	return out
}

// sheetRowIsRestricted 行上显式写了 visibility 以行为准，否则看镜像。
func sheetRowIsRestricted(row any, index int, mirror map[string]string) bool {
	m, ok := row.(map[string]any)
	if !ok {
		return false
	}
	if v, ok := m["visibility"].(string); ok {
		return v == sheetRowRestricted
	}
	return mirror[sheetRowKey(m, index)] == sheetRowRestricted
}

// sheetHasRowVisibility 数据里是否存在任何行级可见范围设置。
func sheetHasRowVisibility(raw []byte) bool {
	obj, ok := decodeSheetObject(raw)
	if !ok {
		return false
	}
	rows, _ := obj["rows"].([]any)
	mirror := sheetRowVisibilityMirror(obj)
	for i, row := range rows {
		if sheetRowIsRestricted(row, i, mirror) {
			return true
		}
	}
	return false
}

// filterPureSheetRows 去掉 restricted 行，并移除镜像字段（不下发给无权查看者）。
// 返回过滤后的 JSON 与是否发生了变化。
func filterPureSheetRows(raw []byte) ([]byte, bool) {
	obj, ok := decodeSheetObject(raw)
	if !ok {
		return raw, false
	}
	rows, ok := obj["rows"].([]any)
	if !ok {
		return raw, false
	}
	mirror := sheetRowVisibilityMirror(obj)
	kept := make([]any, 0, len(rows))
	removed := 0
	for i, row := range rows {
		if sheetRowIsRestricted(row, i, mirror) {
			removed++
			continue
		}
		kept = append(kept, row)
	}
	_, hadMirror := obj["rowVisibility"]
	if removed == 0 && !hadMirror {
		return raw, false
	}
	obj["rows"] = kept
	delete(obj, "rowVisibility")
	out, err := json.Marshal(obj)
	if err != nil {
		return raw, false
	}
	return out, true
}

// canSeeRestrictedSheetRows 编辑者及以上可见 restricted 行。
func (s *KnowledgeService) canSeeRestrictedSheetRows(userID, projectID, nodeID uuid.UUID) bool {
	_, err := s.getWritableNode(userID, projectID, nodeID)
	return err == nil
}

// scopePureSheetNodeData 对纯知识表的读取结果按查看者过滤行。
// 编辑者及以上拿到原始数据（含 visibility 标记，便于设置）；其他人拿不到 restricted 行，也拿不到镜像。
func (s *KnowledgeService) scopePureSheetNodeData(viewer, projectID, nodeID uuid.UUID, row *model.KnowledgeNodeData) *model.KnowledgeNodeData {
	if row == nil || row.Kind != "sheet" {
		return row
	}
	raw := []byte(row.Data)
	if _, changed := filterPureSheetRows(raw); !changed {
		return row
	}
	if s.canSeeRestrictedSheetRows(viewer, projectID, nodeID) {
		return row
	}
	filtered, _ := filterPureSheetRows(raw)
	cp := *row
	cp.Data = datatypes.JSON(filtered)
	return &cp
}

// scopePublicPureSheet 公开分享访客：纯知识表去掉 restricted 行。
// 条 56：分享/嵌入路径一律按 SheetRowActorShareAnon（见 SheetRowAccessAllowed），
// 即使分享角色是 edit，也不返回 restricted 行。
func (s *KnowledgeService) scopePublicPureSheet(nodeID uuid.UUID, raw []byte) []byte {
	if ok, _ := SheetRowAccessAllowed(SheetRowActorShareAnon, SheetRowActionSeeRestricted); ok {
		return raw
	}
	var app model.BaseApp
	if err := s.db.Where("node_id = ? AND status = 1 AND deleted_at IS NULL", nodeID).First(&app).Error; err == nil {
		return raw
	}
	filtered, _ := filterPureSheetRows(raw)
	return filtered
}

// preserveSheetRowVisibility 保存纯知识表时：
//   - 调用者若不是编辑者（理论上保存已被拒绝），不处理；
//   - 传入行若未带 visibility，且旧数据中该行是 restricted，则保留 restricted；
//   - 重建根级 rowVisibility 镜像。
func preserveSheetRowVisibility(prev, next []byte) []byte {
	obj, ok := decodeSheetObject(next)
	if !ok {
		return next
	}
	rows, ok := obj["rows"].([]any)
	if !ok {
		return next
	}
	prevRestricted := map[string]bool{}
	if pobj, ok := decodeSheetObject(prev); ok {
		pm := sheetRowVisibilityMirror(pobj)
		if prows, ok := pobj["rows"].([]any); ok {
			for i, r := range prows {
				if m, ok := r.(map[string]any); ok && sheetRowIsRestricted(r, i, pm) {
					prevRestricted[sheetRowKey(m, i)] = true
				}
			}
		}
	}
	mirror := sheetRowVisibilityMirror(obj)
	out := map[string]string{}
	for i, r := range rows {
		m, ok := r.(map[string]any)
		if !ok {
			continue
		}
		key := sheetRowKey(m, i)
		_, explicit := m["visibility"].(string)
		restricted := sheetRowIsRestricted(r, i, mirror)
		if !explicit && !restricted && prevRestricted[key] {
			restricted = true
			m["visibility"] = sheetRowRestricted
		}
		if restricted {
			out[key] = sheetRowRestricted
		}
	}
	if len(out) > 0 {
		obj["rowVisibility"] = out
	} else {
		if _, had := obj["rowVisibility"]; !had && len(prevRestricted) == 0 {
			return next
		}
		delete(obj, "rowVisibility")
	}
	b, err := json.Marshal(obj)
	if err != nil {
		return next
	}
	return b
}

// SetSheetRowVisibility 条 56：编辑者设置纯知识表某一行的可见范围（space | restricted）。
func (s *KnowledgeService) SetSheetRowVisibility(userID, projectID, nodeID uuid.UUID, rowKey, visibility string) (*model.KnowledgeNodeData, error) {
	node, err := s.getWritableNode(userID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if node.NodeType != "sheet" {
		return nil, ErrValidation
	}
	visibility = strings.TrimSpace(visibility)
	if visibility != "space" && visibility != sheetRowRestricted {
		return nil, ErrValidation
	}
	rowKey = strings.TrimSpace(rowKey)
	if rowKey == "" {
		return nil, ErrValidation
	}
	var row model.KnowledgeNodeData
	if err := s.db.Where("node_id = ?", nodeID).First(&row).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	obj, ok := decodeSheetObject(row.Data)
	if !ok {
		return nil, ErrValidation
	}
	rows, ok := obj["rows"].([]any)
	if !ok {
		return nil, ErrValidation
	}
	mirror := sheetRowVisibilityMirror(obj)
	found := false
	out := map[string]string{}
	for i, r := range rows {
		m, ok := r.(map[string]any)
		if !ok {
			continue
		}
		key := sheetRowKey(m, i)
		restricted := sheetRowIsRestricted(r, i, mirror)
		if key == rowKey {
			found = true
			restricted = visibility == sheetRowRestricted
		}
		if restricted {
			m["visibility"] = sheetRowRestricted
			out[key] = sheetRowRestricted
		} else {
			delete(m, "visibility")
		}
	}
	if !found {
		return nil, ErrValidation
	}
	if len(out) > 0 {
		obj["rowVisibility"] = out
	} else {
		delete(obj, "rowVisibility")
	}
	b, err := json.Marshal(obj)
	if err != nil {
		return nil, err
	}
	if err := s.db.Model(&model.KnowledgeNodeData{}).Where("node_id = ?", nodeID).
		Updates(map[string]any{"data": datatypes.JSON(b), "updated_at": time.Now().UTC()}).Error; err != nil {
		return nil, err
	}
	row.Data = datatypes.JSON(b)
	return &row, nil
}
