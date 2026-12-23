#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_KEY="$REPO_ROOT/ssh-access/ssh_key.pem"
if [[ ! -f "$DEFAULT_KEY" && -f "$REPO_ROOT/key.pem" ]]; then
  DEFAULT_KEY="$REPO_ROOT/key.pem"
fi
SSH_KEY="${SSH_KEY:-$DEFAULT_KEY}"
if [[ ! -f "$SSH_KEY" ]]; then
  echo "SSH key not found at: $SSH_KEY" >&2
  exit 1
fi
chmod 600 "$SSH_KEY"

SSH_HOST="u679710939@82.112.239.146"
SSH_PORT="65002"
REMOTE_ROOT="~/domains/blisspremiumagarbatti.com/public_html/crm"
TMP_TAR="$(mktemp /tmp/bliss_dist.XXXXXX.tar.gz)"
trap 'rm -f "$TMP_TAR"' EXIT

cd "$REPO_ROOT"
echo "1. Type-checking (npm run lint)..."
npm run lint

echo "2. Building bundle (npm run build)..."
npm run build

echo "3. Packaging dist/..."
tar -czf "$TMP_TAR" -C "$REPO_ROOT/dist" .

if [[ "${INCLUDE_HTACCESS:-0}" == "1" ]]; then
  echo "4a. Uploading .htaccess..."
  scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
    "$REPO_ROOT/php-api/public.htaccess" "${SSH_HOST}:${REMOTE_ROOT}/.htaccess"
fi

if [[ "${INCLUDE_API:-0}" == "1" ]]; then
  echo "4b. Uploading php-api modules & index.php..."
  for api_file in helpers.php order_routes.php field_routes.php catalog_routes.php accounting_routes.php index.php; do
    scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
      "$REPO_ROOT/php-api/$api_file" "${SSH_HOST}:${REMOTE_ROOT}/api/$api_file"
  done
fi

echo "4c. Uploading dist archive..."
scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
  "$TMP_TAR" "${SSH_HOST}:~/bliss_dist_deploy.tar.gz"

echo "5. Extracting on server & verifying PHP syntax..."
ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -p "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "rm -rf $REMOTE_ROOT/assets $REMOTE_ROOT/sw.js && tar -xzf ~/bliss_dist_deploy.tar.gz -C $REMOTE_ROOT/ && rm -f ~/bliss_dist_deploy.tar.gz && chmod 755 $REMOTE_ROOT/assets && chmod 644 $REMOTE_ROOT/assets/* && php -l $REMOTE_ROOT/api/helpers.php && php -l $REMOTE_ROOT/api/order_routes.php && php -l $REMOTE_ROOT/api/field_routes.php && php -l $REMOTE_ROOT/api/catalog_routes.php && php -l $REMOTE_ROOT/api/accounting_routes.php && php -l $REMOTE_ROOT/api/index.php"

echo "6. Checking /api/health..."
curl -fsS https://crm.blisspremiumagarbatti.com/api/health
echo ""
