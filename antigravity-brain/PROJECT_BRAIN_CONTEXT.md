# Antigravity Project Brain Context — Bliss Premium Agarbatti CRM

This document captures the full technical state, architecture decisions, database schema, API contracts, solved production issues, and verification procedures from building and deploying **Bliss Premium Agarbatti CRM** (`https://blisscrm.voxorbit.in`).

---

## 1. Hosting & Server Environment

| Item | Value / Location |
| --- | --- |
| **Live Website** | `https://blisscrm.voxorbit.in` |
| **Live Client User Guide (HTML)** | `https://blisscrm.voxorbit.in/how-to-use.html` |
| **Live Client User Guide (PDF)** | `https://blisscrm.voxorbit.in/Bliss_CRM_User_Guide.pdf` |
| **API Health Endpoint** | `https://blisscrm.voxorbit.in/api/health` |
| **SSH Host & Port** | `u679710939@82.112.239.146` on port `65002` |
| **SSH Key Required** | `ssh_key.pem` (keep privately on your machine; do **not** use `hostinger_ssh_key`, which fails auth on this host) |
| **Web Root on Server** | `/home/u679710939/domains/blisscrm.voxorbit.in/public_html/` |
| **API Directory on Server** | `/home/u679710939/domains/blisscrm.voxorbit.in/public_html/api/` |
| **Web Runtime** | Hostinger Shared/Cloud with LiteSpeed (`lsphp`, PHP 8.3.37 web / PHP 8.2.36 CLI) + `hcdn` edge proxy |
| **Database Engine** | MariaDB `11.8.9-MariaDB-log` on `127.0.0.1:3306` |
| **Database Name / User** | Database: `u679710939_bliaa` · Username: `u679710939_bliss` (password stored only in server `api/config.php`) |

> **Important:** Node.js / PM2 daemon processes are **not** available for public HTTP hosting on this Hostinger plan (`~/.nvm/versions/node` does not exist). That is why the original Express + PostgreSQL + Firebase backend was migrated to **PHP PDO + MariaDB** (`php-api/`) alongside a static **Vite React PWA** (`dist/`).

---

## 2. Folder Map

```
bliss_crm_complete/
├── AGENTS.md                        # AI assistant / developer entrypoint
├── antigravity-brain/
│   ├── PROJECT_BRAIN_CONTEXT.md     # This full architecture & brain summary
│   ├── HOW_TO_UPDATE_AND_DEPLOY.md  # Step-by-step update & deployment manual
│   └── scripts/
│       ├── capture_screenshots.mjs  # Chrome CDP script to refresh all 14 guide PNGs
│       └── test_sw_guide.mjs        # Chrome CDP test verifying sw-v2.js + /how-to-use.html
├── scripts/
│   ├── deploy.ps1                   # Windows PowerShell build + deploy script
│   └── deploy.sh                    # macOS / Linux build + deploy script
├── src/
│   ├── App.tsx                      # Main shell, role-gated navigation, Change Password modal
│   ├── main.tsx                     # Stale /sw.js cleanup + sw-v2.js registration
│   ├── index.css                    # Tailwind v4 + system font stack (no Google Fonts CDN)
│   ├── types.ts                     # TypeScript interfaces matching PHP JSON responses
│   ├── context/AuthContext.tsx      # Local Bearer token session + offline user fallback
│   ├── lib/api.ts                   # Fetch wrapper with ApiError (401 detection)
│   ├── hooks/usePWA.ts              # Install prompt & online/offline status hooks
│   ├── utils/
│   │   ├── imageCompress.ts         # Browser Canvas JPEG compression (max 800px, 70%)
│   │   └── istDate.ts               # IST date/time formatters + WhatsApp receipt/EOD builders
│   └── components/
│   │   ├── SignInScreen.tsx         # Minimal login-only screen (Phone/Email + Password)
│   │   ├── PWAControls.tsx          # Install App button + iOS guide + Offline banner
│   │   ├── FieldSalesView.tsx       # Daily targets, 7:45/9:30 check-ins, mandatory live GPS orders, rep-wise logs, Beat directory
│   │   ├── OwnerVitalsView.tsx      # Executive KPIs, Recharts bar chart, CSV export, EOD summary, Daily Beat planner
│   │   ├── LeadsAndSurveysView.tsx  # Manual IndiaMART/B2B Leads (List & Kanban flow, Other+Specify type) + Competitor surveys
│   │   ├── InventoryAndDispatchView.tsx # Stock summary, All-dates Dispatch queue, SKU matrix, Sample issue, Ledger
│   │   ├── DeliveryView.tsx         # Delivery & Route Sheet, Shop-wise/Address-wise .xlsx Excel export, status updates
│   │   └── ProductionAndPricingView.tsx # Batches, Raw materials, Add/Edit Products & 3-Tier Pricing, Team & Shops Data Management
├── php-api/
│   ├── index.php                    # Complete REST API router (/api/*)
│   ├── schema.sql                   # 13 MariaDB tables with utf8mb4_unicode_ci & foreign keys
│   ├── seed.php                     # CLI idempotent schema + initial seed script
│   ├── config.example.php           # Template for server-side api/config.php
│   ├── public.htaccess              # Apache/LiteSpeed rules: no-cache SW/HTML, Auth header, /api rewrite, SPA fallback
│   └── api.htaccess                 # Denies direct access to config.php, schema.sql, seed.php
├── public/                          # PWA icons (icon.svg, pwa-*.png, apple-touch-icon.png)
├── index.html
├── metadata.json
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 3. Database Schema (13 Tables in `u679710939_bliaa`)

All tables use `InnoDB` and `utf8mb4_unicode_ci`:
1. **`users`**: `id` (`CHAR(36)` UUID), `email` (nullable unique), `full_name`, `phone` (unique), `password_hash`, `role` (`superadmin`, `admin`, `owner`, `marketing_coordinator`, `sales_manager`, `sales_rep`, `production`, `delivery`), `assigned_zone`, `is_active`, `created_at`.
2. **`auth_sessions`**: `token_hash` (`CHAR(64)` SHA-256), `user_id` (FK -> `users`), `expires_at` (14-day TTL), `created_at`.
3. **`products`**: `id` (`INT` 1..14, with #13 `MIX 20g OUTER` & #14 `Mixed 115 gm Zipper` sorted at top of list), `category`, `product_name`, `weight_label`, `stick_count`, `fragrances` (`JSON`), `mrp`, `scheme_label`, `outer_paid_qty`, `outer_free_qty`, `min_stock_outers`, `is_active`.
4. **`product_prices`**: `id`, `product_id` (FK -> `products`), `tier` (`retailer`, `wholesaler`, `distributor`), `price_with_scheme`, `price_without_scheme`, `notes`.
5. **`raw_materials`**: `id`, `material_name`, `unit`, `current_stock`, `min_reorder_level`.
6. **`production_batches`**: `id`, `batch_date`, `product_id`, `fragrance`, `outers_produced`, `wastage_qty`, `wastage_notes`, `raw_material_consumed`, `logged_by`, `created_at`.
7. **`inventory_ledger`**: `id`, `product_id`, `fragrance`, `movement_type` (`IN_PRODUCTION`, `RESERVED_ORDER`, `OUT_DISPATCH`, `SAMPLE_ISSUED`), `qty_outers`, `reference_note`, `created_at`.
8. **`accounts`**: `id` (`CHAR(36)` UUID), `business_name`, `contact_person`, `phone`, `account_type`, `zone`, `address`, `potential_tier`, `latitude`, `longitude`, `is_repeat_customer`, `created_at`.
9. **`leads`**: `id` (`CHAR(36)` UUID), `business_name`, `contact_person`, `phone`, `city_zone`, `lead_type`, `source`, `stage`, `next_followup_date`, `competitor_notes`, `created_at`.
10. **`competitor_surveys`**: `id`, `zone`, `competitor_brand`, `pack_size`, `price`, `scheme`, `notes`, `logged_by`, `created_at`.
11. **`daily_beats`**: `id`, `beat_date`, `sales_rep_id`, `zone_name`, `target_visits`, `target_conversions`, `target_new_shops`, `reporting_checkin_at`, `reporting_lat`, `reporting_lng`, `first_outlet_checkin_at`, `first_outlet_photo_url` (`MEDIUMTEXT`), `status`.
12. **`orders`**: `id` (`CHAR(36)` UUID), `idempotency_key` (unique), `order_date`, `sales_rep_id`, `account_id`, `visit_outcome`, `is_repeat_order`, `total_amount`, `payment_mode`, `dispatch_status`, `checkin_lat`, `checkin_lng`, `photo_url` (`MEDIUMTEXT`), `remarks`, `created_at`.
13. **`order_items`**: `id`, `order_id` (FK -> `orders` cascade), `product_id`, `fragrance`, `qty_outers`, `applied_rate`, `scheme_applied`, `line_total`.

---

## 4. API Routes (`php-api/index.php`)

- **Public:**
  - `GET /api/health` -> DB connectivity check + IST date
  - `POST /api/auth/login` -> `{ identifier, password }` (matches `email` or `phone`), returns `{ token, user }`
  - `POST /api/auth/logout` -> deletes session from `auth_sessions`
- **Authenticated (`Authorization: Bearer <token>`):**
  - `GET /api/auth/me` -> current user profile
  - `POST /api/auth/change-password` -> self-service password change (revokes other active sessions)
  - `GET /api/bootstrap?date=YYYY-MM-DD` -> full CRM dataset filtered by IST date + `pendingDispatchOrders` + `deliveryOrders` (enriched with outlet address, contact person & GPS) + 14 SKUs sorted with `MIX 20g OUTER` & `Mixed 115 gm Zipper` first
  - `POST /api/orders` (`superadmin`, `marketing_coordinator`, `sales_manager`, `sales_rep`) -> `sales_rep` locked to own ID; mandatory live GPS (`checkinLat`, `checkinLng`) for `Order Booked`; idempotent visit/order + server-locked tier pricing + Latkan 20g `30+1` rule (`+10` retailer/wholesaler, `+15` distributor on IDs 3 & 4) + automatic `RESERVED_ORDER` ledger entry
  - `PATCH /api/orders/:id/dispatch` (`superadmin`, `marketing_coordinator`, `sales_manager`, `production`, `delivery`) -> updates `dispatch_status` (`Pending`, `Dispatched`, `Delivered`, `Cancelled` — `delivery` cannot cancel), adjusts `RESERVED_ORDER` and `OUT_DISPATCH` transactionally
  - `POST /api/accounts` (`superadmin`, `marketing_coordinator`, `sales_manager`, `sales_rep`)
  - `PATCH /api/accounts/:id` (`superadmin`, `marketing_coordinator`) -> edits shop/outlet details
  - `POST /api/beats` (`superadmin`, `marketing_coordinator`, `sales_manager`)
  - `POST /api/beats/checkin` (`superadmin`, `marketing_coordinator`, `sales_manager`, `sales_rep`) -> `sales_rep` locked to own ID
  - `POST /api/leads` (`superadmin`, `marketing_coordinator`, `sales_manager`, `sales_rep`) -> supports standard tiers + custom `Other` type
  - `PATCH /api/leads/:id` (`superadmin`, `marketing_coordinator`, `sales_manager`) -> updates stage, `nextFollowupDate`, `competitorNotes`; auto-creates Account when stage becomes `Converted` (with duplicate phone check)
  - `POST /api/competitor-surveys` (`superadmin`, `marketing_coordinator`, `sales_manager`, `sales_rep`)
  - `POST /api/production/batches` (`superadmin`, `marketing_coordinator`, `production`) -> auto-adds `IN_PRODUCTION` to `inventory_ledger`
  - `POST /api/inventory/movements` (`superadmin`, `marketing_coordinator`, `sales_manager`, `production`)
  - `PATCH /api/raw-materials/:id` (`superadmin`, `marketing_coordinator`, `production`)
  - `POST /api/products` (`superadmin`, `marketing_coordinator`) -> adds new product + 3 tier prices
  - `PATCH /api/products/:id` (`superadmin`, `marketing_coordinator`) -> edits product name, metadata, MRP, active status
  - `PATCH /api/prices/:id` (`superadmin`, `marketing_coordinator`)
  - `POST /api/users` (`superadmin`, `owner`, `marketing_coordinator`) -> creates team member across 8 roles (only `superadmin` can assign `superadmin`)
  - `PATCH /api/users/:id` (`superadmin`, `owner`, `marketing_coordinator`) -> updates `fullName`, `phone`, `email`, `role`, `assignedZone`, `isActive`, and optional password reset (revokes `auth_sessions` on password reset or deactivation)
  - Note: `admin` is strictly read-only executive monitoring (`vitals` landing + read-only Field, Leads, Stock, Delivery — no Role View switcher and no Factory/Data mutations).

---

## 5. Technical Pitfalls Already Solved (Do Not Regress!)

1. **LiteSpeed / CGI `Authorization` Header Stripping:**
   `public.htaccess` includes `RewriteCond %{HTTP:Authorization} .` + `RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]`, and `php-api/index.php` checks `HTTP_AUTHORIZATION`, `REDIRECT_HTTP_AUTHORIZATION`, and `apache_request_headers()`.
2. **Hostinger `hcdn` 7-Day Cache on Service Worker (`sw.js`) Hijacking Static Docs:**
   Hostinger serves `.js` with `max-age=604800` by default, which previously caused `hcdn` edge nodes to keep serving an older `sw.js` that hijacked `/how-to-use.html`. Fixed by:
   - Setting `filename: 'sw-v2.js'` and `navigateFallbackDenylist` for `/api/`, `/how-to-use`, `/Bliss_CRM_User_Guide`, `/screenshots/`, and `/[^/?]+\.[^/]+$/` in `vite.config.ts`.
   - Setting `Cache-Control: no-cache, no-store, must-revalidate` in `public.htaccess` on `^(sw.*\.js|workbox-.*\.js|index\.html|manifest\.webmanifest)$`.
   - Unregistering any old `/sw.js` in `src/main.tsx`.
   - **If you ever change Service Worker routes in the future**, bump `filename` (e.g. `sw-v3.js`) and unregister `sw-v2.js` in `src/main.tsx` as well, or ensure `no-cache` headers remain active!
3. **`MEDIUMTEXT` for Compressed Photos:**
   Client photo compression caps base64 JPEG strings at 360,000 chars (~250 KB). MariaDB `TEXT` (64 KB limit) would truncate them, so `orders.photo_url` and `daily_beats.first_outlet_photo_url` use `MEDIUMTEXT`.
4. **IST (`+05:30`) Date Alignment:**
   MariaDB datetime strings without offsets break JS `startsWith(dateIST)` checks across timezones. Both MySQL (`SET time_zone = '+05:30'`) and PHP (`iso_ist()`) emit `YYYY-MM-DDTHH:MM:SS+05:30`.
5. **`scp -r` Directory Permissions:**
   Uploading folders via `scp -r` from Windows can create `assets/` with `0700` permissions, blocking LiteSpeed web reads. Always `chmod 755` directories and `chmod 644` static files after deploy.
6. **PowerShell Pipe Corruption with Binary `tar`:**
   In Windows PowerShell 5.1, `tar -czf - ... | ssh ...` corrupts gzip streams. Always write `.tar.gz` to a temp file, `scp` it, and extract remotely.
