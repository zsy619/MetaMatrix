#!/usr/bin/env bash
# 恢复演练：把备份恢复到一个临时库，跑一致性检查，再删掉临时库。
#
# 用法：
#   scripts/restore-drill.sh                      # 用 backups/db/latest.json 指向的备份
#   scripts/restore-drill.sh --dump backups/db/metamatrix-20261217-090000.dump
#   scripts/restore-drill.sh --keep               # 保留临时库，便于人工排查
#
# 价值：备份「生成成功」不等于「能恢复」。本脚本每次都真恢复一遍，
# 检查关键表行数与校验和，失败即非零退出——这样备份坏了当天就能发现。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DSN="${DATABASE_URL:-postgresql://metamatrix:metamatrix@localhost:5433/metamatrix}"
DIR="${MM_BACKUP_DIR:-$ROOT/backups/db}"
DUMP=""
KEEP=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dump) DUMP="$2"; shift 2 ;;
    --dir) DIR="$2"; shift 2 ;;
    --dsn) DSN="$2"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    -h|--help)
      echo "用法: scripts/restore-drill.sh [--dump FILE] [--dir DIR] [--dsn DSN] [--keep]"
      exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

command -v pg_restore >/dev/null || { echo "缺少 pg_restore" >&2; exit 2; }
command -v psql >/dev/null || { echo "缺少 psql" >&2; exit 2; }

if [[ -z "$DUMP" ]]; then
  [[ -f "$DIR/latest.json" ]] || { echo "找不到 $DIR/latest.json，请先跑 scripts/backup-db.sh" >&2; exit 2; }
  LATEST=$(sed -n 's/.*"file":"\([^"]*\)".*/\1/p' "$DIR/latest.json")
  DUMP="$DIR/$LATEST"
fi
[[ -f "$DUMP" ]] || { echo "备份不存在：$DUMP" >&2; exit 2; }

# 校验和先过一遍，避免拿坏文件恢复。
if [[ -f "${DUMP}.sha256" ]]; then
  EXPECTED=$(cat "${DUMP}.sha256")
  if command -v sha256sum >/dev/null; then ACTUAL=$(sha256sum "$DUMP" | awk '{print $1}'); else ACTUAL=$(shasum -a 256 "$DUMP" | awk '{print $1}'); fi
  [[ "$EXPECTED" == "$ACTUAL" ]] || { echo "校验和不匹配：$DUMP" >&2; exit 1; }
  echo "校验和一致：$EXPECTED"
fi

# 用同一个 DSN 重建到临时库：只替换库名，保留账号与主机。
TMP_DB="mm_drill_$(date +%Y%m%d%H%M%S)"
ADMIN_DSN="${DSN%/*}/postgres"
TMP_DSN="${DSN%/*}/$TMP_DB"
START=$(date +%s)

cleanup() {
  if [[ "$KEEP" -eq 1 ]]; then echo "已保留临时库：$TMP_DB（排查完请手动 dropdb）"; return; fi
  dropdb --if-exists --force --maintenance-db="$ADMIN_DSN" "$TMP_DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "创建临时库：$TMP_DB"
createdb --maintenance-db="$ADMIN_DSN" "$TMP_DB"

echo "恢复中：$(basename "$DUMP")"
pg_restore --dbname="$TMP_DSN" --no-owner --no-privileges --exit-on-error "$DUMP"

# 关键表一致性检查：行数必须大于 0；这里不写死具体数字，避免数据增长导致误报。
check_table() {
  local table="$1"
  local count
  count=$(psql "$TMP_DSN" -Atc "select count(*) from $table" 2>/dev/null || echo "")
  if [[ -z "$count" ]]; then echo "  ✗ $table 不存在或查询失败"; return 1; fi
  if [[ "$count" -le 0 ]]; then echo "  ✗ $table 行数为 0"; return 1; fi
  echo "  ✓ $table ${count} 行"
}

FAILED=0
echo "一致性检查："
for table in core_users core_projects kb_nodes kb_documents; do
  check_table "$table" || FAILED=1
done

SECONDS_TAKEN=$(( $(date +%s) - START ))
SIZE=$(wc -c < "$DUMP" | tr -d ' ')
DRILL_JSON="$DIR/drill-$(date +%Y%m%d-%H%M%S).json"
mkdir -p "$DIR"
cat > "$DRILL_JSON" <<JSON
{"dump":"$(basename "$DUMP")","bytes":${SIZE},"seconds":${SECONDS_TAKEN},"ok":$([[ "$FAILED" -eq 0 ]] && echo true || echo false),"at":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","tempDb":"$TMP_DB","kept":$([[ "$KEEP" -eq 1 ]] && echo true || echo false)}
JSON

if [[ "$FAILED" -ne 0 ]]; then
  echo "恢复演练失败，报告：$DRILL_JSON" >&2
  exit 1
fi
echo "恢复演练通过（${SECONDS_TAKEN}s），报告：$DRILL_JSON"
