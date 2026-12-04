package service

import (
	"encoding/json"
	"errors"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 块级增量保存（清单 v2 #2）。
//
// 现状：正文每次保存都把整篇 current_data 写回，一篇 5 万字的文档改一个段落
// 也要传 5 万字，请求体随文档长度线性膨胀，写放大与协同冲突半径都被放大。
//
// 这里补一条「只传变更块」的增量通道：
//   - 客户端给出块级操作（replace / delete / insert）；
//   - 服务端在**已存的原文**上做区间替换（不是重新序列化 DOM，
//     所以原有 HTML 的空白、实体、属性引号全部原样保留）；
//   - 拼回整篇后再走原有的 Update 管线（乐观锁、块权限守卫、抽取层、审计、
//     修订快照全部复用，不另开一条写路径）。

// ErrBlockPatchTargetNotFound 表示补丁指向的块在服务端原文里找不到。
// 调用方（客户端）应当退回整篇保存，而不是当作致命错误。
var ErrBlockPatchTargetNotFound = errors.New("block patch target not found")

const (
	// maxBlockPatches 单次增量请求允许的最大操作数。
	maxBlockPatches = 500
	// maxBlockPatchHTML 单个块允许的 HTML 长度（与单段落体量相当）。
	maxBlockPatchHTML = 1 << 20
)

// BlockPatchOp 是一次块级修改。
//
// Op 取值：
//   - replace：把 BlockID 对应的块整体换成 HTML；
//   - delete：删掉 BlockID 对应的块；
//   - insert：把 HTML 插到 AnchorID 对应的块之后（AnchorID 为空则插到最前）。
type BlockPatchOp struct {
	Op       string `json:"op"`
	BlockID  string `json:"blockId,omitempty"`
	AnchorID string `json:"anchorId,omitempty"`
	HTML     string `json:"html,omitempty"`
}

// PatchDocumentBlocksInput 是块级增量保存的入参。
type PatchDocumentBlocksInput struct {
	Patches []BlockPatchOp
	// Title 与整篇保存同一语义：为空 / nil 表示不改标题。
	Title *string
	// ExpectedSaveVersion 与整篇保存同一套乐观锁语义。
	ExpectedSaveVersion *int64
	// OperationID 幂等键；重试同一个 id 只会提交一次。
	OperationID string
}

// isNameChar 判断 HTML 标签名里的合法字符。
func isNameChar(c byte) bool {
	switch {
	case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9':
		return true
	case c == '-' || c == '_' || c == ':':
		return true
	}
	return false
}

// scanTag 解析 s[i] 处的标签，返回标签名、是否闭合、是否自闭合、标签结束位置。
func scanTag(s string, i int) (name string, closing, selfClosing bool, end int, ok bool) {
	if i < 0 || i >= len(s) || s[i] != '<' {
		return "", false, false, 0, false
	}
	j := i + 1
	if j < len(s) && s[j] == '/' {
		closing = true
		j++
	}
	start := j
	for j < len(s) && isNameChar(s[j]) {
		j++
	}
	name = s[start:j]
	if name == "" {
		return "", false, false, 0, false
	}
	quote := byte(0)
	for ; j < len(s); j++ {
		c := s[j]
		if quote != 0 {
			if c == quote {
				quote = 0
			}
			continue
		}
		if c == '"' || c == '\'' {
			quote = c
			continue
		}
		if c == '>' {
			break
		}
	}
	if j >= len(s) {
		return "", false, false, 0, false
	}
	end = j + 1
	selfClosing = !closing && end >= 2 && s[end-2] == '/'
	return name, closing, selfClosing, end, true
}

// findBlockRegion 找到带 data-block-id="id" 的元素在原文里的字节区间。
//
// 只在原文上定位，不做重新序列化：这样补丁应用后除目标块外，其余 HTML
// 与客户端保存下来的完全一致。
func findBlockRegion(html, id string) (int, int, bool) {
	if id == "" {
		return 0, 0, false
	}
	for _, quote := range []string{`"`, `'`} {
		needle := "data-block-id=" + quote + id + quote
		idx := strings.Index(html, needle)
		if idx < 0 {
			continue
		}
		tagStart := strings.LastIndex(html[:idx], "<")
		if tagStart < 0 {
			continue
		}
		name, closing, selfClosing, tagEnd, ok := scanTag(html, tagStart)
		if !ok || closing || name == "" {
			continue
		}
		if selfClosing {
			return tagStart, tagEnd, true
		}
		depth := 1
		i := tagEnd
		for i < len(html) {
			lt := strings.IndexByte(html[i:], '<')
			if lt < 0 {
				break
			}
			lt += i
			n2, c2, sc2, e2, ok2 := scanTag(html, lt)
			if !ok2 {
				i = lt + 1
				continue
			}
			if n2 == name {
				if c2 {
					depth--
					if depth == 0 {
						return tagStart, e2, true
					}
				} else if !sc2 {
					depth++
				}
			}
			i = e2
		}
	}
	return 0, 0, false
}

// ApplyBlockPatches 按顺序把块级操作应用到原文上，返回新的 HTML。
//
// 操作找不到目标块时返回 ErrBlockPatchTargetNotFound，调用方应退回整篇保存。
func ApplyBlockPatches(html string, patches []BlockPatchOp) (string, error) {
	out := html
	for _, p := range patches {
		switch p.Op {
		case "replace":
			start, end, ok := findBlockRegion(out, p.BlockID)
			if !ok {
				return "", ErrBlockPatchTargetNotFound
			}
			out = out[:start] + p.HTML + out[end:]
		case "delete":
			start, end, ok := findBlockRegion(out, p.BlockID)
			if !ok {
				return "", ErrBlockPatchTargetNotFound
			}
			out = out[:start] + out[end:]
		case "insert":
			if p.AnchorID == "" {
				out = p.HTML + out
				break
			}
			_, end, ok := findBlockRegion(out, p.AnchorID)
			if !ok {
				return "", ErrBlockPatchTargetNotFound
			}
			out = out[:end] + p.HTML + out[end:]
		default:
			return "", ErrValidation
		}
	}
	return out, nil
}

// PatchBlocks 走块级增量通道保存正文。
//
// 语义与整篇 Update 一致：同样的乐观锁、同样的块权限守卫、同样的抽取与审计。
// 区别只有请求体大小：只传变更块。
func (s *DocumentsService) PatchBlocks(ownerID, docID uuid.UUID, in PatchDocumentBlocksInput) (*model.CanvasDocument, error) {
	if len(in.Patches) == 0 || len(in.Patches) > maxBlockPatches {
		return nil, ErrValidation
	}
	for _, p := range in.Patches {
		switch p.Op {
		case "replace", "delete":
			if strings.TrimSpace(p.BlockID) == "" {
				return nil, ErrValidation
			}
		case "insert":
			if len(p.HTML) > maxBlockPatchHTML {
				return nil, ErrPayloadTooLarge
			}
		default:
			return nil, ErrValidation
		}
		if len(p.HTML) > maxBlockPatchHTML {
			return nil, ErrPayloadTooLarge
		}
	}

	if documentSpaceMoving(s.db, docID) {
		return nil, ErrSaveConflict
	}
	doc := &model.CanvasDocument{}
	if err := s.db.Where("id = ? AND owner_user_id = ?", docID, ownerID).First(doc).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}

	fields := map[string]json.RawMessage{}
	if len(doc.CurrentData) > 0 {
		if err := json.Unmarshal(doc.CurrentData, &fields); err != nil {
			return nil, ErrValidation
		}
	}
	var html string
	if raw, ok := fields["html"]; ok {
		if err := json.Unmarshal(raw, &html); err != nil {
			return nil, ErrValidation
		}
	}

	nextHTML, err := ApplyBlockPatches(html, in.Patches)
	if err != nil {
		return nil, err
	}
	if nextHTML == html {
		// 没有实际变化：不写库，直接回当前状态，避免白白推进版本号。
		return s.reloadDoc(ownerID, docID), nil
	}

	encoded, err := json.Marshal(nextHTML)
	if err != nil {
		return nil, ErrValidation
	}
	fields["html"] = encoded
	md, err := json.Marshal(htmlToMarkdown(nextHTML))
	if err != nil {
		return nil, ErrValidation
	}
	fields["markdown"] = md
	payload, err := json.Marshal(fields)
	if err != nil {
		return nil, ErrValidation
	}

	return s.Update(ownerID, docID, UpdateDocumentInput{
		Title:               in.Title,
		CurrentData:         payload,
		ExpectedSaveVersion: in.ExpectedSaveVersion,
		OperationID:         in.OperationID,
	})
}
