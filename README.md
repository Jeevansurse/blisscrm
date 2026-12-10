# Bliss Premium Agarbatti CRM (AF Enterprises) — Portable Project & Antigravity Brain Package

Complete self-contained source code, PHP/MariaDB backend, client user manual, deployment scripts, and Antigravity technical brain context for `https://crm.blisspremiumagarbatti.com`.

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

- **Windows Deploy:** `.\scripts\deploy.ps1` (pass `-SshKeyPath .\key.pem` or use `ssh-access\ssh_key.pem`; add `-IncludeApi`, `-IncludeHtaccess` as needed)
- **macOS/Linux Deploy:** `bash ./scripts/deploy.sh` (auto-uses `ssh-access/ssh_key.pem`)
- **SSH Details:** See `ssh-access/SSH_INFO.md` (excluded from Git via `.gitignore`)
