<?php
/**
 * Automated unit & regression smoke tests for Bliss CRM domain helpers.
 * Run: php tests/php_smoke_test.php
 */
declare(strict_types=1);

require_once __DIR__ . '/../php-api/helpers.php';

$passed = 0;
$failed = 0;

function assert_true(bool $cond, string $label): void
{
    global $passed, $failed;
    if ($cond) {
        $passed++;
    } else {
        $failed++;
        fwrite(STDERR, "FAIL: {$label}\n");
    }
}

function assert_eq(mixed $expected, mixed $actual, string $label): void
{
    global $passed, $failed;
    if ($expected === $actual) {
        $passed++;
    } else {
        $failed++;
        fwrite(STDERR, "FAIL: {$label} | expected=" . var_export($expected, true) . " actual=" . var_export($actual, true) . "\n");
    }
}

// 1. Stock ledger math
$stock = calculate_stock_metrics(100, 15, 30, 5, 20);
assert_eq(65, $stock['physicalStock'], 'Stock physical = IN_PRODUCTION - OUT_DISPATCH - SAMPLE_ISSUED');
assert_eq(50, $stock['availableStock'], 'Stock available = physical - reserved');
assert_eq(false, $stock['isLowStock'], 'Stock above minStock');

// 2. Reverse 5% GST (CGST_SGST_INCLUSIVE)
$invInc = calculate_invoice_totals([
    ['productId' => 3, 'itemName' => 'Latkan 20g', 'qty' => 1, 'rate' => 180, 'gstPct' => 5],
], 0.0, 0.0, 'CGST_SGST_INCLUSIVE');
assert_eq(180.0, $invInc['grandTotal'], 'Inclusive 5% GST preserves Rs.180 grand total');
assert_eq(171.43, $invInc['taxableAmount'], 'Inclusive 5% taxable = 180 / 1.05 = 171.43');
assert_eq(4.29, $invInc['cgstAmount'], 'Inclusive CGST 2.5%');
assert_eq(4.28, $invInc['sgstAmount'], 'Inclusive SGST 2.5%');
assert_eq(0.0, $invInc['igstAmount'], 'Inclusive intra-state IGST = 0');

// 3. Inclusive IGST (Inter-state)
$invIgstInc = calculate_invoice_totals([
    ['productId' => 3, 'itemName' => 'Latkan 20g', 'qty' => 1, 'rate' => 180, 'gstPct' => 5],
], 0.0, 0.0, 'IGST_INCLUSIVE');
assert_eq(180.0, $invIgstInc['grandTotal'], 'IGST inclusive preserves Rs.180 total');
assert_eq(0.0, $invIgstInc['cgstAmount'], 'IGST inclusive CGST = 0');
assert_eq(8.57, $invIgstInc['igstAmount'], 'IGST inclusive full 5% tax');

// 4. Wholesaler MOQ & uniform margins
$trialFail = evaluate_wholesaler_moq('wholesaler', 0, 4900.0);
assert_eq(false, $trialFail['qualified'], 'Wholesaler 1st order < 5000 fails MOQ');
assert_eq('retailer', $trialFail['effectivePricingTier'], 'Falls back to retailer rate');
$regPass = evaluate_wholesaler_moq('wholesaler', 1, 20000.0);
assert_eq(true, $regPass['qualified'], 'Wholesaler subsequent order >= 20000 qualifies');
$margins = calculate_uniform_margin_rates(180.0);
assert_eq(159.3, $margins['wholesaler'], '11.5% wholesaler margin on 180 = 159.3');
assert_eq(151.2, $margins['distributor'], '16% distributor margin on 180 = 151.2');
$marginsZipper = calculate_uniform_margin_rates(840.0);
assert_eq(743.4, $marginsZipper['wholesaler'], '11.5% wholesaler margin on 840 = 743.4');
assert_eq(705.6, $marginsZipper['distributor'], '16% distributor margin on 840 = 705.6');

// 5. GSTIN & State code validation
assert_true(is_valid_gstin('27ALLPL1666M1ZJ'), 'AI Enterprises GSTIN valid');
assert_true(!is_valid_gstin('INVALIDGSTIN'), 'Bad GSTIN rejected');
assert_eq('27', extract_gstin_state_code('27ALLPL1666M1ZJ'), 'State code 27 extracted');

// 6. Maps coordinate parser & SSRF allowlist
$c1 = extract_coords_from_text('19.8762, 75.3433');
assert_eq([19.8762, 75.3433], $c1, 'Raw lat,lng extracted');
$c2 = extract_coords_from_text('https://www.google.com/maps/place/Test/@19.8511,75.3122,17z/data=!3d19.8515!4d75.3129');
assert_eq([19.8515, 75.3129], $c2, 'Google Maps !3d!4d pin prioritizes exact pin');
assert_eq(false, is_allowed_maps_host('127.0.0.1'), 'SSRF localhost blocked');
assert_eq(true, is_allowed_maps_host('maps.app.goo.gl'), 'Short Google Maps host allowed');
assert_eq(null, resolve_google_maps_coords('http://169.254.169.254/latest/meta-data'), 'Metadata SSRF URL blocked');

// 7. CSV sanitization
assert_eq("'=CMD()", sanitize_csv_cell('=CMD()'), 'CSV formula prefix neutralized');
assert_eq('Normal Shop', sanitize_csv_cell('Normal Shop'), 'Normal CSV value preserved');

// 8. RBAC & Doc constants
assert_true(in_array('marketing_manager', VALID_ROLES, true), 'marketing_manager role active');
assert_true(in_array('marketing_manager_2', VALID_ROLES, true), 'marketing_manager_2 role active');
assert_true(is_marketing_manager_role('marketing_manager'), 'marketing_manager helper true');
assert_true(is_marketing_manager_role('marketing_manager_2'), 'marketing_manager_2 helper true');
assert_true(can_view_marketing_manager_locations('owner'), 'Owner/Chairman can view MM locations');
assert_true(can_view_marketing_manager_locations('superadmin'), 'Superadmin can view MM locations');
assert_true(!can_view_marketing_manager_locations('sales_manager'), 'Sales manager cannot view MM locations');
assert_true(!can_view_marketing_manager_locations('marketing_manager'), 'Marketing manager cannot view own/MM map route');
assert_true(!can_view_marketing_manager_locations('marketing_manager_2'), 'Marketing manager 2 cannot view own/MM map route');
assert_true(in_array('CREDIT_NOTE', VALID_DOC_TYPES, true), 'CREDIT_NOTE doc type active');
assert_true(in_array('IGST_INCLUSIVE', VALID_TAX_MODES, true), 'IGST_INCLUSIVE tax mode active');

// 9. Superadmin display masking
assert_eq('Marketing Coordinator', format_public_actor_name(['full_name' => 'Super Admin', 'role' => 'superadmin']), 'Super Admin name masked for frontend viewers');
assert_eq('Office / Digital Desk (Marketing Coordinator)', format_order_rep_label(['full_name' => 'Super Admin', 'role' => 'superadmin']), 'Super Admin order desk masked as Marketing Coordinator');
assert_eq('Mr. Nagori Saiffuddin', format_order_rep_label(['full_name' => 'Mr. Nagori Saiffuddin', 'role' => 'sales_rep']), 'Sales rep name preserved');

// 10. New Year B2C / B2B Tax Invoice series (effective 2027-01-01) & per-order offer override
$testSettings = [
    'invoice_prefix' => 'INV-',
    'b2c_invoice_prefix' => 'AIEB2C',
    'b2b_invoice_prefix' => 'AIEB2B',
    'estimate_prefix' => 'EST-',
    'challan_prefix' => 'DC-',
    'credit_note_prefix' => 'CN-',
    'next_invoice_seq' => 19,
    'next_b2c_invoice_seq' => 1,
    'next_b2b_invoice_seq' => 4,
    'b2c_b2b_series_start_date' => '2027-01-01',
    'next_estimate_seq' => 2,
    'next_challan_seq' => 3,
    'next_credit_note_seq' => 5,
];
$decBill = resolve_invoice_series_target('TAX_INVOICE', '2026-12-31', $testSettings, 'retailer', '');
assert_eq('INV-0019', $decBill['docNumber'], 'Pre-2027 tax invoice preserves INV- series');
$janB2c = resolve_invoice_series_target('TAX_INVOICE', '2027-01-01', $testSettings, 'retailer', '');
assert_eq('AIEB2C0001', $janB2c['docNumber'], '2027-01-01 retailer invoice uses AIEB2C0001');
assert_eq('next_b2c_invoice_seq', $janB2c['seqCol'], 'B2C increments next_b2c_invoice_seq');
$janB2bTier = resolve_invoice_series_target('TAX_INVOICE', '2027-01-01', $testSettings, 'wholesaler', '');
assert_eq('AIEB2B0004', $janB2bTier['docNumber'], '2027-01-01 wholesaler invoice uses AIEB2B series');
$janB2bGstin = resolve_invoice_series_target('TAX_INVOICE', '2027-01-01', $testSettings, 'retailer', '27ALLPL1666M1ZJ');
assert_eq('AIEB2B0004', $janB2bGstin['docNumber'], '2027-01-01 GSTIN buyer uses AIEB2B series');
assert_eq(false, resolve_order_sankranti_enabled(0, true), 'Per-order Force OFF overrides global ON');
assert_eq(true, resolve_order_sankranti_enabled(1, false), 'Per-order Force ON overrides global OFF');
assert_eq(true, resolve_order_sankranti_enabled(null, true), 'Per-order Auto inherits global ON');

echo "Bliss CRM PHP Smoke Tests: {$passed} passed, {$failed} failed.\n";
exit($failed > 0 ? 1 : 0);
