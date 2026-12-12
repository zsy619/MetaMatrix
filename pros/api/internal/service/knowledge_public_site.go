package service

import (
	"fmt"
	"net"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

var publicSiteSlugRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$`)

// NormalizePublicSiteSlug 短链：小写字母数字与连字符，2–64。
func NormalizePublicSiteSlug(raw string) (string, error) {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return "", nil
	}
	if utf8.RuneCountInString(s) < 2 || utf8.RuneCountInString(s) > 64 {
		return "", fmt.Errorf("%w: 站点短链长度需 2–64", ErrValidation)
	}
	if !publicSiteSlugRe.MatchString(s) {
		return "", fmt.Errorf("%w: 站点短链仅允许小写字母、数字与连字符", ErrValidation)
	}
	return s, nil
}

// NormalizePublicDomain 仅主机名，去协议与路径。
func NormalizePublicDomain(raw string) (string, error) {
	s := strings.TrimSpace(strings.ToLower(raw))
	if s == "" {
		return "", nil
	}
	if strings.Contains(s, "://") {
		u, err := url.Parse(s)
		if err != nil || u.Host == "" {
			return "", fmt.Errorf("%w: 自定义域名无效", ErrValidation)
		}
		s = u.Host
	}
	if i := strings.IndexByte(s, '/'); i >= 0 {
		s = s[:i]
	}
	// 去掉端口
	if host, _, err := net.SplitHostPort(s); err == nil {
		s = host
	}
	s = strings.TrimSuffix(s, ".")
	if s == "" || strings.ContainsAny(s, " /\\") || len(s) > 253 {
		return "", fmt.Errorf("%w: 自定义域名无效", ErrValidation)
	}
	if net.ParseIP(s) != nil {
		return "", fmt.Errorf("%w: 自定义域名不能是 IP", ErrValidation)
	}
	return s, nil
}

func (s *KnowledgeService) assertPublicSiteSlugFree(slug string, exceptID uuid.UUID) error {
	if slug == "" {
		return nil
	}
	var n int64
	q := s.db.Model(&model.KnowledgeSpace{}).Where("public_site_slug = ?", slug)
	if exceptID != uuid.Nil {
		q = q.Where("id <> ?", exceptID)
	}
	if err := q.Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		return fmt.Errorf("%w: 站点短链已被占用", ErrValidation)
	}
	return nil
}

func (s *KnowledgeService) assertPublicDomainFree(domain string, exceptID uuid.UUID) error {
	if domain == "" {
		return nil
	}
	var n int64
	q := s.db.Model(&model.KnowledgeSpace{}).Where("public_domain = ?", domain)
	if exceptID != uuid.Nil {
		q = q.Where("id <> ?", exceptID)
	}
	if err := q.Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		return fmt.Errorf("%w: 自定义域名已被占用", ErrValidation)
	}
	return nil
}

// PublicSpaceBySlug 按对外短链取公开空间快照。
func (s *KnowledgeService) PublicSpaceBySlug(slug string) (*model.KnowledgeSpace, []model.KnowledgeNode, error) {
	slug, err := NormalizePublicSiteSlug(slug)
	if err != nil || slug == "" {
		return nil, nil, ErrNodeNotFound
	}
	var sp model.KnowledgeSpace
	if err := s.db.Where("public_site_slug = ?", slug).First(&sp).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, nil, ErrNodeNotFound
		}
		return nil, nil, err
	}
	return s.PublicSpaceSnapshot(sp.ID)
}

// PublicSpaceByHost 按自定义域名主机名取公开空间快照。
func (s *KnowledgeService) PublicSpaceByHost(host string) (*model.KnowledgeSpace, []model.KnowledgeNode, error) {
	host, err := NormalizePublicDomain(host)
	if err != nil || host == "" {
		return nil, nil, ErrNodeNotFound
	}
	var sp model.KnowledgeSpace
	if err := s.db.Where("public_domain = ?", host).First(&sp).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, nil, ErrNodeNotFound
		}
		return nil, nil, err
	}
	return s.PublicSpaceSnapshot(sp.ID)
}
