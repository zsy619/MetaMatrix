#!/usr/bin/env bash
# 元矩阵生产站点：Caddy 同域配置保证脚本（幂等）
#
# 背景：
# - 生产 Caddy 配置在服务器 /home/cms/cmd/caddy/Caddyfile（`admin off`，改完需重启 Caddy）；
# - 前端产物以 VITE_API_BASE=/api 构建，因此四个站点都必须「静态前端 + /api/* 剥前缀反代后端」，
#   否则 /api/* 会被 SPA 回退成 index.html（前端拿到 HTML 当 JSON，登录验证码等接口直接报「服务端异常」）；
# - 后端路由本身不带 /api 前缀（例：GET /auth/captcha）。
#
# 用法（服务器上执行）：
#   bash ensure-metamatrix-caddy.sh            # 检查 + 修复 + validate + 重启 + 验证
#   bash ensure-metamatrix-caddy.sh --check    # 只检查，不改
#
# 退出码：0 = 四个站点均已同域且 /api 返回 JSON；非 0 = 仍有问题（详见输出）。

set -euo pipefail

CADDY_DIR="${CADDY_DIR:-/home/cms/cmd/caddy}"
CADDYFILE="$CADDY_DIR/Caddyfile"
CADDY_BIN="$CADDY_DIR/caddy"
HOSTS=(
  metamatrix.api.yy24365.online
  metamatrix.yy24365.online
  metamatrix.api.yy24365.com
  metamatrix.yy24365.com
)

check_only=0
if [ "${1:-}" = "--check" ]; then
  check_only=1
fi

if [ ! -f "$CADDYFILE" ]; then
  echo "找不到 $CADDYFILE" >&2
  exit 1
fi

python3 - "$CADDYFILE" "$check_only" <<'PY'
import re
import sys

path, check_only = sys.argv[1], sys.argv[2] == "1"
hosts = [
    "metamatrix.api.yy24365.online",
    "metamatrix.yy24365.online",
    "metamatrix.api.yy24365.com",
    "metamatrix.yy24365.com",
]

source = open(path, encoding="utf-8").read()


# 注意：服务器是 Python 3.6，不能用 re.Pattern 之类的 3.7+ 注解。
def block_pattern(host):
    return re.compile(
        r"(?m)^https://" + re.escape(host) + r"[ \t]*\n?[ \t]*\{\n(.*?)\n\}\n",
        re.S,
    )


def unified_block(host):
    return (
        f"https://{host} {{\n"
        "\troot * /home/metamatrix/web\n"
        "\tencode zstd gzip\n"
        "\n"
        "\t# 同域：/api 前缀剥掉后转给后端（后端路由不带 /api 前缀）\n"
        "\thandle_path /api/* {\n"
        "\t\treverse_proxy http://[::1]:3000\n"
        "\t}\n"
        "\n"
        "\thandle {\n"
        "\t\ttry_files {path} /index.html\n"
        "\t\tfile_server\n"
        "\t}\n"
        "}\n"
    )


changed = []
for host in hosts:
    match = block_pattern(host).search(source)
    if not match:
        print(f"[skip] 未在 Caddyfile 里找到站点块：{host}")
        continue
    body = match.group(1)
    if "handle_path /api/*" in body and "file_server" in body:
        print(f"[ok]   {host} 已是同域配置")
        continue
    if check_only:
        print(f"[need] {host} 缺少 /api 反代或静态托管，需要修复")
        continue
    source = source[: match.start()] + unified_block(host) + source[match.end() :]
    changed.append(host)

if check_only:
    sys.exit(0 if not changed else 1)

if changed:
    open(path, "w", encoding="utf-8").write(source)
    print("[write] 已重写站点块：" + ", ".join(changed))
else:
    print("[write] 无需改动")
PY

if [ "$check_only" = "1" ]; then
  exit 0
fi

echo "[validate] caddy validate …"
(cd "$CADDY_DIR" && ./caddy validate --config Caddyfile) || {
  echo "Caddyfile 校验失败，未重启 Caddy；请用备份恢复" >&2
  exit 1
}

echo "[restart] 重启 Caddy …"
pkill -x caddy 2>/dev/null || true
sleep 2
# setsid 让 Caddy 脱离当前脚本的进程组，否则脚本会一直等它退出。
cd "$CADDY_DIR"
setsid ./caddy run </dev/null >>/home/cms/logs/caddy.log 2>&1 &
sleep 5
cd - >/dev/null

echo "[verify] 服务器内直连验证（/api/health 必须返回 JSON，不能是 SPA 回退的 HTML）…"
failed=0
for host in "${HOSTS[@]}"; do
  web_code=$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' --resolve "$host:443:127.0.0.1" "https://$host/")
  api_meta=$(curl -s --max-time 15 -o /tmp/.mm_api_probe -w '%{http_code} %{content_type}' --resolve "$host:443:127.0.0.1" "https://$host/api/health")
  api_code=${api_meta%% *}
  api_type=${api_meta#* }
  if [ "$web_code" = "200" ] && [ "$api_code" = "200" ] && [[ "$api_type" == *"json"* ]]; then
    echo "  ✔ $host web=$web_code api=$api_code ($api_type)"
  else
    echo "  ✘ $host web=$web_code api=$api_code ($api_type)"
    failed=1
  fi
done

if [ "$failed" = "0" ]; then
  echo "[done] 四个站点均为「Web + API 同域」"
else
  echo "[fail] 仍有站点未同域，请检查上面的输出" >&2
fi
exit "$failed"
