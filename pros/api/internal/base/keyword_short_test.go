package base

import "testing"

func TestKeywordTextMatchUsesStrposForShortWords(t *testing.T) {
	expr, arg := keywordTextMatch("甲乙", "%甲乙%")
	if expr == "" || arg != "甲乙" {
		t.Fatalf("短词应走 strpos，expr=%s arg=%s", expr, arg)
	}
	expr, arg = keywordTextMatch("关键词", "%关键词%")
	if arg != "%关键词%" {
		t.Fatalf("三字及以上仍走 ILIKE，arg=%s expr=%s", arg, expr)
	}
}
