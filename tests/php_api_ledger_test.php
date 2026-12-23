<?php
/**
 * End-to-End PHP API & SQLite In-Memory Ledger Integration Test
 * Simulates the full Bliss CRM lifecycle:
 * Stock In -> Wholesaler MOQ / Retailer Booking -> SM Approval -> Dispatch ->
 * Delivery Cash Collection -> Post-Delivery Super Override (1->3 Outers + Extra Cash) ->
 * Driver Cash Batch Verify -> Invoice Math -> Post-Delivery Reversal Stock Recovery.
 */
declare(strict_types=1);

require_once dirname(__DIR__) . '/php-api/helpers.php';

function e2e_assert(bool $cond, string $msg): void
{
    if (!$cond) {
        fwrite(STDERR, "E2E FAIL: {$msg}\n");
        exit(1);
    }
}

$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

$pdo->exec("
CREATE TABLE users (id TEXT PRIMARY KEY, full_name TEXT, role TEXT);
CREATE TABLE accounts (id TEXT PRIMARY KEY, business_name TEXT, account_type TEXT);
CREATE TABLE products (id INTEGER PRIMARY KEY, product_name TEXT, scheme_label TEXT, min_stock_outers INTEGER);
CREATE TABLE product_prices (product_id INTEGER, tier TEXT, price_with_scheme REAL);
CREATE TABLE orders (
    id TEXT PRIMARY KEY, order_date TEXT, sales_rep_id TEXT, account_id TEXT,
    visit_outcome TEXT, total_amount REAL, original_total_amount REAL,
    dispatch_status TEXT, approval_status TEXT, remarks TEXT, rate_change_reason TEXT
);
CREATE TABLE order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT, product_id INTEGER,
    fragrance TEXT, qty_outers INTEGER, applied_rate REAL, line_total REAL
);
CREATE TABLE inventory_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, fragrance TEXT,
    movement_type TEXT, qty_outers INTEGER, reference_note TEXT
);
CREATE TABLE order_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT, action_type TEXT,
    before_total REAL, after_total REAL, reason TEXT, acted_by TEXT
);
CREATE TABLE party_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, payment_date TEXT, account_id TEXT,
    order_id TEXT, entry_type TEXT, payment_mode TEXT, amount REAL,
    notes TEXT, verification_status TEXT, collected_by TEXT, verified_by TEXT
);
");

// 1. Seed users, shops, SKUs & uniform 11.5% / 15.35% prices
$pdo->exec("INSERT INTO users VALUES ('u-rep','Sales Rep','sales_rep'),('u-mgr','Sales Manager','sales_manager'),('u-drv','Delivery Person','delivery'),('u-sup','Super Admin','superadmin')");
$pdo->exec("INSERT INTO accounts VALUES ('a-ret','Ambika Kirana','retailer'),('a-whl','Shree Wholesaler','wholesaler')");
$pdo->exec("INSERT INTO products VALUES (1,'Zipper 115g','1 Outer = 24+4',20),(13,'Mixed 20gm Latkan','Standard Outer',20)");

foreach ([1 => 840.0, 13 => 180.0] as $pid => $ret) {
    $rates = calculate_uniform_margin_rates($ret);
    foreach ($rates as $tier => $rate) {
        $pdo->prepare("INSERT INTO product_prices VALUES (?, ?, ?)")->execute([$pid, $tier, $rate]);
    }
}

$getStock = static function (PDO $pdo, int $pid): array {
    $r = $pdo->query("
        SELECT
            COALESCE(SUM(CASE WHEN movement_type='IN_PRODUCTION' THEN qty_outers ELSE 0 END),0) AS in_prod,
            COALESCE(SUM(CASE WHEN movement_type='RESERVED_ORDER' THEN qty_outers ELSE 0 END),0) AS reserved,
            COALESCE(SUM(CASE WHEN movement_type='OUT_DISPATCH' THEN qty_outers ELSE 0 END),0) AS dispatched,
            COALESCE(SUM(CASE WHEN movement_type='SAMPLE_ISSUED' THEN qty_outers ELSE 0 END),0) AS sampled
        FROM inventory_ledger WHERE product_id = {$pid}
    ")->fetch();
    return calculate_stock_metrics((int)$r['in_prod'], (int)$r['reserved'], (int)$r['dispatched'], (int)$r['sampled'], 20);
};

// Opening stock: 100 outers Zipper 115g
$pdo->exec("INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note) VALUES (1,'Lavender','IN_PRODUCTION',100,'Batch #1')");
$s0 = $getStock($pdo, 1);
e2e_assert($s0['physicalStock'] === 100 && $s0['availableStock'] === 100, 'opening stock = 100');

// 2. Verify Wholesaler MOQ checks against DB prices (743.40 * 6 = 4460.40 < 5000 trial; 7 * 743.40 = 5203.80 >= 5000 trial)
$whlRate = (float)$pdo->query("SELECT price_with_scheme FROM product_prices WHERE product_id=1 AND tier='wholesaler'")->fetchColumn();
e2e_assert($whlRate === 743.4, 'DB wholesaler margin stored accurately at 743.4');
$moq6 = evaluate_wholesaler_moq('wholesaler', 0, 6 * $whlRate);
$moq7 = evaluate_wholesaler_moq('wholesaler', 0, 7 * $whlRate);
e2e_assert($moq6['effectivePricingTier'] === 'retailer' && $moq7['effectivePricingTier'] === 'wholesaler', 'trial MOQ cutoff works');

// 3. Retailer books 1 Outer Zipper 115g on 2026-12-24 (Sankranti active: +6 Free)
$sk1 = calculate_sankranti_offer('retailer', '2026-12-24', [['product_name' => 'Zipper 115g', 'qty_outers' => 1]]);
e2e_assert($sk1['totalFreeLatkanPcs'] === 6, '1 outer Zipper 115g gets 6 free latkan pcs');
$pdo->exec("INSERT INTO orders VALUES ('ord-1','2026-12-24','u-rep','a-ret','Order Booked',840.0,840.0,'Pending','Pending Approval','[{$sk1['summaryLabel']}]',NULL)");
$pdo->exec("INSERT INTO order_items (order_id,product_id,fragrance,qty_outers,applied_rate,line_total) VALUES ('ord-1',1,'Lavender',1,840.0,840.0)");
$pdo->exec("INSERT INTO inventory_ledger (product_id,fragrance,movement_type,qty_outers,reference_note) VALUES (1,'Lavender','RESERVED_ORDER',1,'Order ord-1')");
$s1 = $getStock($pdo, 1);
e2e_assert($s1['physicalStock'] === 100 && $s1['availableStock'] === 99, 'booking reserves 1 outer (available 99)');

// 4. Sales Manager adjusts old counter rate 840 -> 800 & approves
$pdo->exec("UPDATE order_items SET applied_rate=800.0, line_total=800.0 WHERE order_id='ord-1'");
$pdo->exec("UPDATE orders SET total_amount=800.0, approval_status='Approved', rate_change_reason='Old regular shop rate' WHERE id='ord-1'");
$pdo->exec("INSERT INTO order_audit_logs (order_id,action_type,before_total,after_total,reason,acted_by) VALUES ('ord-1','RATES_EDITED_AND_APPROVED',840.0,800.0,'Old regular shop rate','u-mgr')");

// 5. Warehouse Dispatches -> RESERVED_ORDER -1, OUT_DISPATCH +1
$pdo->exec("UPDATE orders SET dispatch_status='Dispatched' WHERE id='ord-1'");
$pdo->exec("INSERT INTO inventory_ledger (product_id,fragrance,movement_type,qty_outers,reference_note) VALUES (1,'Lavender','RESERVED_ORDER',-1,'Dispatch release'),(1,'Lavender','OUT_DISPATCH',1,'Dispatched ord-1')");
$s2 = $getStock($pdo, 1);
e2e_assert($s2['physicalStock'] === 99 && $s2['availableStock'] === 99, 'dispatch deducts physical stock to 99');

// 6. Delivery collects cash for 1 outer (800) & marks Delivered
$pdo->exec("UPDATE orders SET dispatch_status='Delivered' WHERE id='ord-1'");
$pdo->exec("INSERT INTO party_payments (payment_date,account_id,order_id,entry_type,payment_mode,amount,notes,verification_status,collected_by) VALUES ('2026-12-24','a-ret','ord-1','PAYMENT','Cash',800.0,'Doorstep cash','Pending Verification','u-drv')");

// Batch verify driver cash handover (simulating verify-batch)
$pdo->exec("UPDATE party_payments SET verification_status='Verified', verified_by='u-sup' WHERE collected_by='u-drv' AND verification_status='Pending Verification'");
$verifiedCash = (float)$pdo->query("SELECT COALESCE(SUM(amount),0) FROM party_payments WHERE order_id='ord-1' AND verification_status='Verified'")->fetchColumn();
e2e_assert($verifiedCash === 800.0, 'batch verify marks doorstep 800 verified');

// 7. Post-Delivery Super Override: Shop actually took 3 Outers (3 * 800 = 2400) & handed extra 1600 Cash!
$pdo->exec("INSERT INTO inventory_ledger (product_id,fragrance,movement_type,qty_outers,reference_note) VALUES (1,'Lavender','OUT_DISPATCH',-1,'Post-delivery edit reversal'),(1,'Lavender','OUT_DISPATCH',3,'Post-delivery updated 3 outers')");
$pdo->exec("UPDATE order_items SET qty_outers=3, line_total=2400.0 WHERE order_id='ord-1'");
$sk3 = calculate_sankranti_offer('retailer', '2026-12-24', [['product_name' => 'Zipper 115g', 'qty_outers' => 3]]);
e2e_assert($sk3['totalFreeLatkanPcs'] === 24, 'override 1->3 updates Sankranti offer to +24 free latkan pcs');
$pdo->exec("UPDATE orders SET total_amount=2400.0, rate_change_reason='Shop took 3 outers at door' WHERE id='ord-1'");
$pdo->exec("INSERT INTO party_payments (payment_date,account_id,order_id,entry_type,payment_mode,amount,notes,verification_status,collected_by,verified_by) VALUES ('2026-12-24','a-ret','ord-1','PAYMENT','Cash',1600.0,'[Post-Delivery Override] Extra 2 outers cash','Verified','u-sup','u-sup')");
$pdo->exec("INSERT INTO order_audit_logs (order_id,action_type,before_total,after_total,reason,acted_by) VALUES ('ord-1','POST_DELIVERY_ADJUSTED',800.0,2400.0,'Shop took 3 outers at door','u-sup')");

$s3 = $getStock($pdo, 1);
e2e_assert($s3['physicalStock'] === 97 && $s3['availableStock'] === 97, 'post-delivery override leaves exact 97 stock (100 - 3)');
$totalOrderCash = (float)$pdo->query("SELECT COALESCE(SUM(amount),0) FROM party_payments WHERE order_id='ord-1' AND entry_type='PAYMENT' AND verification_status='Verified'")->fetchColumn();
e2e_assert($totalOrderCash === 2400.0, 'cash tally reconciles exact 2400 (800 + 1600)');

// 8. Non-GST & 5% GST Invoice math matches overridden order
$nonGst = calculate_invoice_totals([['itemName' => 'Zipper 115g', 'fragrance' => 'Lavender', 'qty' => 3, 'rate' => 800, 'gstPct' => 5]], 0, 0, 'NONE');
$withGst = calculate_invoice_totals([['itemName' => 'Zipper 115g', 'fragrance' => 'Lavender', 'qty' => 3, 'rate' => 800, 'gstPct' => 5]], 0, 0, 'CGST_SGST');
e2e_assert($nonGst['grandTotal'] === 2400.0 && $withGst['grandTotal'] === 2520.0, 'billing math matches 2400 Ex-GST / 2520 Incl-5% GST');

// 9. Post-Delivery Cancellation / Reversal restores full 3 outers back to 100
$pdo->exec("INSERT INTO inventory_ledger (product_id,fragrance,movement_type,qty_outers,reference_note) VALUES (1,'Lavender','OUT_DISPATCH',-3,'Reversed after delivery')");
$s4 = $getStock($pdo, 1);
e2e_assert($s4['physicalStock'] === 100 && $s4['availableStock'] === 100, 'post-delivery reversal restores stock to 100');

echo "PHP_E2E_LEDGER_TESTS_PASSED\n";
