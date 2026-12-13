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

// QuotePresent 判断引用文本当前是否还在正文任意块里。
// 重新钉住必须先过这一关：ResolveCommentAnchor 的文档偏移兜底会在引用被删后
// 仍返回一个位置，直接用它会把失效批注错挂回去。
func QuotePresent(blocks []Block, quote string) bool {
	q := strings.TrimSpace(quote)
	if q == "" {
		return false
	}
	for _, b := range blocks {
		if strings.Contains(b.Text, q) {
			return true
		}
	}
	return false
}

// BlockExists 判断某个块当前是否仍在正文里（未删）。
// 引用文本为空的块级批注重新钉住时用它判定块是否回来了。
func BlockExists(blocks []Block, blockID string) bool {
	if blockID == "" {
		return false
	}
	for _, b := range blocks {
		if b.ID == blockID {
			return true
		}
	}
	return false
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
