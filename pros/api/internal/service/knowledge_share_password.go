package service

import (
	"errors"
	"strings"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 分享口令的轮换。
//
// 之前口令只能在创建时给一次：口令只存摘要，创建后不可再查看，
// 一旦怀疑外泄就只能「撤销 + 重建」，而重建会换掉 token，
// 已经发出去的链接全部作废。这里补上原地改口令：
// token 不变、旧口令立刻失效、分享的其余策略（有效期 / 白名单 / 导出）不动。

// UpdateSharePassword 修改分享的访问口令；空口令表示清除口令。
//
// 约束：
//   - 只有创建者能改（非创建者一律按「不存在」处理，不泄露分享是否存在）；
//   - 已撤销的分享是终态，不允许再改口令；
//   - 长度沿用创建时的 6~64 位，避免「改口令」成为绕过下限的后门。
func (s *KnowledgeService) UpdateSharePassword(ownerID, shareID uuid.UUID, password string) (*model.KnowledgeShare, error) {
	var share model.KnowledgeShare
	if err := s.db.Where("id = ? AND created_by = ?", shareID, ownerID).First(&share).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}
	if share.RevokedAt != nil {
		return nil, ErrDocumentNotFound
	}
	// 不 trim：口令里的空格是口令的一部分，摘要必须与访客实际输入的一致。
	if password != "" {
		n := utf8.RuneCountInString(password)
		if n < minSharePasswordRunes || n > maxSharePasswordRunes {
			return nil, ErrValidation
		}
	}
	hash := ""
	if password != "" {
		hash = SharePasswordDigest(password)
	}
	if err := s.db.Model(&model.KnowledgeShare{}).Where("id = ?", share.ID).
		Updates(map[string]any{"password_hash": hash}).Error; err != nil {
		return nil, err
	}
	share.PasswordHash = hash
	share.HasPassword = hash != ""
	// 口令变更是安全事件，必须留痕；token 只记脱敏前缀。
	// 事件表 project_id 非空，不属于任何项目的分享写不进去，这里失败不阻断主流程。
	eventType := "share.password.set"
	if hash == "" {
		eventType = "share.password.cleared"
	}
	if projectID := s.shareEventProjectID(&share); projectID != uuid.Nil {
		_ = s.AppendEvent(s.db, projectID, eventType, share.NodeID, share.DocumentID, ownerID, maskShareToken(share.Token))
	}
	return &share, nil
}

// SharePasswordStrength 评估口令强度，返回 0~3（很弱 / 弱 / 中 / 强）。
//
// 纯提示用：后端只卡长度下限，真正的防线是按 IP 限流 + 口令摘要。
// 规则刻意简单，避免把「看起来复杂」误当成「真的难猜」。
func SharePasswordStrength(password string) int {
	password = strings.TrimSpace(password)
	if password == "" {
		return 0
	}
	score := 0
	runes := utf8.RuneCountInString(password)
	if runes >= 10 {
		score++
	}
	if runes >= 14 {
		score++
	}
	var hasLower, hasUpper, hasDigit, hasOther bool
	for _, r := range password {
		switch {
		case r >= 'a' && r <= 'z':
			hasLower = true
		case r >= 'A' && r <= 'Z':
			hasUpper = true
		case r >= '0' && r <= '9':
			hasDigit = true
		default:
			hasOther = true
		}
	}
	kinds := 0
	for _, has := range []bool{hasLower, hasUpper, hasDigit, hasOther} {
		if has {
			kinds++
		}
	}
	if kinds >= 2 {
		score++
	}
	if kinds >= 3 {
		score++
	}
	if score > 3 {
		score = 3
	}
	return score
}
