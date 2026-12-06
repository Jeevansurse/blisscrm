# How to Update & Deploy Bliss CRM on Any New Computer

Follow this guide whenever you open this folder on a new laptop/PC and want to modify the UI, add backend features, update the database, or deploy to `https://blisscrm.voxorbit.in`.

---

## 1. One-Time Setup on a New Computer

1. **Install Prerequisites:**
   - **Node.js** (v20+ / v24+ recommended) and **npm**
   - **OpenSSH client** (`ssh`, `scp`, `tar` — built into Windows 10/11, macOS, and Linux)
   - **Google Chrome** (only needed if you want to re-run screenshot/SW tests or regenerate the PDF guide)
2. **Included SSH Key & Connection Details (`ssh-access/`):**
   - `ssh-access/ssh_key.pem` and `ssh-access/SSH_INFO.md` are already included in this folder (and ignored by `.gitignore` so they are never pushed to Git).
   - On Windows, if permissions change after copying to a new PC, run `icacls ".\ssh-access\ssh_key.pem" /inheritance:r /grant:r "$($env:USERNAME):(R)"` (the `deploy.ps1` script handles this automatically).
   - On macOS/Linux, run `chmod 600 ./ssh-access/ssh_key.pem` (`deploy.sh` handles this automatically).
3. **Install Project Dependencies:**
   ```bash
   npm install
   ```
   *(Note: `node_modules/` was excluded from this portable folder to keep it compact and fast to move.)*

---

## 2. What to Edit for Common Updates

### A. Frontend UI / Text / Role / Feature Changes (`src/`)
- **Navigation, Role Labels, Change Password:** `src/App.tsx`
- **Login Screen:** `src/components/SignInScreen.tsx`
- **Field Sales, Targets, Beat Directory, Cart:** `src/components/FieldSalesView.tsx`
- **Executive Dashboard, EOD Report, Beat Assignment:** `src/components/OwnerVitalsView.tsx`
- **B2B Leads & Competitor Surveys:** `src/components/LeadsAndSurveysView.tsx`
- **Inventory & Dispatch:** `src/components/InventoryAndDispatchView.tsx`
- **Factory Batches, Raw Materials, Pricing, Team & Roles:** `src/components/ProductionAndPricingView.tsx`
- **PWA Config / Cache Denylist:** `vite.config.ts`

After editing any `src/` file, verify locally before deploying:
```bash
npm run lint
npm run build
```

### B. Backend API Changes (`php-api/index.php`)
- All endpoints, role checks (`require_roles(...)`), validations, and MariaDB queries are in `php-api/index.php`.
- Always preserve `require_auth($pdo)` and `require_roles(...)` on protected endpoints.
- Before or right after uploading `php-api/index.php`, validate syntax on the server:
  ```bash
  php -l ~/domains/blisscrm.voxorbit.in/public_html/api/index.php
  ```

### C. Database Changes (`php-api/schema.sql`)
- Never drop live tables on `u679710939_bliaa` because live CRM orders/accounts are stored there.
- Add new columns/tables using safe `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` or `CREATE TABLE IF NOT EXISTS ...` SQL statements, update `php-api/schema.sql` to match, and apply them via SSH:
  ```bash
  ssh -i "C:\path\to\ssh_key.pem" -o IdentitiesOnly=yes -p 65002 u679710939@82.112.239.146 \
    "mysql -h 127.0.0.1 -u u679710939_bliss -p'YOUR_DB_PASSWORD' u679710939_bliaa -e 'YOUR SQL'"
  ```
- **Important:** Do **not** run `php-api/seed.php` if you want to keep modified team passwords untouched unless `users` is empty — `seed.php` only inserts when each table has 0 rows.
- To check or update `config.php` on the server:
  `~/domains/blisscrm.voxorbit.in/public_html/api/config.php` (`chmod 600`). Keep `php-api/config.example.php` as template only.

### D. Local Development Preview
- Vite (`npm run dev`) runs the frontend locally. If you want local Vite requests to `/api/*` to hit a local PHP server, run `php -S 127.0.0.1:8080 -t php-api` (with a local MySQL DB + `php-api/config.php`) and configure `server.proxy` in `vite.config.ts`.

---

## 3. How to Upload / Deploy Updates to the Server

### Option 1: One-Command Deploy Scripts (Recommended)

**On Windows (PowerShell):**
```powershell
# Deploy frontend only (rebuilds dist/ + uploads using ssh-access\ssh_key.pem + verifies health)
.\scripts\deploy.ps1

# Deploy both frontend AND updated php-api/index.php + .htaccess
.\scripts\deploy.ps1 -IncludeApi -IncludeHtaccess
```

**On macOS / Linux (Bash):**
```bash
INCLUDE_API=1 INCLUDE_HTACCESS=1 bash ./scripts/deploy.sh
```

### Option 2: Manual Upload Steps
1. Build locally:
   ```bash
   npm run lint && npm run build
   ```
2. Archive `dist/` to a `.tar.gz` file (do **not** pipe raw binary `tar` stdout in Windows PowerShell):
   ```powershell
   tar -czf bliss_dist.tar.gz -C dist .
   scp -i "C:\path\to\ssh_key.pem" -o IdentitiesOnly=yes -P 65002 bliss_dist.tar.gz u679710939@82.112.239.146:~/bliss_dist.tar.gz
   ```
3. Upload `php-api/index.php` (if modified):
   ```powershell
   scp -i "C:\path\to\ssh_key.pem" -o IdentitiesOnly=yes -P 65002 php-api\index.php u679710939@82.112.239.146:~/domains/blisscrm.voxorbit.in/public_html/api/index.php
   ```
4. Extract on server, preserve `config.php`, `how-to-use.html`, `Bliss_CRM_User_Guide.pdf`, and `screenshots/`, and fix permissions:
   ```bash
   ssh -i "C:\path\to\ssh_key.pem" -o IdentitiesOnly=yes -p 65002 u679710939@82.112.239.146 \
     "rm -rf ~/domains/blisscrm.voxorbit.in/public_html/assets && \
      tar -xzf ~/bliss_dist.tar.gz -C ~/domains/blisscrm.voxorbit.in/public_html/ && \
      rm -f ~/bliss_dist.tar.gz && \
      chmod 755 ~/domains/blisscrm.voxorbit.in/public_html/assets && \
      chmod 644 ~/domains/blisscrm.voxorbit.in/public_html/assets/* && \
      php -l ~/domains/blisscrm.voxorbit.in/public_html/api/index.php"
   ```

---

## 4. Updating the Client User Guide & Screenshots

Whenever UI changes are deployed and you want fresh client documentation:
1. Update text in `docs/Bliss_CRM_User_Guide.html` and `docs/Bliss_CRM_User_Guide.md`.
2. Re-capture live screenshots (requires Chrome + valid coordinator login passed via env vars):
   ```powershell
   $env:CRM_LOGIN_ID="7769033290"
   $env:CRM_LOGIN_PASS="YOUR_COORDINATOR_PASSWORD"
   node .\antigravity-brain\scripts\capture_screenshots.mjs
   ```
3. Regenerate the PDF with Chrome Headless:
   ```powershell
   & "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --no-pdf-header-footer `
     --print-to-pdf="$PWD\docs\Bliss_CRM_User_Guide.pdf" "file:///$($PWD -replace '\\','/')/docs/Bliss_CRM_User_Guide.html"
   ```
4. Upload `docs/Bliss_CRM_User_Guide.html` (as `how-to-use.html`), `docs/Bliss_CRM_User_Guide.pdf`, and `docs/screenshots/` to `~/domains/blisscrm.voxorbit.in/public_html/` and verify HTTP 200.

---

## 5. Post-Deployment Verification Checklist

1. `curl -sS https://blisscrm.voxorbit.in/api/health` returns `{"ok":true,"status":"healthy","database":"connected",...}`.
2. `curl -sI https://blisscrm.voxorbit.in/sw-v2.js` shows `Cache-Control: no-cache, no-store, must-revalidate`.
3. `https://blisscrm.voxorbit.in/` loads the Sign In page cleanly.
4. `https://blisscrm.voxorbit.in/how-to-use.html` loads the User Guide (test with `node ./antigravity-brain/scripts/test_sw_guide.mjs`).
5. `https://blisscrm.voxorbit.in/api/config.php` returns `404` JSON (never raw file contents).
