# Bliss Premium Agarbatti CRM — Workspace Instructions (`AGENTS.md`)

This folder is the complete, portable workspace for **Bliss Premium Agarbatti CRM (AF Enterprises)** deployed at `https://blisscrm.voxorbit.in`.

Read `antigravity-brain/PROJECT_BRAIN_CONTEXT.md` and `antigravity-brain/HOW_TO_UPDATE_AND_DEPLOY.md` before making changes or deploying.

## Core Architecture & Constraints

- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 + Vite 8 + `vite-plugin-pwa` (`src/`).
- **Backend:** Self-hosted PHP 8.2/8.3 (`php-api/index.php`) running on Hostinger LiteSpeed (`lsphp`). Do **not** assume Node.js or PM2 runs on the production server.
- **Database:** Hostinger MariaDB 11.8 (`u679710939_bliaa`, user `u679710939_bliss`, host `127.0.0.1:3306`). Schema in `php-api/schema.sql`, initial seed in `php-api/seed.php`.
- **No External APIs or Google OAuth:** Firebase Auth, `@google/genai`, Google Fonts CDN, and PostgreSQL/Drizzle were intentionally removed. Keep authentication self-hosted (`users` + `auth_sessions` tables, phone/email + bcrypt password) and keep fonts/assets self-contained.
- **Timezone:** All dates and timestamps are locked to **IST (`Asia/Kolkata`, `+05:30`)** in both MariaDB (`SET time_zone = '+05:30'`) and PHP (`date_default_timezone_set('Asia/Kolkata')`, formatted as ISO-8601 `+05:30`).

## Critical Deployment Rules

1. **Always run `npm run lint` (`tsc --noEmit`) and `npm run build` before uploading `dist/`.**
2. **Never overwrite `~/domains/blisscrm.voxorbit.in/public_html/api/config.php` on the server** — it lives only on the server (`chmod 600`) with the production MySQL password.
3. **Never remove the Service Worker cache/denylist protections:**
   - `vite.config.ts` uses `filename: 'sw-v2.js'` and `navigateFallbackDenylist` excluding `/api/`, `/how-to-use`, `/Bliss_CRM_User_Guide`, `/screenshots/`, and all `.ext` file paths.
   - `php-api/public.htaccess` sets `Cache-Control: no-cache, no-store, must-revalidate` on `sw*.js`, `workbox-*.js`, `index.html`, and `manifest.webmanifest` so Hostinger `hcdn` never serves a stale Service Worker.
4. **Always fix permissions after uploading `assets/` or `screenshots/`:** directories `755`, files `644` (never leave `drwx------` `700` from `scp -r`, or LiteSpeed returns 403/404).
5. **Preserve client documentation:** `public_html/how-to-use.html`, `public_html/Bliss_CRM_User_Guide.pdf`, and `public_html/screenshots/` live on the server alongside `dist/`. Do not wipe them when updating `assets/`.

## Quick Commands

- First time on a new machine: `npm install`
- SSH Info & Key: `ssh-access/SSH_INFO.md` and `ssh-access/ssh_key.pem` (gitignored)
- Typecheck + Build: `npm run lint` then `npm run build`
- Deploy (Windows PowerShell): `./scripts/deploy.ps1` (auto-uses `ssh-access/ssh_key.pem`)
- Deploy (Linux/macOS Bash): `bash ./scripts/deploy.sh` (auto-uses `ssh-access/ssh_key.pem`)
