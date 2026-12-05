// Package netguard 提供「只允许访问公网」的 HTTP 客户端与 URL 校验。
//
// 用途：凡是**用户可控 URL** 的抓取（导入 HTML 里的外链图片转存、链接卡片
// 抓 og:image、远程缩略图、Office 转换源）都必须走 SafeHTTPClient，
// 否则攻击者填一个 http://169.254.169.254/latest/meta-data/ 就能读云元数据，
// 或者填 http://127.0.0.1:3000/... 让服务端替它打内网接口。
//
// 当前后端还没有这类抓取点（feishu / ai / s3 的 baseURL 都来自配置），
// 所以这里只提供守卫与测试；清单 #78「导入图片外链转存」落地时必须用它。
package netguard

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var (
	// ErrBlockedScheme 表示协议不在 http / https 之内（file / gopher / ftp 等）。
	ErrBlockedScheme = errors.New("netguard: only http and https are allowed")
	// ErrBlockedHost 表示主机缺失或形态非法。
	ErrBlockedHost = errors.New("netguard: host is missing or invalid")
	// ErrBlockedAddr 表示目标地址落在内网 / 链路本地 / 元数据 / 保留段。
	ErrBlockedAddr = errors.New("netguard: address is in a private or reserved range")
	// ErrNoAddress 表示域名解析不出任何可用地址。
	ErrNoAddress = errors.New("netguard: host resolved to no usable address")
	// ErrTooManyRedirects 表示重定向层数超限。
	ErrTooManyRedirects = errors.New("netguard: too many redirects")
)

const maxRedirects = 5

// blockedNets 是禁止访问的网段。
//
// 除了 RFC1918 私网，还包含：链路本地与云元数据（169.254/16、fd00:ec2::254）、
// CGNAT（100.64/10）、多播与保留段、0.0.0.0 / :: 这类「指向本机」的地址。
var blockedNets = func() []*net.IPNet {
	cidrs := []string{
		"0.0.0.0/8",      // 本网络
		"10.0.0.0/8",     // RFC1918
		"100.64.0.0/10",  // CGNAT
		"127.0.0.0/8",    // 回环
		"169.254.0.0/16", // 链路本地 + 云元数据 169.254.169.254
		"172.16.0.0/12",  // RFC1918
		"192.0.0.0/24",   // IETF 协议保留
		"192.168.0.0/16", // RFC1918
		"198.18.0.0/15",  // 基准测试
		"224.0.0.0/4",    // 多播
		"240.0.0.0/4",    // 保留（含 255.255.255.255）
		"::/128",         // 未指定
		"::1/128",        // 回环
		"fc00::/7",       // 唯一本地
		"fe80::/10",      // 链路本地
		"ff00::/8",       // 多播
		"fd00:ec2::254/128",
	}
	out := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		_, n, err := net.ParseCIDR(c)
		if err != nil {
			panic("netguard: bad cidr " + c)
		}
		out = append(out, n)
	}
	return out
}()

// IsBlockedIP 判断一个地址是否禁止访问。
//
// IPv4-mapped IPv6（::ffff:10.0.0.1）先还原成 IPv4 再判，否则能绕过。
func IsBlockedIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if v4 := ip.To4(); v4 != nil {
		ip = v4
	}
	for _, n := range blockedNets {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

// ValidateURL 校验 URL 形态：协议、主机、以及「主机本身就是 IP 字面量」时的网段。
//
// 域名不在这里拦（此时还没解析），真正的防线在 SafeTransport 的拨号阶段，
// 那里会校验**解析后**的地址，防止 DNS 重绑定。
func ValidateURL(raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrBlockedHost, err)
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https":
	default:
		return nil, fmt.Errorf("%w: %s", ErrBlockedScheme, u.Scheme)
	}
	host := u.Hostname()
	if host == "" {
		return nil, ErrBlockedHost
	}
	if ip := net.ParseIP(host); ip != nil && IsBlockedIP(ip) {
		return nil, fmt.Errorf("%w: %s", ErrBlockedAddr, host)
	}
	return u, nil
}

// SafeTransport 返回一个只在拨号阶段放行公网地址的 Transport。
//
// 关键点：
//   - 自己做解析再逐个拨号，**解析结果与拨号目标一致**，DNS 重绑定（先返回公网
//     IP、再返回 127.0.0.1）骗不过去；
//   - 不读 HTTP_PROXY / HTTPS_PROXY 环境变量，避免代理把请求转发到内网；
//   - TLS 的 SNI 与证书校验仍由 http.Transport 按请求 URL 处理，拨号用 IP 不影响。
func SafeTransport() *http.Transport {
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	return &http.Transport{
		Proxy:                 nil,
		DialContext:           safeDialContext(dialer),
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 20 * time.Second,
	}
}

func safeDialContext(dialer *net.Dialer) func(context.Context, string, string) (net.Conn, error) {
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrBlockedHost, err)
		}
		ips, err := resolve(ctx, host)
		if err != nil {
			return nil, err
		}
		var lastErr error
		for _, ip := range ips {
			if IsBlockedIP(ip) {
				lastErr = fmt.Errorf("%w: %s", ErrBlockedAddr, ip)
				continue
			}
			conn, dialErr := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
			if dialErr == nil {
				return conn, nil
			}
			lastErr = dialErr
		}
		if lastErr == nil {
			return nil, ErrNoAddress
		}
		return nil, lastErr
	}
}

func resolve(ctx context.Context, host string) ([]net.IP, error) {
	if ip := net.ParseIP(host); ip != nil {
		return []net.IP{ip}, nil
	}
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNoAddress, err)
	}
	if len(addrs) == 0 {
		return nil, ErrNoAddress
	}
	ips := make([]net.IP, 0, len(addrs))
	for _, a := range addrs {
		ips = append(ips, a.IP)
	}
	return ips, nil
}

// SafeHTTPClient 返回带超时、且每一跳（含重定向）都过校验的客户端。
func SafeHTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout:   timeout,
		Transport: SafeTransport(),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxRedirects {
				return ErrTooManyRedirects
			}
			_, err := ValidateURL(req.URL.String())
			return err
		},
	}
}
