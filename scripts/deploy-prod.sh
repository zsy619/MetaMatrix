#!/usr/bin/env bash
# 元矩阵 MetaMatrix — 生产环境一键部署
#
# 用法（仓库根目录执行）：
#   bash scripts/deploy-prod.sh              # 构建 + 部署
#   bash scripts/deploy-prod.sh --skip-build # 用已有 output/ 产物部署
#   bash scripts/deploy-prod.sh --rollback   # 回滚到服务器上最近一次备份（前端目录 + 后端二进制）
#
# 流程：
#   1) 预检：SSH 可达、origin/main 已同步、本地产物存在
#   2) 构建：scripts/build-release.sh（前端 dist + 后端跨平台二进制）
#   3) 前端：rsync 到 web.new/，再原子换目录（旧目录留时间戳备份）
#   4) 后端：scp 新二进制，备份旧的，再 ./api.sh restart
#   5) 验证：在**服务器内**用 --resolve 直连 Caddy，检查站点 /api/health 与首页 bundle
#
# 域名约定（2026-12-06 起）：Web 与 API 同域
#   站点（Web + /api 反代）：https://metamatrix.api.yy24365.online
#   域名口径：只用 yy24365.online，.com 已下线（不再维护证书与站点块）。
#   前端产物以 VITE_API_BASE=/api 构建，因此 API 的实际基址是 <站点>/api
#   旧域名保留为兼容别名，可用 DEPLOY_SITE_HOSTS 覆盖：
#     DEPLOY_SITE_HOSTS="metamatrix.api.yy24365.online metamatrix.yy24365.online"
#
# 为什么验证放在服务器内：
#   公网 443 曾被云侧入方向规则阻断（TCP 可连、TLS 握手读 0 字节），
#   本机 curl 会误报「部署失败」，而服务器内 --resolve 127.0.0.1 的结果才是真实服务状态。
#   域名尚未解析 / 没有证书时，脚本会给出警告但不会把已完成的替换判成失败。
#
# 服务器约定：/home/metamatrix/web（Caddy 静态托管）、/home/metamatrix/api（含 api.sh）
# 不触碰服务器上的数据库与数据文件；失败时脚本直接退出，不做半成品替换。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/output"
HOST="${DEPLOY_HOST:-root@101.132.237.173}"
# 站点域名列表：第一个是主域，其余是兼容别名。至少要有一个域名通过校验。
SITE_HOSTS="${DEPLOY_SITE_HOSTS:-metamatrix.api.yy24365.online metamatrix.yy24365.online}"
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
exec nc -x "$MM_SSH_PROXY" -X connect "$@"
PROXY_EOF
  chmod +x "$NC_WRAPPER"
  export MM_SSH_PROXY="${DEPLOY_SSH_PROXY}"
  # rsync 的 -e 传字符串，ProxyCommand 里的空格会被拆散，包一层单 wrapper（直接 exec ssh + 内联 ProxyCommand）。
  # 曾试过「ssh → ssh wrapper → nc wrapper」双层包装，实测会被代理提前断连（Connection closed），单层稳定。
  RSYNC_SSH_WRAPPER="$(mktemp -t mm-rsyncssh.XXXXXX)"
  cat > "$RSYNC_SSH_WRAPPER" <<'RSYNC_EOF'
#!/bin/bash
exec ssh -o "ProxyCommand=nc -x $MM_SSH_PROXY -X connect %h %p" -o BatchMode=yes "$@"
RSYNC_EOF
  chmod +x "$RSYNC_SSH_WRAPPER"
  trap 'rm -f "$NC_WRAPPER" "$RSYNC_SSH_WRAPPER"' EXIT
  SSH_OPTS+=(-o "ProxyCommand=${NC_WRAPPER} %h %p")
  RSYNC_SSH="$RSYNC_SSH_WRAPPER"
else
  RSYNC_SSH="ssh"
fi
REMOTE_ROOT="${DEPLOY_REMOTE_ROOT:-/home/metamatrix}"
WEB_DIR="$REMOTE_ROOT/web"
API_DIR="$REMOTE_ROOT/api"
SKIP_BUILD=0
ROLLBACK=0

for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    --rollback) ROLLBACK=1 ;;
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

# ---------- 1.5) 回滚 ----------
# 回滚只动服务器上的备份：前端目录整目录换回，后端二进制换回并重启。
# 回滚前的当前版本也留一份 .failed.<时间戳>，可以在确认无误后再切回来。
if [ "$ROLLBACK" -eq 1 ]; then
  log "回滚：取服务器上最近一次备份（前端目录 + 后端二进制）…"
  ROLLBACK_SCRIPT="$(mktemp -t mm-rollback.XXXXXX)"
  cat > "$ROLLBACK_SCRIPT" <<ROLLBACK_EOF
set -euo pipefail
WEB_DIR="${WEB_DIR}"
API_DIR="${API_DIR}"
STAMP="\$(date +%Y%m%d-%H%M%S)"
WEB_BAK="\$(ls -dt "\${WEB_DIR}".bak.* 2>/dev/null | head -1 || true)"
if [ -z "\${WEB_BAK}" ]; then
  echo "没有可回滚的前端备份（\${WEB_DIR}.bak.*）" >&2
  exit 1
fi
echo "前端备份：\${WEB_BAK}"
if [ -d "\${WEB_DIR}" ]; then
  mv "\${WEB_DIR}" "\${WEB_DIR}.failed.\${STAMP}"
fi
mv "\${WEB_BAK}" "\${WEB_DIR}"
if [ -d "\${API_DIR}" ]; then
  cd "\${API_DIR}"
  API_BAK="\$(ls -t linux-amd64/metamatrix-api.bak.* 2>/dev/null | head -1 || true)"
  if [ -n "\${API_BAK}" ]; then
    echo "后端备份：\${API_BAK}"
    cp linux-amd64/metamatrix-api "linux-amd64/metamatrix-api.failed.\${STAMP}"
    mv "\${API_BAK}" linux-amd64/metamatrix-api
    chmod +x linux-amd64/metamatrix-api
    ./api.sh restart
  else
    echo "没有可回滚的后端二进制备份，只回滚前端" >&2
  fi
else
  echo "后端目录不存在，跳过二进制回滚：\${API_DIR}" >&2
fi
echo "ROLLBACK_STAMP=\${STAMP}"
ROLLBACK_EOF
  ROLLBACK_OUT="$(ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" 'bash -s' < "$ROLLBACK_SCRIPT")" \
    || die "回滚失败（详见上方输出）"
  rm -f "$ROLLBACK_SCRIPT"
  printf '%s\n' "$ROLLBACK_OUT" | sed 's/^/[rollback] /'
  sleep 3
  ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" 'curl -fsS -o /dev/null http://127.0.0.1:3000/health' \
    || die "回滚后后端 /health 未返回 200（看 /home/metamatrix/api/logs/api.log）"
  log "后端 /health 200"
  for site in $SITE_HOSTS; do
    api_code="$(ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" \
      "curl -s -o /dev/null -w '%{http_code}' -m 8 --resolve '${site}:443:127.0.0.1' 'https://${site}/api/health'" 2>/dev/null || echo 000)"
    bundle="$(ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" \
      "curl -s -m 8 --resolve '${site}:443:127.0.0.1' 'https://${site}/' | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1" 2>/dev/null || true)"
    log "· ${site}：/api/health=${api_code} bundle='${bundle}'"
  done
  log "回滚完成（当前版本已另存为 *.failed.*）"
  exit 0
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

# ---------- 3b) 可选：同步 AI 模型配置到生产环境 ----------
# AI 能力（AI 构建模式规划等）在未配置 AI_* 时会退化为本地模板，功能可用但不是真模型。
# 想让线上走真模型：在本机导出 AI_BASE_URL / AI_API_KEY / AI_MODEL 后再部署，
# 脚本会把它们写进服务器 .env（只覆盖这三个键，不碰其它配置），并随重启生效。
if [ -n "${DEPLOY_SYNC_AI:-}" ]; then
  if [ -z "${AI_BASE_URL:-}" ] || [ -z "${AI_API_KEY:-}" ] || [ -z "${AI_MODEL:-}" ]; then
    die "DEPLOY_SYNC_AI=1 需要同时提供 AI_BASE_URL / AI_API_KEY / AI_MODEL"
  fi
  log "同步 AI 模型配置到服务器 .env（AI_BASE_URL / AI_API_KEY / AI_MODEL）"
  ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" "cd '${API_DIR}' \
    && cp .env '.env.bak.${STAMP}' \
    && sed -i '/^AI_BASE_URL=/d;/^AI_API_KEY=/d;/^AI_MODEL=/d;/^AI_EMBEDDING_MODEL=/d' .env \
    && printf 'AI_BASE_URL=%s\nAI_API_KEY=%s\nAI_MODEL=%s\n' '$AI_BASE_URL' '$AI_API_KEY' '$AI_MODEL' >> .env \
    && ./api.sh restart"
else
  log "未设置 DEPLOY_SYNC_AI=1，跳过 AI 配置同步（线上将使用本地降级规划）"
fi

# ---------- 4) 验证 ----------
sleep 3
log "验证生产服务（在服务器内直连 Caddy）…"
# 后端进程本身必须活着：这一条与域名、证书无关，失败就是真失败。
ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" 'curl -fsS -o /dev/null http://127.0.0.1:3000/health' \
  || die "后端 /health 未返回 200（服务未起来，请看 /home/metamatrix/api/logs/api.log）"
log "后端 /health 200"

# 逐个域名校验：/api/health（反代必须剥掉 /api 前缀）+ 首页 bundle。
# 域名没解析或没证书时 curl 会失败，这里只警告——替换已经完成，不能因为域名问题判部署失败。
OK_HOSTS=0
for site in $SITE_HOSTS; do
  # 状态码不够：SPA 回退也会给 200（返回 index.html），
  # 必须连 Content-Type 一起看，/api/health 必须是 JSON 才算反代生效。
  api_meta="$(ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" \
    "curl -s -o /dev/null -w '%{http_code} %{content_type}' -m 8 --resolve '${site}:443:127.0.0.1' 'https://${site}/api/health'" 2>/dev/null || echo "000 text/html")"
  api_code="${api_meta%% *}"
  api_type="${api_meta#* }"
  bundle="$(ssh ${SSH_OPTS[@]+"${SSH_OPTS[@]}"} "${HOST}" \
    "curl -s -m 8 --resolve '${site}:443:127.0.0.1' 'https://${site}/' | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1" 2>/dev/null || true)"
  if [ "$api_code" = "200" ] && [ -n "$bundle" ] && [[ "$api_type" == *"json"* ]]; then
    OK_HOSTS=$((OK_HOSTS + 1))
    if [ -f "$OUT/web/assets/$(basename "$bundle")" ]; then
      log "✔ ${site}：/api/health 200 (JSON)，bundle ${bundle}（与本地产物一致）"
    else
      log "✔ ${site}：/api/health 200 (JSON)，bundle ${bundle}（与本地产物不一致，检查 Caddy 缓存/目录）"
    fi
  else
    log "⚠ ${site}：/api/health=${api_code} type='${api_type}' bundle='${bundle}'"
    log "    （域名未解析 / 无证书 / Caddy 未配置该站点 / 该站点缺 handle_path /api/* 反代，API 被 SPA 回退成 HTML）"
  fi
done

if [ "$OK_HOSTS" -eq 0 ]; then
  log "警告：没有任何站点域名通过校验。产物与后端均已更新，但对外访问可能仍不可用。"
  log "  排查：1) 域名 A 记录是否指向本服务器；2) Caddy 是否已为该域名签出证书；"
  log "        3) Caddyfile 是否包含 handle_path /api/* { reverse_proxy 127.0.0.1:3000 }"
  log "        4) 直接修复：在服务器执行 bash scripts/ensure-metamatrix-caddy.sh（幂等：校验 + 重启 + 验证）"
else
  log "通过校验的站点域名：${OK_HOSTS} 个"
fi
log "部署完成（备份时间戳 ${STAMP}）"
