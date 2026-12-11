#!/usr/bin/env bash
# Daily automated MariaDB backup script for Bliss Premium Agarbatti CRM.
# Reads DB credentials securely from public_html/api/config.php into an ephemeral chmod-600
# defaults file (never hardcoded or exposed on command-line args) and retains 14 days of dumps.
set -euo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH:-}"

DOMAIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_FILE="${DOMAIN_DIR}/public_html/crm/api/config.php"
BACKUP_DIR="${DOMAIN_DIR}/backups/crm"

if [ ! -f "$CONFIG_FILE" ]; then
  echo "Missing config file: $CONFIG_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(TZ='Asia/Kolkata' date +%Y-%m-%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/bliss_crm_${STAMP}.sql.gz"
TMP_FILE="${OUT_FILE}.tmp"
MY_CNF="$(mktemp "${BACKUP_DIR}/.mycnf.XXXXXX")"
chmod 600 "$MY_CNF"
trap 'rm -f "$TMP_FILE" "$MY_CNF"' EXIT

DUMP_BIN="mariadb-dump"
if ! command -v "$DUMP_BIN" >/dev/null 2>&1; then
  DUMP_BIN="mysqldump"
fi

DB_NAME="$(BLISS_CONFIG_FILE="$CONFIG_FILE" BLISS_MY_CNF="$MY_CNF" php -r '
$cfg = require getenv("BLISS_CONFIG_FILE");
$lines = [
    "[client]",
    "host=" . $cfg["db_host"],
    "port=" . (string)$cfg["db_port"],
    "user=" . $cfg["db_user"],
    "password=\"" . str_replace(["\\", "\""], ["\\\\", "\\\""], (string)$cfg["db_pass"]) . "\"",
];
file_put_contents(getenv("BLISS_MY_CNF"), implode("\n", $lines) . "\n");
echo $cfg["db_name"];
')"

"$DUMP_BIN" --defaults-extra-file="$MY_CNF" --single-transaction --quick --no-tablespaces "$DB_NAME" \
  | gzip -c > "$TMP_FILE"

mv "$TMP_FILE" "$OUT_FILE"
chmod 600 "$OUT_FILE"
find "$BACKUP_DIR" -name 'bliss_crm_*.sql.gz' -type f -mtime +14 -delete
echo "Backup written: $OUT_FILE ($(wc -c < "$OUT_FILE") bytes)"
