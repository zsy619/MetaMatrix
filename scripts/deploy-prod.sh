#!/usr/bin/env bash
# 元矩阵 MetaMatrix — 生产环境一键部署
#
# 用法（仓库根目录执行）：
#   bash scripts/deploy-prod.sh              # 构建 + 部署
#   bash scripts/deploy-prod.sh --skip-build # 用已有 output/ 产物部署
#
# 流程：
#   1) 预检：SSH 可达、origin/main 已同步、本地产物存在
#   2) 构建：scripts/build-release.sh（前端 dist + 后端跨平台二进制）
#   3) 前端：rsync 到 web.new/，再原子换目录（旧目录留时间戳备份）
#   4) 后端：scp 新二进制，备份旧的，再 ./api.sh restart
#   5) 验证：/health 200、首页引用的 bundle 已更新
#
# 服务器约定：/home/metamatrix/web（Caddy 静态托管）、/home/metamatrix/api（含 api.sh）
# 不触碰服务器上的数据库与数据文件；失败时脚本直接退出，不做半成品替换。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/output"
HOST="${DEPLOY_HOST:-root@101.132.237.173}"
# DEPLOY_SSH_OPTS 允许额外传 ssh 选项，例如走本地代理：
#   DEPLOY_SSH_OPTS="-o ProxyCommand=nc -x 127.0.0.1:7897 -X connect %h %p"
# 用数组承接，避免含空格的选项被拆散。
# SSH_OPTS 是数组：整串赋值，保留 ProxyCommand 里的空格。
# 用法：DEPLOY_SSH_OPTS="-o 'ProxyCommand=nc -x 127.0.0.1:7897 -X connect %h %p'"
SSH_OPTS=()
if [ -n "${DEPLOY_SSH_OPTS:-}" ]; then
  eval "SSH_OPTS=(${DEPLOY_SSH_OPTS})"
fi
# DEPLOY_SSH_PROXY 走本地 HTTP 代理连服务器（直连被机房封禁时用）：
#   DEPLOY_SSH_PROXY=127.0.0.1:7897
if [ -n "${DEPLOY_SSH_PROXY:-}" ]; then
  # 走包装脚本：ProxyCommand 里的空格会在 rsync -e 时被拆散。
  NC_WRAPPER="$(mktemp -t mm-ncproxy.XXXXXX)"
  cat > "$NC_WRAPPER" <<'PROXY_EOF'
#!/bin/bash
exec nc -x "$MM_SSH_PROXY" -X 5 "$@"
PROXY_EOF
  chmod +x "$NC_WRAPPER"
  export MM_SSH_PROXY="${DEPLOY_SSH_PROXY}"
  # 再包一层 ssh：rsync -e 传字符串，空格会被拆散。
  SSH_WRAPPER="$(mktemp -t mm-sshwrap.XXXXXX)"
  cat > "$SSH_WRAPPER" <<'SSH_EOF'
#!/bin/bash
exec ssh -o "ProxyCommand=${MM_NC_WRAPPER} %h %p" "$@"
SSH_EOF
  chmod +x "$SSH_WRAPPER"
  export MM_NC_WRAPPER="$NC_WRAPPER"
  trap 'rm -f "$NC_WRAPPER" "$SSH_WRAPPER"' EXIT
  SSH_OPTS+=(-o "ProxyCommand=${NC_WRAPPER} %h %p")
  RSYNC_SSH="ssh ${SSH_WRAPPER}"
else
  RSYNC_SSH="ssh"
fi
REMOTE_ROOT="${DEPLOY_REMOTE_ROOT:-/home/metamatrix}"
WEB_DIR="$REMOTE_ROOT/web"
API_DIR="$REMOTE_ROOT/api"
SKIP_BUILD=0

for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    *) printf '未知参数：%s\n' "$arg" >&2; exit 2 ;;
  esac
done

log() { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[deploy] 错误：%s\033[0m\n' "$*" >&2; exit 1; }

# ---------- 1) 预检 ----------
log "预检 SSH：${HOST}"
if ! ssh -o BatchMode=yes -o ConnectTimeout=10 ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" 'echo ssh-ok' >/dev/null 2>&1; then
  die "SSH 不可达（${HOST}）。请先在服务器侧放行 22 端口 / 解封本机出口 IP，再重跑本脚本。"
fi

if [ "$SKIP_BUILD" -eq 0 ]; then
  log "同步最新代码…"
  git -C "$ROOT" fetch --quiet origin
  git -C "$ROOT" merge --ff-only origin/main >/dev/null || die "本地 main 与 origin/main 不一致，请先处理本地改动"
  log "构建发布产物…"
  bash "$ROOT/scripts/build-release.sh" >/dev/null || die "构建失败"
fi

[ -f "$OUT/web/index.html" ] || die "缺少前端产物：$OUT/web/index.html"
[ -f "$OUT/api/linux-amd64/metamatrix-api" ] || die "缺少后端产物：$OUT/api/linux-amd64/metamatrix-api"

STAMP="$(date +%Y%m%d-%H%M%S)"

# ---------- 2) 前端：整目录原子替换 ----------
log "上传前端到 ${WEB_DIR}.new …"
ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" "rm -rf '${WEB_DIR}.new' && mkdir -p '${WEB_DIR}.new'"
rsync -az --delete -e "$RSYNC_SSH" "$OUT/web/" "${HOST}:${WEB_DIR}.new/"
log "原子切换前端目录（旧目录备份为 web.bak.${STAMP}）"
ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" "if [ -d '${WEB_DIR}' ]; then mv '${WEB_DIR}' '${WEB_DIR}.bak.${STAMP}'; fi && mv '${WEB_DIR}.new' '${WEB_DIR}'"

# ---------- 3) 后端：备份 + 替换 + 重启 ----------
log "上传后端二进制…"
scp ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "$OUT/api/linux-amd64/metamatrix-api" "${HOST}:${API_DIR}/linux-amd64/metamatrix-api.new"
log "替换并重启后端（备份 metamatrix-api.bak.${STAMP}）"
ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" "cd '${API_DIR}' && cp linux-amd64/metamatrix-api linux-amd64/metamatrix-api.bak.${STAMP} \
  && mv linux-amd64/metamatrix-api.new linux-amd64/metamatrix-api \
  && chmod +x linux-amd64/metamatrix-api \
  && ./api.sh restart"

# ---------- 4) 验证 ----------
sleep 3
log "验证生产接口…"
curl -fsS https://metamatrix.api.yy24365.com/health || die "生产 /health 未返回 200"
# 站点域的 /api 必须反代到后端（去掉 /api 前缀），否则前端同源请求会拿到 SPA 的 index.html。
if curl -fsS -o /dev/null "https://metamatrix.yy24365.com/api/health"; then
  log "站点域 /api 反代正常"
else
  log "警告：站点域 /api 反代异常，请检查 Caddyfile 是否包含 handle /api/* { uri strip_prefix /api }"
fi
log "验证生产首页…"
BUNDLE="$(curl -fsS https://metamatrix.yy24365.com/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)"
[ -n "${BUNDLE}" ] || die "首页未取到 bundle 文件名"
if [ -f "$OUT/web/assets/$(basename "${BUNDLE}")" ]; then
  log "生产 bundle：${BUNDLE}（与本地产物一致）"
else
  log "生产 bundle：${BUNDLE}（与本地产物不一致，请检查 Caddy 缓存/目录）"
fi
log "部署完成（备份时间戳 ${STAMP}）"
