#!/usr/bin/env bash
# ============================================================
# 元矩阵 — 迁移演练一键脚本
#
# 作用：把 internal/db 里的 ensure*Schema 补丁在影子库上跑一遍
#       「旧结构 → 存量数据 → 升级 → 校验 → 回滚 → 回滚校验」。
#
# 两段：
#   1) SQLite 影子库（默认，必跑）：临时目录里的影子文件，跑完即删。
#   2) Postgres 影子库（可选）：本地/容器里有 Postgres 时，建一个一次性演练库
#      （库名含 drill，跑完即删）；找不到就明确打印 SKIP，不算失败。
#
# 用法：
#   bash scripts/migrate-drill.test.sh
#   bash scripts/migrate-drill.test.sh --skip-postgres
#
# 退出码：0 全部通过（Postgres 变体 SKIP 也算通过）；1 有演练失败。
# ============================================================
set -euo pipefail

API_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

info() { printf '\033[36m[INFO]\033[0m %s\n' "$*"; }
ok()   { printf '\033[32m[ OK ]\033[0m %s\n' "$*"; }
skip() { printf '\033[33m[SKIP]\033[0m %s\n' "$*"; }
die()  { printf '\033[31m[FAIL]\033[0m %s\n' "$*" >&2; exit 1; }

SKIP_POSTGRES=0
for arg in "$@"; do
  case "$arg" in
    --skip-postgres) SKIP_POSTGRES=1 ;;
    *) die "未知参数：$arg" ;;
  esac
done

# ---------- 第一段：SQLite 影子库 ----------
info "第 1 段 · SQLite 影子库演练"
cd "$API_DIR"
go run ./scripts/migrate-drill
ok "SQLite 影子库演练通过"

# ---------- 第二段：Postgres 影子库 ----------
if [ "$SKIP_POSTGRES" = "1" ]; then
  skip "第 2 段 · Postgres 影子库演练（--skip-postgres）"
  exit 0
fi

info "第 2 段 · Postgres 影子库演练"

PG_USER="${DRILL_PG_USER:-metamatrix}"
PG_HOST="${DRILL_PG_HOST:-127.0.0.1}"
PG_PORT="${DRILL_PG_PORT:-5433}"
PG_PASSWORD="${DRILL_PG_PASSWORD:-metamatrix}"
DRILL_DB="${DRILL_PG_DATABASE:-metamatrix_drill_$$}"

CREATE_MODE=""
CONTAINER=""
if [ -n "${DRILL_PG_FORCE_PSQL:-}" ]; then
  CONTAINER=""   # 强制走 psql 直连模式（CI 的 service container 就是这种）
fi
if command -v docker >/dev/null 2>&1; then
  CONTAINER="$(docker ps --format '{{.Names}}' 2>/dev/null \
    | grep -E '^(postgres-metamatrix|metamatrix-postgres)$' | head -1 || true)"
fi

if [ -n "$CONTAINER" ]; then
  CREATE_MODE="docker"
elif command -v psql >/dev/null 2>&1 \
  && PGPASSWORD="$PG_PASSWORD" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d postgres -c 'select 1' >/dev/null 2>&1; then
  CREATE_MODE="psql"
else
  skip "本机没有可用的 Postgres（既没有 postgres-metamatrix/metamatrix-postgres 容器，psql 也连不上），跳过 Postgres 变体"
  exit 0
fi

drop_db() {
  if [ "$CREATE_MODE" = "docker" ]; then
    docker exec "$CONTAINER" psql -U "$PG_USER" -d postgres \
      -c "DROP DATABASE IF EXISTS ${DRILL_DB}" >/dev/null 2>&1 || true
  else
    PGPASSWORD="$PG_PASSWORD" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d postgres \
      -c "DROP DATABASE IF EXISTS ${DRILL_DB}" >/dev/null 2>&1 || true
  fi
}
trap drop_db EXIT

if [ "$CREATE_MODE" = "docker" ]; then
  docker exec "$CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS ${DRILL_DB}" \
    -c "CREATE DATABASE ${DRILL_DB}" >/dev/null
else
  PGPASSWORD="$PG_PASSWORD" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS ${DRILL_DB}" \
    -c "CREATE DATABASE ${DRILL_DB}" >/dev/null
fi
ok "已创建一次性演练库 ${DRILL_DB}（跑完自动删除）"

DSN="postgres://${PG_USER}:${PG_PASSWORD}@${PG_HOST}:${PG_PORT}/${DRILL_DB}?sslmode=disable"
cd "$API_DIR"
go run ./scripts/migrate-drill --driver=postgres --dsn="${DSN}"
ok "Postgres 影子库演练通过"
