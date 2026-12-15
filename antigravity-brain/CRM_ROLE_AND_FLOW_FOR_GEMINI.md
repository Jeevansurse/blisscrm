# AI Enterprises — Bliss Premium Agarbatti CRM: Roles, Permissions & End-to-End Flow

**Production CRM URL:** `https://crm.blisspremiumagarbatti.com`  
**Company:** AI Enterprises — Bliss Premium Agarbatti (Jalna / Maharashtra, IST `Asia/Kolkata` timezone)  
**Tech Stack:** React 19 + TypeScript + Tailwind CSS v4 + Vite 8 PWA (`src/`), Self-Hosted PHP 8.2/8.3 API (`php-api/`), Hostinger MariaDB (`inventory_ledger`, `orders`, `order_items`, `order_audit_logs`, `accounts`, `daily_beats`, `rep_location_logs`, `leads`, `shop_samples`, `invoices`, `party_payments`).  
**Security Rule:** Zero passwords, emails, phone numbers, or server credentials are stored in this reference document.

---

## 1. The 10 CRM Roles & Exact Permissions

| Role Key | Display Name | Visible Tabs | Allowed Actions | Restricted / Blocked From |
| :--- | :--- | :--- | :--- | :--- |
| `superadmin` | Super Admin | All 7 modules | Complete full read/write access across every module, create/edit all users including `superadmin`, role preview switcher. | None |
| `marketing_coordinator` | Marketing Coordinator | All 7 modules | Full operational read/write across Vitals, Field Sales, Leads & Bulk Import, Inventory & Dispatch, Delivery, **Billing & Accounts** (full write), Production, Catalog & Sample SKUs, Team Management (all non-`superadmin` roles), Rate Approvals, role preview. | Creating/modifying `superadmin` accounts. |
| `owner` | Chairman (Owner) | `Vitals`, `Field`, `Leads`, `Inventory`, `Delivery`, `Accounts` | Executive oversight: Live GPS Road Map, 5-KPI Vitals, Zone performance, Sample logs, **Sales Manager Accountability Scorecard & Rate Audit Log (Before vs. After ₹)**, **Review/Edit Delivery Order Rates & Approve Orders** (`Pending Approval` → `Approved`), plus Read-only Accounting, Inventory, Leads, Field. | Booking rep orders, warehouse dispatch/cancel, creating invoices, or verifying cash. |
| `admin` | Admin | `Vitals`, `Field`, `Leads`, `Inventory`, `Delivery`, `Accounts` | Same read-only monitoring oversight as Chairman (`owner`). | Operational writes. |
| `sales_manager` | Sales Manager | `Vitals`, `Inventory` (view + rate edit), `Delivery` (view/Excel + rate edit) | View Live GPS Map, EOD report, Sample logs + export; **Assign Daily Beat Zones & Targets**; **Review Remarks, Edit Order Rates (with mandatory reason), & Approve Orders** (`Pending Approval` → `Approved`). | **Blocked from:** `Field Sales & Orders` (cannot book rep orders/check-ins/samples), `B2B Leads & Surveys`, `Billing & Accounts`, marking `Dispatched`, `Delivered`, or `Cancelled`. |
| `sales_rep` | Field Sales Representative | `Field Sales & Orders` **only** | 7:45 AM office & 9:30 AM first-outlet photo check-ins; background GPS heartbeat; search/add shops (with live GPS); view today's Visits, Orders, **Today's Booking Value (₹)**, New Shops, Repeat %; book SKU orders (24+6 / 30+1 schemes); log single-piece shop samples; view paginated (10/page, newest first) own visit logs & copy WhatsApp receipts. | `B2B Leads & Surveys`, other reps' orders/data, `Vitals`, `Delivery`, `Inventory`, `Accounts`, `Factory`. |
| `accountant` | Accountant (Billing) | `Accounts`, `Delivery` (view/Excel + rate edit) | Create GST Tax Invoices (`CGST+SGST` / `IGST`), Estimates, Delivery Challans; convert CRM orders/estimates 1-click; edit party GSTIN/credit terms; export GST & Party Udhar `.xlsx`; record receipts/credit notes/opening dues; **Reconcile Cash (per collector) & UPI (with screenshot viewer)**; **Edit Order Rates & Approve** pending orders. | `Vitals`, `Field Sales`, `Leads`, `Inventory`, `Factory`, marking `Dispatched` / `Delivered`. |
| `dispatch` | Dispatch Person | `Delivery & Route Sheet` **only** | View today's booked orders (or query any specific date via date picker); inspect SKU items/outers (including `Pending Approval` packs for loading); download **Shop-Wise** & **Address-Wise** Excel sheets (with **Total Outers** & **Product-Wise Dispatch Packing Summary**); click **`Dispatch`** (`Pending` → `Dispatched`). | Clicking **`Delivered`**, collecting Cash/UPI, cancelling orders, editing rates, or accessing any other tab. |
| `delivery` | Delivery Person | `Delivery & Route Sheet` **only** | View today's booked orders (or pick a date); download Route Excel sheets; mark `Dispatched`; mark **`Delivered`** (locked until order rate is **`Approved`**); optionally log doorstep Cash/UPI/Cheque collection (+ optional **UPI screenshot upload**). | Cancelling orders, marking unapproved orders `Delivered`, editing rates, or viewing pricing/accounting/vitals. |
| `production` | Factory Supervisor | `Inventory & Dispatch`, `Factory, Pricing & Data` (production/raw material section) | Log finished goods batches & wastage (`IN_PRODUCTION`); update raw material balances; issue promotional samples (`SAMPLE_ISSUED`); mark pending orders `Dispatched` / `Cancelled`. | Editing product catalog/tier pricing, managing team users, `Vitals`, `Accounts`, `Field`, `Leads`. |

---

## 2. End-to-End Business & Data Flow

1. **Production & Ledger Stock (`inventory_ledger`)**
   - Stock is calculated purely via SQL `SUM(...) GROUP BY product_id`:
     - `Physical Stock = IN_PRODUCTION - OUT_DISPATCH - SAMPLE_ISSUED`
     - `Available Stock = Physical Stock - RESERVED_ORDER`
2. **Morning Attendance & Live GPS Tracking (`daily_beats` + `rep_location_logs`)**
   - `Sales Manager` / `Marketing Coordinator` / `Super Admin` sets each rep's Daily Beat zone and targets (Visits, Booked Orders, New Shops). Assignment user + timestamp are logged for Chairman accountability.
   - `Field Sales Rep` records 7:45 AM reporting check-in, 9:30 AM first storefront photo check-in (client-compressed JPEG saved on disk under `/uploads/photos/`), and sends throttled background GPS heartbeats plus exact fresh GPS on every visit, order, sample drop, and new shop added.
   - `Executive Vitals` renders OSRM road-snapped routes (`LiveRepMap`), filtering coarse indoor GPS drift while keeping real stop pins, directional arrows, Road Distance (`km`), and `New Shops` counts.
3. **Field Order Booking (`POST /api/orders`)**
   - Rep selects outlet + SKU + fragrance + outers + scheme (`24+6` or dynamic `30+1` where offered) and optional old-counter rate notes in **Remarks**.
   - Every new `Order Booked` entry starts as:
     - `dispatch_status = 'Pending'` (reserves stock via `RESERVED_ORDER`)
     - `approval_status = 'Pending Approval'`
     - `original_total_amount = total_amount` (locked snapshot of booked catalog value).
4. **Dispatch Packing & Warehouse Loading (`Delivery & Route Sheet`)**
   - **Delivery & Route Sheet** defaults to **Today (IST) orders only** (no clutter from old days) with a calendar picker to load any specific date on demand (`/api/delivery/orders?date=YYYY-MM-DD`).
   - Orders in `Pending Approval` remain visible with their SKU/outer quantities and a **Pending Approval lock badge**, so `Dispatch Person` / `Production` can load stock and mark **`Dispatched`** (`RESERVED_ORDER` reversed, `OUT_DISPATCH` recorded) without delay.
   - **Shop-Wise** and **Address-Wise** Excel downloads include:
     - Sheet 1: Total Outers & Total Order Amount (₹) row at the bottom.
     - Sheet 2: **`DISPATCH PACKING TOTALS (PRODUCT-WISE OUTERS)`** consolidating mixed quantities across shops per `SKU + Fragrance` (e.g., 1 + 5 = 6 Total Outers) + Grand Total.
5. **Rate Review, Mandatory Reason & Chairman Audit Trail (`PATCH /api/orders/:id` & `/approve`)**
   - Before Delivery can mark `Delivered` or collect money, **`Sales Manager`**, **`Accountant`**, **`Marketing Coordinator`**, or **`Super Admin`** reviews rep remarks (e.g. legacy fixed shop rates).
   - Adjusting any line rate or quantity **requires a Rate Change Reason note** (`>= 3` chars), recalculates `total_amount` + stock ledger, and saves `approval_status = 'Approved'`, `approved_by`, and `approved_at`.
   - Every approval, rate edit, or cancellation writes a permanent record in `order_audit_logs` (`before_total`, `after_total`, `before_summary`, `after_summary`, `reason`, `acted_by`).
   - **Chairman Oversight** on `Executive Vitals` shows a Sales Manager Accountability Scorecard (Beats Assigned, Approvals vs. Waiting, Avg Turnaround Minutes, Net Rate Variance ₹) plus a paginated `Before ₹` vs `After ₹` Audit Log table.
6. **Doorstep Delivery & Optional UPI Proof (`PATCH /api/orders/:id/dispatch`)**
   - Once `approval_status === 'Approved'`, `Delivery Person` marks the order **`Delivered`** and optionally enters Cash, UPI, or Cheque collected at the door (with optional compressed **UPI payment screenshot** saved to `/uploads/photos/`).
   - Collections enter `party_payments` as **`Pending Verification`**.
7. **Accountant Cash/UPI Tally & GST Billing (`Billing & Accounts`)**
   - `Accountant` / `Marketing Coordinator` / `Super Admin` sees **Cash Collection Tally** (grouped by Delivery Person / Collector) and **UPI Reconciliation Tally** side-by-side, previews uploaded UPI screenshots, and clicks **`Verify Cash`** / **`Verify UPI`** (or `Reject`).
   - Verified receipts automatically reduce Party Udhar balance (`Tax Invoiced + Opening Due - Verified Paid - Credit Notes`). Booked CRM orders convert in 1 click into GST **Tax Invoices**, **Estimates**, or **Delivery Challans** with A4/thermal print view and `.xlsx` GST / Party Udhar exports.
