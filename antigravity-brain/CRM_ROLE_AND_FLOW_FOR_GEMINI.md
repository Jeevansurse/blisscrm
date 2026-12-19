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
| `marketing_coordinator` | Marketing Coordinator | All 7 modules | Full operational read/write across Vitals, Field Sales (including **Digital / Office / Phone Orders from any location without GPS lock** & adding buyers remotely), Leads & Bulk Import, Inventory & Dispatch, Delivery, **Billing & Accounts** (full write), Production, Catalog & Sample SKUs, Team Management (all non-`superadmin` roles), Rate Approvals, role preview. | Creating/modifying `superadmin` accounts. |
| `owner` | Chairman (Owner) | `Vitals`, `Field`, `Leads`, `Inventory`, `Delivery`, `Accounts` | Executive oversight: Live GPS Road Map, 5-KPI Vitals, individual rep Daily Booking Target (`₹`) & achievement `%` (`₹X / ₹Y`), EOD & Rep-by-Rep achievement reports, **Total Invoices Today** & Generate/Convert Non-GST or 5% GST Bills from SM-approved orders, **Approve / Reject Cash & UPI Payment Collections** (`Verify Cash` / `Verify UPI`), **Sales Manager Accountability Scorecard & Rate Audit Log**, **Review/Edit Delivery Order Rates & Approve Orders** (`Pending Approval` → `Approved`), plus Read-only Inventory, Leads, Field. | Booking rep orders, warehouse dispatch/cancel, or changing company GST settings. |
| `admin` | Admin | `Vitals`, `Field`, `Leads`, `Inventory`, `Delivery`, `Accounts` | Same read-only monitoring oversight as Chairman (`owner`). | Operational writes. |
| `sales_manager` | Sales Manager | `Vitals`, `Inventory` (view + rate edit), `Delivery` (view/Excel + rate edit) | View Live GPS Map, EOD report, Sample logs + export; **Assign Daily Beat Zones & Custom Per-Rep Daily Booking Targets (default `₹18,450`)**; **Review Remarks, Edit Order Rates (with mandatory reason), & Approve Orders** (shows green `✓ Approved` checkmark once done). | **Blocked from:** `Field Sales & Orders` (cannot book rep orders/check-ins/samples), `B2B Leads & Surveys`, `Billing & Accounts`, marking `Dispatched`, `Delivered`, or `Cancelled`. |
| `sales_rep` | Field Sales Representative | `Field Sales & Orders` **only** | 7:45 AM office & 9:30 AM first-outlet photo check-ins; background GPS heartbeat; search/add shops (with live GPS); view today's Visits, Orders, **Today's Booking Value (₹)**, New Shops, Repeat %; book SKU orders (`1 Outer = 24+6` scheme); log single-piece shop samples; view paginated (10/page, newest first) own visit logs & copy WhatsApp receipts. | `B2B Leads & Surveys`, other reps' orders/data, `Vitals`, `Delivery`, `Inventory`, `Accounts`, `Factory`. |
| `accountant` | Accountant (Billing) | `Accounts`, `Delivery` (view/Excel + rate edit) | View **Total Invoices Today**, generate bills from SM-approved orders (**default Non-GST / Exclusive of GST**, toggle 5% CGST+SGST / IGST when needed), create Estimates/Delivery Challans, print enterprise FMCG A4 PDF bills (`A I Enterprises`), edit party GSTIN/credit terms, export `.xlsx`, record/reconcile Cash & UPI receipts, & **Edit/Approve** pending orders. | `Vitals`, `Field Sales`, `Leads`, `Inventory`, `Factory`, marking `Dispatched` / `Delivered`. |
| `dispatch` | Dispatch Person | `Delivery & Route Sheet` **only** | View today's booked orders (or query any date); inspect SKU items/outers; download **Shop-Wise** & **Address-Wise** Excel sheets (with **Total Outers** & **Product-Wise Dispatch Packing Summary**); click **`Dispatch`** ONLY after Sales Manager approves order (`Approval Pending by Sales Manager` lock blocks dispatch until approved). | Dispatching/delivering unapproved orders, clicking **`Delivered`**, collecting Cash/UPI, cancelling orders, editing rates, or accessing other tabs. |
| `delivery` | Delivery Person | `Delivery & Route Sheet` **only** | View today's booked orders (or pick a date); download Route Excel sheets; mark **`Dispatch`** & **`Delivered`** (strictly locked with `Approval Pending by Sales Manager` until rate-approved); log doorstep Cash/UPI/Cheque collection with **View A I Enterprises UPI QR Code** + optional **UPI screenshot upload**. | Dispatching or delivering unapproved orders, cancelling orders, editing rates, or viewing pricing/accounting/vitals. |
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
   - Rep selects outlet + SKU + fragrance + outers (`1 Outer = 24+6` scheme) and optional old-counter rate notes in **Remarks**.
   - **Location / Order Source Modes:** Reps punching an order from another area via phone select **`Phone Call Order (Other Area)`** (locks current duty GPS while suppressing false `Geo Mismatch` alerts & tagging `[Phone Call Order]`). **`Marketing Coordinator`** and **`Super Admin`** can punch **`Digital / Any Location (No GPS)`** or **`Phone Call Order`** from office/anywhere without GPS locks (credited to selected rep or **Office / Digital Desk**).
   - Every new `Order Booked` entry starts as:
     - `dispatch_status = 'Pending'` (reserves stock via `RESERVED_ORDER`)
     - `approval_status = 'Pending Approval'`
     - `original_total_amount = total_amount` (locked snapshot of booked catalog value).
4. **Dispatch Packing & Strict Approval Lock (`Delivery & Route Sheet`)**
   - **Delivery & Route Sheet** defaults to **Today (IST) orders only** with a calendar picker to load any specific date (`/api/delivery/orders?date=YYYY-MM-DD`).
   - Orders in `Pending Approval` remain visible for packing counts, but carry an **`Approval Pending by Sales Manager`** lock badge and strictly disable BOTH **`Dispatch`** and **`Delivered`** actions (enforced in UI & PHP API) until approved. Once approved, `Sales Manager` and team see a green **`✓ Approved`** tickmark.
   - **Shop-Wise** and **Address-Wise** Excel downloads include Sheet 1 (Total Outers + Total ₹ row) and Sheet 2 (**`DISPATCH PACKING TOTALS (PRODUCT-WISE OUTERS)`** consolidating mixed quantities across shops).
5. **Rate Review, Mandatory Reason & Chairman Audit Trail (`PATCH /api/orders/:id` & `/approve`)**
   - Before Dispatch or Delivery can proceed, **`Sales Manager`**, **`Accountant`**, **`Chairman (Owner)`**, **`Marketing Coordinator`**, or **`Super Admin`** reviews rep remarks and approves (`✓ Approved`).
   - Adjusting any line rate or quantity **requires a Rate Change Reason note** (`>= 3` chars), recalculates `total_amount` + stock ledger, and logs permanently in `order_audit_logs`.
   - **Chairman Oversight** on `Executive Vitals` shows custom per-rep Booking Targets (`₹18,450` default), achievement `%`, the EOD WhatsApp Target % lines (`Daily Booking Target` & `Team / Rep Achievement %`), the Sales Manager Accountability Scorecard, and the `Before ₹` vs `After ₹` Audit Log.
6. **Doorstep Delivery, UPI QR & Proof (`PATCH /api/orders/:id/dispatch`)**
   - Once `approval_status === 'Approved'`, `Delivery Person` marks `Dispatched` / **`Delivered`** and optionally enters Cash, UPI (with a built-in **`View A I Enterprises UPI QR Code`** popup + optional compressed UPI screenshot upload), or Cheque.
   - Collections enter `party_payments` as **`Pending Verification`**.
7. **Accountant Cash/UPI Tally & Enterprise FMCG Billing (`Billing & Accounts`)**
   - **`Accountant`**, **`Super Admin`**, **`Chairman (Owner)`**, and **`Marketing Coordinator`** can view **Total Invoices Today**, generate bills from SM-approved orders using exact approved amounts (**Non-GST / Exclusive of GST by default**), and optionally toggle **5% GST (HSN 33074100)**. Unapproved orders remain locked from billing.
   - **Print / Save PDF** prints **2 copies on a single A4 portrait sheet** (`CUSTOMER COPY` + dashed `------ CUT HERE ------` divider + `OFFICE COPY`) featuring `A I Enterprises / Bliss Premium Agarbatti`, logo, Chhatrapati Sambhajinagar State Code 27, `Order Ref`, `Booked By`, Total Outers + Grand Total in Words, UPI QR code, Receiver's & Authorised Signatory.
