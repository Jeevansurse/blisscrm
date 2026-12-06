# Bliss Premium Agarbatti CRM (AF Enterprises) — Portable Project & Antigravity Brain Package

Complete self-contained source code, PHP/MariaDB backend, client user manual, deployment scripts, and Antigravity technical brain context for `https://blisscrm.voxorbit.in`.

## Start Here (New Computer / New Antigravity Session)

1. Read [AGENTS.md](AGENTS.md) for project rules and critical deployment safeguards.
2. Read [antigravity-brain/PROJECT_BRAIN_CONTEXT.md](antigravity-brain/PROJECT_BRAIN_CONTEXT.md) for the complete technical architecture, schema, API contracts, and solved server/PWA issues.
3. Read [antigravity-brain/HOW_TO_UPDATE_AND_DEPLOY.md](antigravity-brain/HOW_TO_UPDATE_AND_DEPLOY.md) for step-by-step instructions on updating frontend, PHP API, database, or client docs and uploading to the server.

## Quick Setup & Deploy

```bash
npm install
npm run lint
npm run build
```

- **Windows Deploy:** `.\scripts\deploy.ps1` (auto-uses `ssh-access\ssh_key.pem`; add `-IncludeApi`, `-IncludeHtaccess`, `-IncludeGuide` as needed)
- **macOS/Linux Deploy:** `bash ./scripts/deploy.sh` (auto-uses `ssh-access/ssh_key.pem`)
- **SSH Details:** See `ssh-access/SSH_INFO.md` (excluded from Git via `.gitignore`)

## Client Documentation

- HTML User Guide: `docs/Bliss_CRM_User_Guide.html` (live: `https://blisscrm.voxorbit.in/how-to-use.html`)
- PDF User Guide: `docs/Bliss_CRM_User_Guide.pdf` (live: `https://blisscrm.voxorbit.in/Bliss_CRM_User_Guide.pdf`)
- Markdown User Guide: `docs/Bliss_CRM_User_Guide.md`
