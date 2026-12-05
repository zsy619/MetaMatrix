package db

import (
	"context"
	"regexp"
	"time"

	"gorm.io/gorm/logger"
)

// GORM 默认日志器在 Warn 级别下会打印「错误与慢查询」的完整 SQL，参数是内联进去的。
// 分享 token / 公开表单 token / 会话哈希都是按值查出来的：
//
//	SELECT * FROM "kb_shares" WHERE token = '<明文 token>'   ← record not found 就会打出来
//
// 访问日志已经按路径脱敏（middleware.RedactPath），但这条通道会把凭证原样写进日志文件，
// 拿到日志就等于拿到分享链接。这里在日志器外面包一层，只改「写出去的字符串」，不改行为。

// credentialColumn 匹配「按凭证列查值」：列名含 token / secret / hash / password / code，
// 值是 16 位以上的单引号字面量。GORM 会把列名加双引号（"kb_shares"."token"），所以要放行引号与点。
var credentialColumn = regexp.MustCompile(`(?i)((?:[\w."]*(?:token|secret|hash|password|passwd|code))[\w."]*\s*(?:=|like|in)\s*)'([^']{16,})'`)

// longSecretLiteral 兜底：40 位以上、纯十六进制与横线的字面量（分享 token 44 位、会话哈希 64 位）。
// UUID 只有 36 位，不会被这条规则误伤，排查问题时仍能按 ID 对上。
var longSecretLiteral = regexp.MustCompile(`'([0-9a-fA-F-]{40,})'`)

// RedactSQL 把 SQL 里的凭证字面量打码。
func RedactSQL(sql string) string {
	if sql == "" {
		return sql
	}
	out := credentialColumn.ReplaceAllString(sql, `${1}'***'`)
	return longSecretLiteral.ReplaceAllString(out, "'***'")
}

// redactingLogger 包一层 logger.Interface，只在 Trace 里改写 SQL 文本。
type redactingLogger struct {
	inner logger.Interface
}

func (l redactingLogger) LogMode(level logger.LogLevel) logger.Interface {
	return redactingLogger{inner: l.inner.LogMode(level)}
}

func (l redactingLogger) Info(ctx context.Context, msg string, args ...interface{}) {
	l.inner.Info(ctx, msg, args...)
}

func (l redactingLogger) Warn(ctx context.Context, msg string, args ...interface{}) {
	l.inner.Warn(ctx, msg, args...)
}

func (l redactingLogger) Error(ctx context.Context, msg string, args ...interface{}) {
	l.inner.Error(ctx, msg, args...)
}

func (l redactingLogger) Trace(ctx context.Context, begin time.Time, fc func() (string, int64), err error) {
	l.inner.Trace(ctx, begin, func() (string, int64) {
		sql, rows := fc()
		return RedactSQL(sql), rows
	}, err)
}

// NewLogger 返回脱敏后的 GORM 日志器。
func NewLogger(level logger.LogLevel) logger.Interface {
	return redactingLogger{inner: logger.Default.LogMode(level)}
}
