# Bliss Premium Agarbatti CRM — User Guide

**Live Portal:** https://blisscrm.voxorbit.in  
**Timezone & Platform:** IST (`Asia/Kolkata`) · Installable Mobile & Desktop PWA · Self-Hosted MySQL (`u679710939_bliaa`)

---

## 1. Signing In & Installing the Mobile App

Bliss CRM uses self-hosted **Phone / Email + Password** authentication backed directly by the MySQL database (no Google login or external API dependencies).

1. Open `https://blisscrm.voxorbit.in` in Chrome or Safari.
2. Enter your assigned **Phone Number** (e.g., `7769033290`) or **Email** (e.g., `admin@blisscrm.in`).
3. Enter your **Password** and click **Sign In to Workspace**.
4. To install as a mobile app, tap **Install App** (Android/Chrome) or **Share → Add to Home Screen** (iPhone Safari).

> **Initial Default Password Notice:** All initial seeded accounts start with the temporary password `Bliss@2026`. Change passwords right after first login using the Key icon (`Change Your Password`) or from **Factory, Pricing & Team → Team & Roles**.

| Role | Phone Login | Email Login | Default Zone |
| --- | --- | --- | --- |
| **Owner (Chairman)** | `9999999991` | `owner@blisscrm.in` | All |
| **Marketing Coordinator** | `7769033290` | `admin@blisscrm.in` | All |
| **Sales Manager** | `9999999992` | `manager@blisscrm.in` | All |
| **Field Sales Representative** (Mr. Nagori Saiffuddin) | `9999999993` | `nagori@blisscrm.in` | Badnapur & Karmad |
| **Field Sales Representative** (Sales Rep 2 & 3) | `9999999994` / `9999999995` | `rep2@blisscrm.in` / `rep3@blisscrm.in` | Zone 2 / Zone 3 |
| **Factory Supervisor** | `9999999996` | `factory@blisscrm.in` | Factory |

![Team Sign In Screen](screenshots/01-sign-in-screen.png)

---

## 2. User Roles & Permissions Matrix

| Role | Modules Visible | Key Responsibilities |
| --- | --- | --- |
| **Owner (Chairman)** | Field Sales (View), Executive Vitals, B2B Leads (View), Inventory (View), Factory/Pricing/Team | Views live KPIs, EOD summary, beat attendance, stock levels, and **can add/manage Field Sales Representatives & team users** in Team & Roles. |
| **Marketing Coordinator** | All 5 Modules (Full Access) | Full admin access: updates 3-tier prices, assigns beats, progresses B2B leads, and adds/manages team members & password resets. |
| **Sales Manager** | Field Sales & Orders, Executive Vitals, B2B Leads & Surveys, Inventory & Dispatch | Assigns/approves daily beat plans, monitors field reps, updates B2B lead stages, and manages order dispatch & samples. |
| **Field Sales Representative** | Field Sales & Orders, B2B Leads & Surveys | Records 7:45 AM & 9:30 AM geo-fenced check-ins, books orders with auto-locked tier rates, onboards new shops, and logs leads & competitor surveys. |
| **Factory Supervisor** | Inventory & Dispatch, Factory, Pricing & Team | Logs daily manufacturing batches, updates raw material stock, issues samples, and marks orders dispatched. |

---

## 3. Field Sales & 3-Tier Order Booking

### A. Daily Field Targets & Geo-Fenced Check-Ins
- **Daily Field Targets:** Displays live IST counts for Shop Visits (`45` target), Orders Booked (`25` target), New Shops (`10` target), and Repeat Share (`>60%` target), plus live GPS coordinates.
- **7:45 AM Office Reporting Point:** Tap **Check In Now** to record morning briefing attendance with timestamp and GPS.
- **9:30 AM First Outlet + Storefront Photo:** Tap **Capture Check-In** and capture/select a storefront photo. Images are automatically compressed in the browser (`800px` max width, `70%` JPEG, `~80–120 KB`) for fast rural 4G uploads.

![Field Sales Targets and Beat Directory](screenshots/02-field-sales-orders.png)

### B. Shop Visit & 3-Tier Order Cart
1. Choose the **Sales Representative** and **Outlet / Party** (or tap a shop in the **Assigned Beat Directory**).
2. The customer's pricing tier (**Retailer**, **Wholesaler**, or **Distributor**) locks automatically on both client and server.
3. Choose **Visit Outcome** (`Order Booked`, `No Order`, `Shop Closed`, `Follow-up Needed`), **Payment Mode** (`Cash on Delivery`, `UPI / Instant Transfer`, `7-Day Credit`), and **Repeat Order** toggle.
4. Select **SKU**, **Fragrance**, and **Outers**, and tap **Add**. For **Latkan 20g (Regular & Premium)**, choose between `24+6 Free` and `30+1 Zipper` schemes.
5. Attach optional storefront photo and remarks, then tap **Submit Order**. Idempotency keys prevent duplicate orders on slow networks, stock is automatically reserved (`RESERVED_ORDER`), and instant **Copy WhatsApp Receipt** / **Send on WhatsApp** buttons appear.

![Order Line Items and Photo Attachment](screenshots/02b-field-order-cart.png)

### C. Onboarding a New Outlet (+ New Shop) & Mobile PWA View
Click **+ New Shop** to onboard a new Retailer, Wholesaler, or Distributor directly from the field with GPS coordinates attached.

![Onboard New Outlet Modal](screenshots/03-field-new-shop-modal.png)

![Mobile Field View](screenshots/13-mobile-field-view.png)

---

## 4. Executive Vitals, Beats & 7:00 PM EOD

- **Executive KPIs:** Today's Booking Value (₹), Daily Shop Visits, Order Conversions, and Repeat Order Percentage.
- **Field Rep Activity Comparison & CSV Export:** Compares visits vs booked orders per rep and lets you download a daily CSV report.
- **7:00 PM IST EOD Chairman Summary:** Ready-to-send report with **Copy EOD Report** and **Share on WhatsApp** buttons.
- **Daily Beat Plans & Attendance:** Assign daily beat zones and targets per rep, and inspect 7:45 AM / 9:30 AM check-in times and storefront photos.

![Executive Vitals Dashboard](screenshots/04-executive-vitals.png)

---

## 5. B2B Leads Pipeline & Competitor Surveys

- **Capture B2B Lead:** Record prospective distributors, wholesalers, and retailers with source tracking (`Field Survey`, `Meta Ad`, `WhatsApp`, `Website`, `IndiaMART`), follow-up date, and notes.
- **Pipeline Stages & Auto-Conversion:** Move leads through `New Lead → Contacted → Sample Sent → Negotiation → Converted / Lost`. Moving a lead to **Converted** automatically creates an Account in Field Sales.

![B2B Leads Pipeline](screenshots/05-b2b-leads-pipeline.png)

- **Competitor Survey Log:** Log competitor brands, pack sizes, prices, and trade schemes spotted in each zone.

![Competitor Survey Log](screenshots/06-competitor-surveys.png)

---

## 6. Finished Goods Inventory & Dispatch

- **Summary Cards:** Live Available Finished Goods, Reserved for Field Orders, and Low-Stock Reorder Alerts.
- **Warehouse Dispatch Queue:** Mark pending orders **Dispatched** (releases reservation and permanently deducts `OUT_DISPATCH`) or **Cancel** (returns reserved stock to available balance).
- **Inventory Matrix & Samples:** Per-SKU ledger totals (`In Production - Dispatched - Samples - Reserved = Available`) and `SAMPLE_ISSUED` logging.

![Inventory and Warehouse Dispatch](screenshots/07-inventory-dispatch.png)

---

## 7. Factory Production, Raw Materials & Pricing

- **Factory Batches:** Log daily manufacturing runs; automatically adds `IN_PRODUCTION` stock to Finished Goods Inventory.

![Factory Production Batches](screenshots/08-factory-batches.png)

- **Raw Materials:** Update raw material stock balances and monitor `Reorder Needed` alerts.

![Raw Materials Inventory](screenshots/09-raw-materials.png)

- **3-Tier Master Pricing (12 SKUs):** View all 12 SKUs and rates; **Marketing Coordinator** can edit and save tier rates inline.

![3-Tier Master Pricing](screenshots/10-master-pricing.png)

---

## 8. Adding Field Sales Representatives & Team Management

Under **Factory, Pricing & Team → Team & Roles**, both the **Owner (Chairman)** and **Marketing Coordinator** can add new **Field Sales Representatives** (or any role), edit roles/zones, and reset passwords:

1. Open **Factory, Pricing & Team** and click **Team & Roles**.
2. Fill in **Full Name**, **Mobile Number**, optional **Email**, choose **Field Sales Representative** in the Role dropdown, enter **Assigned Zone**, and set an **Initial Password** (min 6 characters).
3. Click **Add Team Member** — the new user can immediately log in using their mobile number or email and password.
4. To update an existing team member's role, zone, or reset their password, edit their row and click **Save**.

![Team Directory and Add Team Member Form](screenshots/11-team-and-roles.png)

---

## 9. Changing Passwords, Date Filter & Offline Mode

- **Change Password:** Tap the Key icon next to your profile name anytime to update your own password.
- **IST Date Picker & Refresh:** Switch dates in the header to review previous days' data.
- **Offline Mode:** Today's beat directory, products, and 3-tier prices stay cached in the browser for zero-signal rural zones.

![Change Password Modal](screenshots/12-change-password-modal.png)
