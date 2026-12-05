package netguard

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// TestIsBlockedIP 覆盖必须拦住的网段：私网、回环、链路本地 / 云元数据、CGNAT、
// IPv4-mapped IPv6（::ffff:10.0.0.1 不还原就能绕过）。
func TestIsBlockedIP(t *testing.T) {
	blocked := []string{
		"127.0.0.1", "127.1.2.3", "10.0.0.1", "172.16.0.1", "172.31.255.255",
		"192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
		"224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1",
		"fd00:ec2::254", "::ffff:10.0.0.1", "::ffff:127.0.0.1",
	}
	for _, raw := range blocked {
		if !IsBlockedIP(net.ParseIP(raw)) {
			t.Fatalf("%s 应被拦", raw)
		}
	}
	allowed := []string{"8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "11.0.0.1", "2606:4700:4700::1111"}
	for _, raw := range allowed {
		if IsBlockedIP(net.ParseIP(raw)) {
			t.Fatalf("%s 不应被拦", raw)
		}
	}
	if !IsBlockedIP(nil) {
		t.Fatal("nil 地址应视为不可用")
	}
}

func TestValidateURL(t *testing.T) {
	bad := []string{
		"file:///etc/passwd",
		"gopher://127.0.0.1:6379/_INFO",
		"ftp://example.com/x",
		"http://127.0.0.1:3000/health",
		"http://169.254.169.254/latest/meta-data/",
		"http://[::1]:80/",
		"http://10.1.2.3/",
		"http:///path-only",
	}
	for _, raw := range bad {
		if _, err := ValidateURL(raw); err == nil {
			t.Fatalf("%s 应被拒", raw)
		}
	}
	if _, err := ValidateURL("file:///etc/passwd"); !errors.Is(err, ErrBlockedScheme) {
		t.Fatalf("协议错误类型不对：%v", err)
	}
	if _, err := ValidateURL("http://169.254.169.254/"); !errors.Is(err, ErrBlockedAddr) {
		t.Fatalf("网段错误类型不对：%v", err)
	}
	for _, raw := range []string{"https://example.com/a.png", "http://8.8.8.8/x"} {
		if _, err := ValidateURL(raw); err != nil {
			t.Fatalf("%s 不应被拒：%v", raw, err)
		}
	}
}

// TestSafeHTTPClientBlocksLoopback 用本地 httptest 服务器验证拨号阶段真的拦住了回环。
func TestSafeHTTPClientBlocksLoopback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("internal secret"))
	}))
	defer srv.Close()

	client := SafeHTTPClient(3 * time.Second)
	resp, err := client.Get(srv.URL)
	if err == nil {
		resp.Body.Close()
		t.Fatal("回环地址必须被拦")
	}
	if !errors.Is(err, ErrBlockedAddr) {
		t.Fatalf("错误类型不对：%v", err)
	}
}

// TestSafeHTTPClientBlocksLocalhostName 域名解析到回环同样要拦（DNS 重绑定防线）。
func TestSafeHTTPClientBlocksLocalhostName(t *testing.T) {
	client := SafeHTTPClient(3 * time.Second)
	if _, err := client.Get("http://localhost:80/"); err == nil {
		t.Fatal("localhost 必须被拦")
	}
}

// TestSafeHTTPClientRedirectGuard 每一跳都要重新校验：跳到内网要拒，跳太多层也要拒。
func TestSafeHTTPClientRedirectGuard(t *testing.T) {
	client := SafeHTTPClient(time.Second)
	internal, err := http.NewRequest(http.MethodGet, "http://169.254.169.254/latest/meta-data/", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := client.CheckRedirect(internal, nil); !errors.Is(err, ErrBlockedAddr) {
		t.Fatalf("重定向到元数据地址应被拒：%v", err)
	}
	public, _ := http.NewRequest(http.MethodGet, "https://example.com/a.png", nil)
	if err := client.CheckRedirect(public, nil); err != nil {
		t.Fatalf("重定向到公网应放行：%v", err)
	}
	via := make([]*http.Request, maxRedirects)
	if err := client.CheckRedirect(public, via); !errors.Is(err, ErrTooManyRedirects) {
		t.Fatalf("超过重定向上限应被拒：%v", err)
	}
}

// TestSafeTransportIgnoresProxyEnv 代理环境变量会把请求转发到内网，必须忽略。
func TestSafeTransportIgnoresProxyEnv(t *testing.T) {
	t.Setenv("HTTP_PROXY", "http://127.0.0.1:7897")
	t.Setenv("HTTPS_PROXY", "http://127.0.0.1:7897")
	if SafeTransport().Proxy != nil {
		t.Fatal("SafeTransport 不应使用环境变量代理")
	}
}
