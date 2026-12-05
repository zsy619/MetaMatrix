package content

import (
	"strings"
	"testing"
)

// TestCanonicalHashBytesPreservesBigIntegers 大整数不能被压成 float64。
//
// 哈希一旦塌陷，两个不同的内容会得到同一个哈希，
// 服务端就会把真实修改判定成「没变」而丢弃。
func TestCanonicalHashBytesPreservesBigIntegers(t *testing.T) {
	a := CanonicalHashBytes([]byte(`{"n":9007199254740993}`))
	b := CanonicalHashBytes([]byte(`{"n":9007199254740992}`))
	if string(a) == string(b) {
		t.Fatalf("大整数被折叠成同一个规范形：%s", a)
	}
	if !strings.Contains(string(a), "9007199254740993") {
		t.Fatalf("规范形丢失了数字字面量：%s", a)
	}
}

// TestCanonicalHashBytesIgnoresKeyOrderAndWhitespace 只差 key 顺序与空白时必须一致。
func TestCanonicalHashBytesIgnoresKeyOrderAndWhitespace(t *testing.T) {
	a := CanonicalHashBytes([]byte(`{"b":2,"a":1}`))
	b := CanonicalHashBytes([]byte("{\n  \"a\": 1,\n  \"b\": 2\n}"))
	if string(a) != string(b) {
		t.Fatalf("key 顺序或空白不同却得到不同规范形：%s vs %s", a, b)
	}
}

// TestCanonicalHashBytesKeepsInvalidInput 原样返回无法解析的输入。
func TestCanonicalHashBytesKeepsInvalidInput(t *testing.T) {
	raw := []byte(`{"broken":`)
	if got := CanonicalHashBytes(raw); string(got) != string(raw) {
		t.Fatalf("非法输入应原样返回，得到 %s", got)
	}
	// 多个 JSON 值也不是单个文档，同样原样返回。
	multi := []byte(`{"a":1}{"b":2}`)
	if got := CanonicalHashBytes(multi); string(got) != string(multi) {
		t.Fatalf("多文档输入应原样返回，得到 %s", got)
	}
}

// TestJSONPatchRFC6902DetectsBigIntegerChange 大整数变化必须出现在 diff 里。
func TestJSONPatchRFC6902DetectsBigIntegerChange(t *testing.T) {
	patch, err := JSONPatchRFC6902(
		[]byte(`{"n":9007199254740993}`),
		[]byte(`{"n":9007199254740992}`),
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(patch) == 0 {
		t.Fatal("大整数只差一位，diff 里却没有任何操作")
	}
}
