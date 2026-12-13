package content

import (
	"strings"
	"unicode/utf8"
)

type quoteHit struct {
	blockID string
	offset  int
	docOff  int
}

func absInt(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func quoteIndexes(s, q string) []int {
	if q == "" {
		return nil
	}
	var out []int
	start := 0
	for start <= len(s) {
		i := strings.Index(s[start:], q)
		if i < 0 {
			return out
		}
		abs := start + i
		out = append(out, abs)
		start = abs + 1
	}
	return out
}

func collectQuoteHits(blocks []Block, q string) []quoteHit {
	var hits []quoteHit
	cursor := 0
	for _, b := range blocks {
		n := utf8.RuneCountInString(b.Text)
		for _, idx := range quoteIndexes(b.Text, q) {
			off := utf8.RuneCountInString(b.Text[:idx])
			hits = append(hits, quoteHit{blockID: b.ID, offset: off, docOff: cursor + off})
		}
		cursor += n
	}
	return hits
}

func pickClosestHit(hits []quoteHit, hint int) quoteHit {
	best := hits[0]
	bestDist := absInt(best.docOff - hint)
	for _, h := range hits[1:] {
		d := absInt(h.docOff - hint)
		if d < bestDist {
			best, bestDist = h, d
		}
	}
	return best
}

// ResolveCommentAnchor 把旧的原文片段 / 正文字符偏移映射到块 ID 与块内偏移。
// 引用出现多次时，优先选离 anchorFrom 最近的一次；对不上时 ok=false，调用方应保留旧 Anchor/Quote 作为降级路径。
func ResolveCommentAnchor(blocks []Block, quote string, anchorFrom int) (blockID string, offset int, ok bool) {
	q := strings.TrimSpace(quote)
	if q != "" {
		hits := collectQuoteHits(blocks, q)
		switch len(hits) {
		case 0:
			// 引用对不上时再走文档级偏移。
		case 1:
			return hits[0].blockID, hits[0].offset, true
		default:
			if anchorFrom >= 0 {
				hit := pickClosestHit(hits, anchorFrom)
				return hit.blockID, hit.offset, true
			}
			return hits[0].blockID, hits[0].offset, true
		}
	}
	if anchorFrom < 0 {
		return "", -1, false
	}
	cursor := 0
	for _, b := range blocks {
		n := utf8.RuneCountInString(b.Text)
		if anchorFrom < cursor+n || (n == 0 && anchorFrom == cursor) {
			off := anchorFrom - cursor
			if off < 0 {
				off = 0
			}
			if off > n {
				off = n
			}
			return b.ID, off, true
		}
		cursor += n
	}
	return "", -1, false
}

// MapCommentAnchor 在同一块正文改写后重算块内偏移。优先用唯一/最接近的引用，其次用前后缀对齐；引用被删掉且对不齐时 ok=false。
func MapCommentAnchor(oldText, newText, quote string, oldOffset int) (offset int, ok bool) {
	mapped, mappedOK := mapRuneOffset(oldText, newText, oldOffset)
	q := strings.TrimSpace(quote)
	if q != "" {
		idxs := quoteIndexes(newText, q)
		if len(idxs) == 1 {
			return utf8.RuneCountInString(newText[:idxs[0]]), true
		}
		if len(idxs) > 1 {
			hint := oldOffset
			if mappedOK {
				hint = mapped
			}
			best := idxs[0]
			bestOff := utf8.RuneCountInString(newText[:best])
			bestDist := absInt(bestOff - hint)
			for _, idx := range idxs[1:] {
				off := utf8.RuneCountInString(newText[:idx])
				d := absInt(off - hint)
				if d < bestDist {
					best, bestOff, bestDist = idx, off, d
				}
			}
			return bestOff, true
		}
		return 0, false
	}
	return mapped, mappedOK
}

// commentContextRadius 是批注上下文快照的半径（rune）。
const commentContextRadius = 40

// CommentContext 取引用文本在块内的前后上下文快照（各约 40 rune）。
// 找不到块或块已消失时返回空串，调用方按无快照处理。
func CommentContext(blocks []Block, blockID string, offset, quoteLen int) (before, after string) {
	if blockID == "" {
		return "", ""
	}
	var text string
	found := false
	for _, b := range blocks {
		if b.ID == blockID {
			text, found = b.Text, true
			break
		}
	}
	if !found {
		return "", ""
	}
	runes := []rune(text)
	if offset < 0 {
		offset = 0
	}
	if offset > len(runes) {
		offset = len(runes)
	}
	end := offset + quoteLen
	if quoteLen < 0 {
		end = offset
	}
	if end > len(runes) {
		end = len(runes)
	}
	start := offset - commentContextRadius
	if start < 0 {
		start = 0
	}
	tail := end + commentContextRadius
	if tail > len(runes) {
		tail = len(runes)
	}
	return string(runes[start:offset]), string(runes[end:tail])
}

// ContextMatchBlock 在引用文本已消失时，用前后文快照找最可能的块与偏移。
// 只有前文或后文命中才返回 ok=true；两者都命中但位置矛盾时默认不匹配。
func ContextMatchBlock(blocks []Block, before, after string) (blockID string, offset int, ok bool) {
	before = strings.TrimSpace(before)
	after = strings.TrimSpace(after)
	if before == "" && after == "" {
		return "", -1, false
	}
	bestID := ""
	bestOff := -1
	bestScore := 0
	for _, b := range blocks {
		text := b.Text
		switch {
		case before != "" && after != "":
			bi := strings.LastIndex(text, before)
			ai := strings.Index(text, after)
			if bi >= 0 && ai >= 0 && bi+len(before) <= ai {
				score := len(before) + len(after)
				if score > bestScore {
					bestScore = score
					bestID = b.ID
					bestOff = utf8.RuneCountInString(text[:bi+len(before)])
				}
			}
		case before != "":
			if bi := strings.LastIndex(text, before); bi >= 0 {
				score := len(before)
				if score > bestScore {
					bestScore = score
					bestID = b.ID
					bestOff = utf8.RuneCountInString(text[:bi+len(before)])
				}
			}
		default:
			if ai := strings.Index(text, after); ai >= 0 {
				score := len(after)
				if score > bestScore {
					bestScore = score
					bestID = b.ID
					bestOff = utf8.RuneCountInString(text[:ai])
				}
			}
		}
	}
	if bestID == "" {
		return "", -1, false
	}
	return bestID, bestOff, true
}

func mapRuneOffset(oldText, newText string, off int) (int, bool) {
	oldR := []rune(oldText)
	newR := []rune(newText)
	if off < 0 {
		return 0, false
	}
	if off > len(oldR) {
		off = len(oldR)
	}
	prefix := 0
	for prefix < len(oldR) && prefix < len(newR) && oldR[prefix] == newR[prefix] {
		prefix++
	}
	suffix := 0
	for suffix < len(oldR)-prefix && suffix < len(newR)-prefix &&
		oldR[len(oldR)-1-suffix] == newR[len(newR)-1-suffix] {
		suffix++
	}
	if off <= prefix {
		return off, true
	}
	fromEnd := len(oldR) - off
	if fromEnd <= suffix {
		return len(newR) - fromEnd, true
	}
	return 0, false
}
