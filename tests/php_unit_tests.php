<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/php-api/helpers.php';

function assert_same(mixed $expected, mixed $actual, string $label): void
{
    if ($expected !== $actual) {
        fwrite(STDERR, "FAIL [$label]: expected " . var_export($expected, true) . ", got " . var_export($actual, true) . "\n");
        exit(1);
    }
}

// 1. Phone normalization
assert_same('9876543210', normalize_indian_phone('+91 98765-43210'), 'strip +91 and hyphen');
assert_same('9876543210', normalize_indian_phone('09876543210'), 'strip leading zero');
assert_same('9876543210', normalize_indian_phone('98765 43210'), 'strip spaces');

// 2. GPS validation & zero rejection
assert_same(null, is_valid_gps_pair(0, 0), 'reject 0,0 coords');
assert_same(null, is_valid_gps_pair(null, 75.8), 'reject null lat');
assert_same(null, is_valid_gps_pair(95.0, 75.8), 'reject out of range lat');
$validGps = is_valid_gps_pair(19.8347, 75.8816);
assert_same(true, is_array($validGps) && abs($validGps[0] - 19.8347) < 0.0001, 'accept valid Jalna GPS');

// 3. Haversine distance & geo-mismatch boundary (300m)
assert_same(0, haversine_meters(19.8347, 75.8816, 19.8347, 75.8816), 'zero distance');
$dist = haversine_meters(19.8347, 75.8816, 19.8400, 75.8816);
assert_same(true, $dist > 300 && $dist < 700, 'approx ~590m geo distance');

// 4. Stock ledger balance math (IN_PRODUCTION, RESERVED_ORDER, OUT_DISPATCH, SAMPLE_ISSUED)
$stock = calculate_stock_metrics(100, 12, 30, 5, 60);
assert_same(65, $stock['physicalStock'], 'physicalStock = 100 - 30 - 5');
assert_same(53, $stock['availableStock'], 'availableStock = 65 - 12');
assert_same(true, $stock['isLowStock'], '53 < 60 triggers low stock');

// 4b. Post-dispatch cancel reversal restores physical + available stock
$afterCancel = calculate_stock_metrics(100, 12, 20, 5, 60);
assert_same(75, $afterCancel['physicalStock'], 'physicalStock recovers after -10 OUT_DISPATCH reversal');
assert_same(63, $afterCancel['availableStock'], 'availableStock = 63 >= 60');
assert_same(false, $afterCancel['isLowStock'], 'low stock clears after reversal');

// 5. Base tier scheme pricing (1 Outer = 24+6)
assert_same(190.0, compute_order_item_rate(190.0, '1 Outer = 24+6', '1 Outer = 24+6', 'retailer'), 'retailer base rate');
assert_same(170.0, compute_order_item_rate(170.0, '1 Outer = 24+6', '1 Outer = 24+6', 'wholesaler'), 'wholesaler base rate');
assert_same(160.0, compute_order_item_rate(160.0, '1 Outer = 24+6', '1 Outer = 24+6', 'distributor'), 'distributor base rate');
assert_same(200.0, compute_order_item_rate(200.0, 'Standard Outer', 'Standard Outer', 'retailer'), 'standard outer rate');

// 6. RBAC permission helper checks
assert_same(true, is_role_allowed(['role' => 'superadmin'], ['superadmin', 'marketing_coordinator']), 'superadmin allowed');
assert_same(false, is_role_allowed(['role' => 'admin'], ['superadmin', 'marketing_coordinator']), 'admin blocked from write routes');
assert_same(false, is_role_allowed(['role' => 'owner'], ['superadmin', 'marketing_coordinator']), 'owner blocked from write routes');
assert_same(false, is_role_allowed(['role' => 'production'], ['superadmin', 'marketing_coordinator']), 'factory supervisor blocked from product/team/shop data mgmt');

// 7. Single-piece SKU sample eligibility
assert_same(true, is_single_piece_sample_product(['product_name' => 'Zipper 100g', 'scheme_label' => '1 Outer = 24+4', 'is_active' => 1]), 'single piece zipper 100g allowed');
assert_same(false, is_single_piece_sample_product(['product_name' => 'Mixed 20gm Latkan', 'scheme_label' => 'Standard Outer', 'is_active' => 1]), 'outer pack excluded from single piece sampling');
assert_same(false, is_single_piece_sample_product(['product_name' => 'Mixed 100 gm Zipper', 'scheme_label' => 'Standard Outer', 'is_active' => 1]), 'mixed outer excluded');
assert_same(false, is_single_piece_sample_product(['product_name' => 'Latkan 20g (Regular)', 'scheme_label' => 'Standard', 'is_active' => 0]), 'inactive SKU excluded');

// 8. Accountant & Dispatch roles & GST / Estimate invoice calculation
assert_same(true, in_array('accountant', VALID_ROLES, true), 'accountant role registered');
assert_same(true, in_array('dispatch', VALID_ROLES, true), 'dispatch role registered');
$gstInv = calculate_invoice_totals([
    ['itemName' => 'Zipper 115g', 'fragrance' => 'Chandan', 'qty' => 10, 'rate' => 100, 'gstPct' => 5],
], 100.0, 50.0, 'CGST_SGST');
assert_same(1000.0, $gstInv['subtotal'], 'invoice subtotal');
assert_same(950.0, $gstInv['taxableAmount'], 'taxable amount');
assert_same(22.5, $gstInv['cgstAmount'], 'cgst half');
assert_same(22.5, $gstInv['sgstAmount'], 'sgst half');
assert_same(995.0, $gstInv['grandTotal'], 'grand total rounded');

$estInv = calculate_invoice_totals([
    ['itemName' => 'Latkan 20g', 'fragrance' => 'Rose', 'qty' => 2, 'rate' => 190, 'gstPct' => 5],
], 0.0, 0.0, 'NONE');
assert_same(0.0, $estInv['igstAmount'], 'non-gst tax 0');
assert_same(380.0, $estInv['grandTotal'], 'non-gst total');

// 9. Uniform 11.5% Wholesaler / 16% Distributor decimal margins
$margins840 = calculate_uniform_margin_rates(840.0);
assert_same(743.4, $margins840['wholesaler'], 'zipper 115g wholesaler 11.5%');
assert_same(705.6, $margins840['distributor'], 'zipper 115g distributor 16%');
$margins180 = calculate_uniform_margin_rates(180.0);
assert_same(159.3, $margins180['wholesaler'], 'latkan 20g wholesaler 11.5%');
assert_same(151.2, $margins180['distributor'], 'latkan 20g distributor 16%');

// 10. Wholesaler MOQ (Trial Rs.5,000 / Regular Rs.20,000 -> fallback to retailer)
$moqTrialFail = evaluate_wholesaler_moq('wholesaler', 0, 4900.0);
assert_same(false, $moqTrialFail['qualified'], 'trial below 5000 fails');
assert_same('retailer', $moqTrialFail['effectivePricingTier'], 'trial below 5000 falls back to retailer');
$moqTrialPass = evaluate_wholesaler_moq('wholesaler', 0, 5000.0);
assert_same(true, $moqTrialPass['qualified'], 'trial 5000 passes');
assert_same('wholesaler', $moqTrialPass['effectivePricingTier'], 'trial 5000 uses wholesaler');
$moqRegFail = evaluate_wholesaler_moq('wholesaler', 1, 19999.0);
assert_same(false, $moqRegFail['qualified'], 'regular below 20000 fails');
assert_same('retailer', $moqRegFail['effectivePricingTier'], 'regular below 20000 falls back to retailer');
$moqRegPass = evaluate_wholesaler_moq('wholesaler', 1, 20000.0);
assert_same(true, $moqRegPass['qualified'], 'regular 20000 passes');

// 11. Makar Sankranti Retailer Offer slabs & date/tier gates (100g Zipper + legacy 115g; 120g excluded)
$skZip = calculate_sankranti_offer('retailer', '2026-12-24', [
    ['product_name' => 'Zipper 100g', 'qty_outers' => 1],
    ['product_name' => 'Mixed 100 gm Zipper', 'qty_outers' => 1],
]);
assert_same(18, $skZip['totalFreeLatkanPcs'], '2 outers 100g -> 18 free latkan');
$skZip120 = calculate_sankranti_offer('retailer', '2026-12-24', [
    ['product_name' => 'Zipper 120g', 'qty_outers' => 4],
]);
assert_same(0, $skZip120['totalFreeLatkanPcs'], '120g Zipper excluded from Sankranti offer');
$skLat = calculate_sankranti_offer('retailer', '2026-12-24', [
    ['product_name' => 'Latkan 20g (Regular)', 'qty_outers' => 1],
    ['product_name' => 'Latkan 20g (Premium)', 'qty_outers' => 1],
    ['product_name' => 'Mixed 20gm Latkan', 'qty_outers' => 1],
]);
assert_same(12, $skLat['totalFreeLatkanPcs'], '3 outers 20g -> 12 free latkan (poster 2)');
$skExpired = calculate_sankranti_offer('retailer', '2027-01-15', [
    ['product_name' => 'Zipper 115g', 'qty_outers' => 4],
]);
assert_same(0, $skExpired['totalFreeLatkanPcs'], 'post cutoff yields 0');
$skWholesaler = calculate_sankranti_offer('wholesaler', '2026-12-24', [
    ['product_name' => 'Zipper 115g', 'qty_outers' => 4],
]);
assert_same(0, $skWholesaler['totalFreeLatkanPcs'], 'wholesaler excluded from retailer sankranti offer');

$skCustomDozen = calculate_sankranti_offer('retailer', '2026-12-24', [
    ['product_name' => 'Mixed 20 gm Latkan per dozen', 'qty_outers' => 6],
    ['product_name' => 'Mixed 115 gm Zippers Per Dozen', 'qty_outers' => 4],
    ['product_name' => 'Mixed 20gm Box', 'qty_outers' => 6],
]);
assert_same(0, $skCustomDozen['totalFreeLatkanPcs'], 'custom dozen/box SKUs get zero sankranti offer');

// 12. Route KM calculation with jitter filter
$km = compute_route_km([
    ['lat' => 19.876, 'lng' => 75.343, 'source' => 'checkin'],
    ['lat' => 19.87605, 'lng' => 75.34305, 'source' => 'heartbeat'],
    ['lat' => 19.900, 'lng' => 75.343, 'source' => 'order'],
]);
assert_same(true, $km > 2.0 && $km < 3.0, 'route km filters <30m jitter and sums real distance');

// 13. Order rep label formatting for Office/Digital Desk vs Field Sales Rep
assert_same('Mr. Nagori Saiffuddin', format_order_rep_label(['full_name' => 'Mr. Nagori Saiffuddin', 'role' => 'sales_rep']), 'sales_rep shows plain name');
assert_same('Office / Digital Desk (Marketing Coordinator)', format_order_rep_label(['full_name' => 'Super Admin', 'role' => 'superadmin']), 'superadmin shows Office / Digital Desk label masked as Marketing Coordinator');
assert_same('Office / Digital Desk (Coordinator)', format_order_rep_label(['full_name' => 'Coordinator', 'role' => 'marketing_coordinator']), 'marketing_coordinator shows Office / Digital Desk label');
assert_same('Unknown Rep', format_order_rep_label(null), 'null user falls back safely');

// 14. Super Admin global toggle disables Sankranti free bonus
$skDisabled = calculate_sankranti_offer('retailer', '2026-12-24', [
    ['product_name' => 'Zipper 115g', 'qty_outers' => 4],
    ['product_name' => 'Latkan 20g (Regular)', 'qty_outers' => 6],
], false);
assert_same(0, $skDisabled['totalFreeLatkanPcs'], 'global toggle OFF suppresses free latkan pcs');
assert_same('', $skDisabled['summaryLabel'], 'global toggle OFF leaves summaryLabel empty');

// 15. Invoice duplicate signature normalization (order-independent, case-insensitive fragrance)
$sigA = build_invoice_items_signature([
    ['productId' => 13, 'itemName' => 'Mixed 20gm Latkan', 'fragrance' => 'Mixed Assorted', 'qty' => 1, 'rate' => 180],
    ['productId' => 14, 'itemName' => 'Mixed 115 gm Zipper', 'fragrance' => 'Mixed Assorted', 'qty' => 2, 'rate' => 840],
]);
$sigB = build_invoice_items_signature([
    ['product_id' => 14, 'item_name' => 'Mixed 115 gm Zipper', 'fragrance' => ' mixed assorted ', 'qty' => 2, 'rate' => '840.00'],
    ['product_id' => 13, 'item_name' => 'Mixed 20gm Latkan', 'fragrance' => 'MIXED ASSORTED', 'qty' => 1, 'rate' => '180.0'],
]);
$sigC = build_invoice_items_signature([
    ['productId' => 13, 'itemName' => 'Mixed 20gm Latkan', 'fragrance' => 'Mixed Assorted', 'qty' => 2, 'rate' => 180],
    ['productId' => 14, 'itemName' => 'Mixed 115 gm Zipper', 'fragrance' => 'Mixed Assorted', 'qty' => 2, 'rate' => 840],
]);
assert_same($sigA, $sigB, 'identical SKU/qty/rate invoice signatures match regardless of item order or spacing');
assert_same(true, $sigA !== $sigC, 'different SKU quantity changes signature');

// 16. Inclusive 5% GST (CGST + SGST) reverse math & B2C/B2B segment helper
$inc100 = calculate_invoice_totals([
    ['itemName' => 'Test Item', 'fragrance' => 'Standard', 'qty' => 1, 'rate' => 100, 'gstPct' => 5],
], 0.0, 0.0, 'CGST_SGST_INCLUSIVE');
assert_same(95.24, $inc100['taxableAmount'], 'inclusive GST 100 taxableAmount = 95.24');
assert_same(2.38, $inc100['cgstAmount'], 'inclusive GST 100 cgstAmount = 2.38');
assert_same(2.38, $inc100['sgstAmount'], 'inclusive GST 100 sgstAmount = 2.38');
assert_same(100.0, $inc100['grandTotal'], 'inclusive GST 100 grandTotal = 100');

$inc180 = calculate_invoice_totals([
    ['itemName' => 'Mixed 20gm Latkan', 'fragrance' => 'Mixed Assorted', 'qty' => 1, 'rate' => 180, 'gstPct' => 5],
], 0.0, 0.0, 'CGST_SGST_INCLUSIVE');
assert_same(171.43, $inc180['taxableAmount'], 'inclusive GST 180 taxableAmount = 171.43');
assert_same(4.29, $inc180['cgstAmount'], 'inclusive GST 180 cgstAmount = 4.29');
assert_same(4.28, $inc180['sgstAmount'], 'inclusive GST 180 sgstAmount = 4.28');
assert_same(180.0, $inc180['grandTotal'], 'inclusive GST 180 grandTotal = 180');

assert_same('B2C', account_segment('retailer'), 'retailer maps to B2C');
assert_same('B2B', account_segment('wholesaler'), 'wholesaler maps to B2B');
assert_same('B2B', account_segment('distributor'), 'distributor maps to B2B');

echo "PHP_UNIT_TESTS_PASSED\n";
