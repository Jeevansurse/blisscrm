#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_KEY="${SSH_KEY:-$REPO_ROOT/ssh-access/ssh_key.pem}"
if [[ ! -f "$SSH_KEY" ]]; then
  echo "SSH key not found at: $SSH_KEY" >&2
  exit 1
fi
chmod 600 "$SSH_KEY"

SSH_HOST="u679710939@82.112.239.146"
SSH_PORT="65002"
REMOTE_ROOT="~/domains/blisscrm.voxorbit.in/public_html"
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
  echo "4b. Uploading php-api/index.php..."
  scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
    "$REPO_ROOT/php-api/index.php" "${SSH_HOST}:${REMOTE_ROOT}/api/index.php"
fi

echo "4c. Uploading dist archive..."
scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
  "$TMP_TAR" "${SSH_HOST}:~/bliss_dist_deploy.tar.gz"

echo "5. Extracting on server & verifying PHP syntax..."
ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -p "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "rm -rf $REMOTE_ROOT/assets $REMOTE_ROOT/sw.js && tar -xzf ~/bliss_dist_deploy.tar.gz -C $REMOTE_ROOT/ && rm -f ~/bliss_dist_deploy.tar.gz && chmod 755 $REMOTE_ROOT/assets && chmod 644 $REMOTE_ROOT/assets/* && php -l $REMOTE_ROOT/api/index.php"

if [[ "${INCLUDE_GUIDE:-0}" == "1" ]]; then
  echo "6. Uploading Client User Guide & screenshots..."
  GUIDE_TAR="$(mktemp /tmp/bliss_guide.XXXXXX.tar.gz)"
  tar -czf "$GUIDE_TAR" -C "$REPO_ROOT/docs" screenshots Bliss_CRM_User_Guide.pdf
  scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
    "$REPO_ROOT/docs/Bliss_CRM_User_Guide.html" "${SSH_HOST}:${REMOTE_ROOT}/how-to-use.html"
  scp -i "$SSH_KEY" -o IdentitiesOnly=yes -P "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 \
    "$GUIDE_TAR" "${SSH_HOST}:~/bliss_guide_deploy.tar.gz"
  rm -f "$GUIDE_TAR"
  ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -p "$SSH_PORT" -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
    "tar -xzf ~/bliss_guide_deploy.tar.gz -C $REMOTE_ROOT/ && rm -f ~/bliss_guide_deploy.tar.gz && chmod 755 $REMOTE_ROOT/screenshots && chmod 644 $REMOTE_ROOT/screenshots/* $REMOTE_ROOT/how-to-use.html $REMOTE_ROOT/Bliss_CRM_User_Guide.pdf"
fi

echo "7. Checking /api/health..."
curl -fsS https://blisscrm.voxorbit.in/api/health
echo ""
