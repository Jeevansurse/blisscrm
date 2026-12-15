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

// 5. Dynamic 30+1 scheme pricing
assert_same(190.0, compute_order_item_rate(190.0, '1 Outer = 24+6 OR 30+1 (125g Zipper)', '1 Outer = 24+6', 'retailer'), 'base rate');
assert_same(200.0, compute_order_item_rate(190.0, '1 Outer = 24+6 OR 30+1 (125g Zipper)', '1 Outer = 30+1 (Zipper Free)', 'retailer'), 'retailer +10 on 30+1');
assert_same(175.0, compute_order_item_rate(160.0, '1 Outer = 24+6 OR 30+1 (115g Zipper)', '1 Outer = 30+1 (Zipper Free)', 'distributor'), 'distributor +15 on 30+1');
assert_same(200.0, compute_order_item_rate(200.0, 'Standard Outer', '1 Outer = 30+1', 'retailer'), 'ignore alt rate if product scheme does not advertise 30+1');

// 6. RBAC permission helper checks
assert_same(true, is_role_allowed(['role' => 'superadmin'], ['superadmin', 'marketing_coordinator']), 'superadmin allowed');
assert_same(false, is_role_allowed(['role' => 'admin'], ['superadmin', 'marketing_coordinator']), 'admin blocked from write routes');
assert_same(false, is_role_allowed(['role' => 'owner'], ['superadmin', 'marketing_coordinator']), 'owner blocked from write routes');
assert_same(false, is_role_allowed(['role' => 'production'], ['superadmin', 'marketing_coordinator']), 'factory supervisor blocked from product/team/shop data mgmt');

// 7. Single-piece SKU sample eligibility
assert_same(true, is_single_piece_sample_product(['product_name' => 'Zipper 115g', 'scheme_label' => '1 Outer = 24+4', 'is_active' => 1]), 'single piece zipper allowed');
assert_same(false, is_single_piece_sample_product(['product_name' => 'MIX 20g OUTER', 'scheme_label' => 'Standard Outer', 'is_active' => 1]), 'outer pack excluded from single piece sampling');
assert_same(false, is_single_piece_sample_product(['product_name' => 'Mixed 115 gm Zipper', 'scheme_label' => 'Standard Outer', 'is_active' => 1]), 'mixed outer excluded');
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

echo "PHP_UNIT_TESTS_PASSED\n";
