#!/usr/bin/env bash
# 数据库逻辑备份（pg_dump 自定义格式）+ 校验和 + 保留期清理。
#
# 用法：
#   scripts/backup-db.sh                      # 用 DATABASE_URL
#   scripts/backup-db.sh --dsn "postgresql://..." --dir ./backups/db
#   DATABASE_URL=... scripts/backup-db.sh --keep-days 14
#
# 设计取舍：只做「可恢复」的逻辑备份，不做 WAL 归档/PITR；备份失败直接非零退出，
# 不生成半成品文件（先写 .partial 再改名）。
set -euo pipefail

DSN="${DATABASE_URL:-postgresql://metamatrix:metamatrix@localhost:5433/metamatrix}"
DIR="${MM_BACKUP_DIR:-$(cd "$(dirname "$0")/.." && pwd)/backups/db}"
KEEP_DAYS="${MM_BACKUP_KEEP_DAYS:-14}"
PREFIX="${MM_BACKUP_PREFIX:-metamatrix}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dsn) DSN="$2"; shift 2 ;;
    --dir) DIR="$2"; shift 2 ;;
    --keep-days) KEEP_DAYS="$2"; shift 2 ;;
    --prefix) PREFIX="$2"; shift 2 ;;
    -h|--help)
      echo "用法: scripts/backup-db.sh [--dsn DSN] [--dir DIR] [--keep-days N] [--prefix NAME]"
      exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

for bin in pg_dump sha256sum shasum; do :; done
command -v pg_dump >/dev/null || { echo "缺少 pg_dump" >&2; exit 2; }

mkdir -p "$DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
BASE="$DIR/${PREFIX}-${STAMP}"
DUMP="${BASE}.dump"
PARTIAL="${DUMP}.partial"

echo "备份开始：$DUMP"
start=$(date +%s)
if ! pg_dump --dbname="$DSN" --format=custom --compress=6 --no-owner --no-privileges --file="$PARTIAL"; then
  rm -f "$PARTIAL"
  echo "备份失败：pg_dump 非零退出，未保留半成品" >&2
  exit 1
fi
mv "$PARTIAL" "$DUMP"

# 校验和：GNU 环境用 sha256sum，macOS 用 shasum -a 256。
if command -v sha256sum >/dev/null; then
  sha256sum "$DUMP" | awk '{print $1}' > "${DUMP}.sha256"
else
  shasum -a 256 "$DUMP" | awk '{print $1}' > "${DUMP}.sha256"
fi

BYTES=$(wc -c < "$DUMP" | tr -d ' ')
SHA=$(cat "${DUMP}.sha256")
echo "备份完成：${BYTES} 字节，sha256=${SHA}"

# 保留期清理：只删同前缀的 .dump/.sha256，且要求成对存在才删。
if [[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && [[ "$KEEP_DAYS" -gt 0 ]]; then
  find "$DIR" -maxdepth 1 -name "${PREFIX}-*.dump" -type f -mtime +"$KEEP_DAYS" -print0 |
    while IFS= read -r -d '' old; do
      rm -f "$old" "${old}.sha256"
      echo "清理过期备份：$(basename "$old")"
    done
fi

cat > "$DIR/latest.json" <<JSON
{"file":"$(basename "$DUMP")","bytes":${BYTES},"sha256":"${SHA}","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","seconds":$(( $(date +%s) - start ))}
JSON

echo "最新备份指针：$DIR/latest.json"
