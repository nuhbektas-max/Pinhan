#!/usr/bin/env bash
# Oracle/VPS veritabanı yedeği. Kurulum (bir kez):  sudo bash /opt/pinhan/deploy/backup.sh --install
# Her gece 03:30'da çalışır; son 14 yedeği /opt/pinhan/backups altında tutar. Elle yedek: sudo bash backup.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
DB="$DIR/data/pinhan.db"
OUT="${BACKUP_DIR:-/opt/pinhan/backups}"

if [ "${1:-}" = "--install" ]; then
  mkdir -p "$OUT"
  # (kayıtlı cron yoksa "crontab -l" hata verir; bu betiği düşürmemeli)
  OLD="$(crontab -l 2>/dev/null || true)"
  { printf '%s\n' "$OLD" | grep -vF "$DIR/backup.sh" | grep -v '^$' || true; echo "30 3 * * * /bin/bash $DIR/backup.sh >> $OUT/backup.log 2>&1"; } | crontab -
  bash "$0"
  echo "Kuruldu: her gece 03:30'da yedeklenir. Yedekler: $OUT"
  exit 0
fi

[ -f "$DB" ] || { echo "Veritabanı bulunamadı: $DB" >&2; exit 1; }
mkdir -p "$OUT"
F="$OUT/pinhan-$(date +%Y%m%d-%H%M).db"
# sqlite yedekleme API'si: uygulama çalışırken de tutarlı kopya alır
python3 - "$DB" "$F" <<'PY'
import sqlite3, sys
s = sqlite3.connect(sys.argv[1]); d = sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()
PY
gzip -f "$F"
ls -1t "$OUT"/pinhan-*.db.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "$(date '+%F %T') yedek alındı: $F.gz ($(du -h "$F.gz" | cut -f1))"
