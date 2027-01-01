<?php
/**
 * Pure domain helpers for Bliss Premium Agarbatti CRM.
 * Safe to include in both the HTTP API router and CLI unit tests.
 */
declare(strict_types=1);

const VALID_ROLES = ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'sales_rep', 'production', 'dispatch', 'delivery', 'accountant'];

function is_marketing_manager_role(?string $role): bool
{
    return in_array((string)$role, ['marketing_manager', 'marketing_manager_2'], true);
}

function can_view_marketing_manager_locations(?string $role): bool
{
    return in_array((string)$role, ['superadmin', 'owner', 'admin', 'marketing_coordinator'], true);
}
const VALID_DOC_TYPES = ['TAX_INVOICE', 'ESTIMATE', 'CHALLAN', 'CREDIT_NOTE'];
const VALID_TAX_MODES = ['CGST_SGST_INCLUSIVE', 'IGST_INCLUSIVE', 'CGST_SGST', 'IGST', 'NONE'];
const VALID_PAYMENT_ENTRY_TYPES = ['PAYMENT', 'CREDIT_NOTE', 'OPENING_DUE'];
const VALID_PAYMENT_MODES = ['Cash', 'UPI', 'NEFT/IMPS', 'Cheque', 'Credit Note', 'Adjustment'];
const VALID_OUTCOMES = ['Order Booked', 'No Order', 'Shop Closed', 'Follow-up Needed'];
const VALID_TIERS = ['retailer', 'wholesaler', 'distributor'];
const VALID_STAGES = ['New Lead', 'Contacted', 'Sample Sent', 'Negotiation', 'Converted', 'Lost'];
const VALID_DISPATCH = ['Pending', 'Dispatched', 'Delivered', 'Rescheduled', 'Cancelled'];
const VALID_MOVEMENTS = ['IN_PRODUCTION', 'RESERVED_ORDER', 'OUT_DISPATCH', 'SAMPLE_ISSUED'];
const DATE_RE = '/^\d{4}-\d{2}-\d{2}$/';
const UUID_RE = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i';
const SAFE_JPEG_DATA_URL_RE = '/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/';

function is_role_allowed(array $user, array $allowedRoles): bool
{
    return in_array((string)($user['role'] ?? ''), $allowedRoles, true);
}

function normalize_indian_phone(string $raw): string
{
    $digits = preg_replace('/\D+/', '', $raw) ?? '';
    if (strlen($digits) === 11 && str_starts_with($digits, '0')) {
        return substr($digits, 1);
    }
    if (strlen($digits) >= 12 && str_starts_with($digits, '91')) {
        return substr($digits, -10);
    }
    if (strlen($digits) > 10) {
        return substr($digits, -10);
    }
    return $digits;
}

function is_valid_gps_pair(mixed $latVal, mixed $lngVal): ?array
{
    $lat = is_numeric($latVal) ? (float)$latVal : null;
    $lng = is_numeric($lngVal) ? (float)$lngVal : null;
    if (
        $lat === null ||
        $lng === null ||
        !is_finite($lat) ||
        !is_finite($lng) ||
        $lat < -90.0 ||
        $lat > 90.0 ||
        $lng < -180.0 ||
        $lng > 180.0 ||
        ($lat == 0.0 && $lng == 0.0)
    ) {
        return null;
    }
    return [$lat, $lng];
}

function haversine_meters(float $lat1, float $lng1, float $lat2, float $lng2): int
{
    $r = 6371000.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLng = deg2rad($lng2 - $lng1);
    $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
    return (int)round(2 * $r * atan2(sqrt($a), sqrt(1 - $a)));
}

function calculate_stock_metrics(
    int $inProduction,
    int $reserved,
    int $dispatched,
    int $sampleIssued,
    int $minStock
): array {
    $physicalStock = $inProduction - $dispatched - $sampleIssued;
    $availableStock = $physicalStock - $reserved;
    return [
        'inProduction' => $inProduction,
        'reserved' => $reserved,
        'dispatched' => $dispatched,
        'sampleIssued' => $sampleIssued,
        'physicalStock' => $physicalStock,
        'availableStock' => $availableStock,
        'isLowStock' => $availableStock < $minStock,
    ];
}

function compute_order_item_rate(
    float $baseRate,
    ?string $defaultScheme = null,
    ?string $schemeApplied = null,
    string $tier = 'retailer'
): float {
    return $baseRate;
}

/**
 * Returns true for individual single-piece SKUs eligible for shop-by-shop sampling
 * (excludes outer-only / mixed combo packs such as MIX 20g OUTER).
 */
function is_single_piece_sample_product(array $product): bool
{
    if (isset($product['is_active']) && !(bool)$product['is_active']) {
        return false;
    }
    if (isset($product['isActive']) && !(bool)$product['isActive']) {
        return false;
    }
    $name = strtolower(trim((string)($product['product_name'] ?? $product['productName'] ?? '')));
    $scheme = strtolower(trim((string)($product['scheme_label'] ?? $product['schemeLabel'] ?? '')));
    if ($name === '') {
        return false;
    }
    if (str_contains($scheme, 'standard outer')) {
        return false;
    }
    if (preg_match('/\bouter\b/i', $name) === 1 || str_starts_with($name, 'mixed ')) {
        return false;
    }
    return true;
}

/**
 * Computes GST/Non-GST invoice totals with pro-rata discount and whole-rupee round-off.
 */
function calculate_invoice_totals(
    array $items,
    float $discountAmount,
    float $freightCharge,
    string $taxMode
): array {
    $subtotal = 0.0;
    $normalized = [];
    foreach ($items as $it) {
        $qty = max(1, (int)($it['qty'] ?? 1));
        $rate = max(0.0, (float)($it['rate'] ?? 0));
        $gstPct = ($taxMode === 'NONE') ? 0.0 : max(0.0, min(28.0, (float)($it['gstPct'] ?? 5.0)));
        $rawLine = round($qty * $rate, 2);
        $subtotal = round($subtotal + $rawLine, 2);
        $normalized[] = [
            'productId' => isset($it['productId']) && $it['productId'] ? (int)$it['productId'] : null,
            'itemName' => trim((string)($it['itemName'] ?? 'Item')) ?: 'Item',
            'hsnCode' => trim((string)($it['hsnCode'] ?? '33074100')) ?: '33074100',
            'fragrance' => trim((string)($it['fragrance'] ?? 'Standard')) ?: 'Standard',
            'qty' => $qty,
            'unitLabel' => trim((string)($it['unitLabel'] ?? 'Outer')) ?: 'Outer',
            'rate' => round($rate, 2),
            'schemeApplied' => isset($it['schemeApplied']) && $it['schemeApplied'] !== null ? trim((string)$it['schemeApplied']) : null,
            'gstPct' => $gstPct,
            'rawLine' => $rawLine,
        ];
    }

    $discount = max(0.0, min($subtotal, round($discountAmount, 2)));
    $freight = max(0.0, round($freightCharge, 2));
    $ratio = ($subtotal > 0.0) ? max(0.0, ($subtotal - $discount) / $subtotal) : 1.0;

    $totalTax = 0.0;
    $taxableLinesSum = 0.0;
    $computedLines = [];
    $isInclusiveMode = in_array($taxMode, ['CGST_SGST_INCLUSIVE', 'IGST_INCLUSIVE'], true);
    foreach ($normalized as $line) {
        $adjustedRaw = round($line['rawLine'] * $ratio, 2);
        if ($isInclusiveMode) {
            $taxableVal = round($adjustedRaw / (1.0 + ($line['gstPct'] / 100.0)), 2);
            $taxAmt = round($adjustedRaw - $taxableVal, 2);
            $lineTotal = $adjustedRaw;
        } else {
            $taxableVal = $adjustedRaw;
            $taxAmt = ($taxMode === 'NONE') ? 0.0 : round($taxableVal * ($line['gstPct'] / 100.0), 2);
            $lineTotal = round($taxableVal + $taxAmt, 2);
        }
        $taxableLinesSum = round($taxableLinesSum + $taxableVal, 2);
        $totalTax = round($totalTax + $taxAmt, 2);
        $computedLines[] = [
            'productId' => $line['productId'],
            'itemName' => $line['itemName'],
            'hsnCode' => $line['hsnCode'],
            'fragrance' => $line['fragrance'],
            'qty' => $line['qty'],
            'unitLabel' => $line['unitLabel'],
            'rate' => $line['rate'],
            'schemeApplied' => $line['schemeApplied'],
            'gstPct' => $line['gstPct'],
            'taxableValue' => $taxableVal,
            'taxAmount' => $taxAmt,
            'lineTotal' => $lineTotal,
        ];
    }

    if ($isInclusiveMode) {
        $freightTaxable = $freight > 0.0 ? round($freight / 1.05, 2) : 0.0;
        $freightTax = $freight > 0.0 ? round($freight - $freightTaxable, 2) : 0.0;
        $taxableAmount = round($taxableLinesSum + $freightTaxable, 2);
        $totalTax = round($totalTax + $freightTax, 2);
        if ($taxMode === 'IGST_INCLUSIVE') {
            $cgstAmount = 0.0;
            $sgstAmount = 0.0;
            $igstAmount = $totalTax;
        } else {
            $cgstAmount = round($totalTax / 2.0, 2);
            $sgstAmount = round($totalTax - $cgstAmount, 2);
            $igstAmount = 0.0;
        }
    } else {
        $taxableAmount = round(max(0.0, $subtotal - $discount) + $freight, 2);
        $cgstAmount = ($taxMode === 'CGST_SGST') ? round($totalTax / 2.0, 2) : 0.0;
        $sgstAmount = ($taxMode === 'CGST_SGST') ? round($totalTax - $cgstAmount, 2) : 0.0;
        $igstAmount = ($taxMode === 'IGST') ? $totalTax : 0.0;
    }
    $rawGrand = round($taxableAmount + $cgstAmount + $sgstAmount + $igstAmount, 2);
    $roundedGrand = round($rawGrand, 0);
    $roundOff = round($roundedGrand - $rawGrand, 2);

    return [
        'items' => $computedLines,
        'subtotal' => $subtotal,
        'discountAmount' => $discount,
        'freightCharge' => $freight,
        'taxableAmount' => $taxableAmount,
        'cgstAmount' => $cgstAmount,
        'sgstAmount' => $sgstAmount,
        'igstAmount' => $igstAmount,
        'roundOff' => $roundOff,
        'grandTotal' => $roundedGrand,
    ];
}

const WHOLESALER_TRIAL_MOQ = 5000.0;
const WHOLESALER_REGULAR_MOQ = 20000.0;
const WHOLESALER_MARGIN_PCT = 11.5;
const DISTRIBUTOR_MARGIN_PCT = 16.0;
const NEW_INVOICE_SERIES_START_DATE = '2027-01-01';
const SANKRANTI_OFFER_START = '2026-12-06';
const SANKRANTI_OFFER_END = '2027-01-14';

/**
 * Computes exact 1-decimal Wholesaler (11.5% off) & Distributor (16% off) rates from Excl-GST Retailer rate.
 */
function calculate_uniform_margin_rates(float $retailerRate): array
{
    $safe = max(0.0, round($retailerRate, 2));
    return [
        'retailer' => $safe,
        'wholesaler' => round($safe * (1.0 - WHOLESALER_MARGIN_PCT / 100.0), 1),
        'distributor' => round($safe * (1.0 - DISTRIBUTOR_MARGIN_PCT / 100.0), 1),
    ];
}

function evaluate_wholesaler_moq(string $accountTier, int $bookedOrderCount, float $wholesalerSubtotal): array
{
    $safeSub = round(max(0.0, $wholesalerSubtotal), 2);
    if ($accountTier !== 'wholesaler') {
        return [
            'isWholesaler' => false,
            'isTrialOrder' => false,
            'moqRequired' => 0.0,
            'wholesalerSubtotal' => $safeSub,
            'qualified' => true,
            'effectivePricingTier' => $accountTier,
            'shortfall' => 0.0,
        ];
    }
    $isTrial = $bookedOrderCount <= 0;
    $moqRequired = $isTrial ? WHOLESALER_TRIAL_MOQ : WHOLESALER_REGULAR_MOQ;
    $qualified = ($safeSub + 0.0001) >= $moqRequired;
    return [
        'isWholesaler' => true,
        'isTrialOrder' => $isTrial,
        'moqRequired' => $moqRequired,
        'wholesalerSubtotal' => $safeSub,
        'qualified' => $qualified,
        'effectivePricingTier' => $qualified ? 'wholesaler' : 'retailer',
        'shortfall' => $qualified ? 0.0 : round($moqRequired - $safeSub, 2),
    ];
}

function classify_sankranti_product(?string $productName): ?string
{
    $n = strtolower((string)preg_replace('/\s+/', ' ', trim((string)$productName)));
    if ($n === '') {
        return null;
    }
    if (in_array($n, ['zipper 100g', 'mixed 100 gm zipper', 'zipper 115g', 'mixed 115 gm zipper'], true)) {
        return 'zipper_115g';
    }
    if (in_array($n, ['latkan 20g (regular)', 'latkan 20g (premium)', 'mixed 20gm latkan', 'mix 20g outer'], true)) {
        return 'latkan_20g';
    }
    return null;
}

function calculate_zipper_115g_free_latkan(int $outers): int
{
    $q = max(0, $outers);
    if ($q <= 0) {
        return 0;
    }
    $fourBlocks = intdiv($q, 4);
    $rem = $q % 4;
    $remFree = 0;
    if ($rem === 1) {
        $remFree = 6;
    } elseif ($rem === 2) {
        $remFree = 18;
    } elseif ($rem === 3) {
        $remFree = 24;
    }
    return $fourBlocks * 40 + $remFree;
}

function calculate_latkan_20g_free_latkan(int $outers): int
{
    $q = max(0, $outers);
    if ($q <= 0) {
        return 0;
    }
    $sixBlocks = intdiv($q, 6);
    $rem = $q % 6;
    $remFree = 0;
    if ($rem >= 3) {
        $remFree = 12;
    } elseif ($rem >= 1) {
        $remFree = 6;
    }
    return $sixBlocks * 18 + $remFree;
}

function calculate_sankranti_offer(string $accountTier, ?string $orderDate, array $items, bool $offerEnabled = true): array
{
    $dateStr = $orderDate ? substr((string)$orderDate, 0, 10) : '';
    $isActiveDate = $offerEnabled && ($dateStr >= SANKRANTI_OFFER_START && $dateStr <= SANKRANTI_OFFER_END);
    $isEligibleTier = ($accountTier === 'retailer');
    $zipper115gOuters = 0;
    $latkan20gOuters = 0;

    if ($offerEnabled && $isActiveDate && $isEligibleTier) {
        foreach ($items as $item) {
            $qty = max(0, (int)($item['qtyOuters'] ?? ($item['qty_outers'] ?? 0)));
            if ($qty <= 0) {
                continue;
            }
            $range = classify_sankranti_product($item['productName'] ?? ($item['product_name'] ?? ''));
            if ($range === 'zipper_115g') {
                $zipper115gOuters += $qty;
            } elseif ($range === 'latkan_20g') {
                $latkan20gOuters += $qty;
            }
        }
    }

    $zipper115gFree = calculate_zipper_115g_free_latkan($zipper115gOuters);
    $latkan20gFree = calculate_latkan_20g_free_latkan($latkan20gOuters);
    $totalFree = $zipper115gFree + $latkan20gFree;

    $parts = [];
    if ($zipper115gFree > 0) {
        $parts[] = "{$zipper115gOuters}x 100g Zipper -> {$zipper115gFree} Free";
    }
    if ($latkan20gFree > 0) {
        $parts[] = "{$latkan20gOuters}x 20g Latkan/Mix -> {$latkan20gFree} Free";
    }

    return [
        'isActiveDate' => $isActiveDate,
        'isEligibleTier' => $isEligibleTier,
        'zipper115gOuters' => $zipper115gOuters,
        'zipper115gFreePcs' => $zipper115gFree,
        'latkan20gOuters' => $latkan20gOuters,
        'latkan20gFreePcs' => $latkan20gFree,
        'totalFreeLatkanPcs' => $totalFree,
        'summaryLabel' => $totalFree > 0
            ? "Sankranti Offer: +{$totalFree} FREE Latkan Pcs (" . implode(' + ', $parts) . ')'
            : '',
    ];
}

/**
 * Checks whether any Sankranti-eligible item in a Retailer order has been discounted below catalog Retailer rate.
 */
function order_has_discounted_sankranti_items(PDO $pdo, array $validatedItems): bool
{
    $rows = $pdo->query("SELECT product_id, price_with_scheme FROM product_prices WHERE tier = 'retailer'")->fetchAll();
    $retailerRates = [];
    foreach ($rows as $r) {
        $retailerRates[(int)$r['product_id']] = (float)$r['price_with_scheme'];
    }
    foreach ($validatedItems as $it) {
        $range = classify_sankranti_product($it['product_name'] ?? ($it['productName'] ?? ''));
        if ($range === null) {
            continue;
        }
        $pid = (int)($it['product_id'] ?? ($it['productId'] ?? 0));
        $stdRate = $retailerRates[$pid] ?? 0.0;
        $applied = (float)($it['applied_rate'] ?? ($it['appliedRate'] ?? 0.0));
        if ($stdRate > 0.0 && $applied < $stdRate - 0.01) {
            return true;
        }
    }
    return false;
}

/**
 * Enforces the same-day cumulative slab cap per Retailer shop so splitting 3x or 6x 20g Latkan
 * (or 4x 115g Zipper) into multiple 1-Outer bills on the same day cannot farm extra free Latkan pieces.
 */
function calculate_sankranti_same_day_offer(
    PDO $pdo,
    string $accountId,
    string $accountTier,
    ?string $orderDate,
    array $validatedItems,
    bool $offerEnabled,
    ?string $excludeOrderId = null
): array {
    $currentOnly = calculate_sankranti_offer($accountTier, $orderDate, $validatedItems, $offerEnabled);
    if (
        !$offerEnabled ||
        $accountTier !== 'retailer' ||
        !$currentOnly['isActiveDate'] ||
        !$orderDate ||
        ($currentOnly['zipper115gOuters'] === 0 && $currentOnly['latkan20gOuters'] === 0)
    ) {
        return $currentOnly + ['splitCapApplied' => false];
    }

    $dateStr = substr((string)$orderDate, 0, 10);
    $sql = "SELECT o.id, o.apply_sankranti_offer
            FROM orders o
            WHERE o.account_id = :aid
              AND o.order_date = :odate
              AND o.visit_outcome = 'Order Booked'
              AND o.dispatch_status != 'Cancelled'";
    $params = [':aid' => $accountId, ':odate' => $dateStr];
    if ($excludeOrderId !== null) {
        $sql .= ' AND o.id != :exid';
        $params[':exid'] = $excludeOrderId;
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $priorOrders = $stmt->fetchAll();
    if (count($priorOrders) === 0) {
        return $currentOnly + ['splitCapApplied' => false];
    }

    $globalEn = is_sankranti_offer_enabled_globally($pdo);
    $eligiblePriorIds = [];
    foreach ($priorOrders as $po) {
        if (resolve_order_sankranti_enabled($po['apply_sankranti_offer'] ?? null, $globalEn)) {
            $eligiblePriorIds[] = (string)$po['id'];
        }
    }
    if (count($eligiblePriorIds) === 0) {
        return $currentOnly + ['splitCapApplied' => false];
    }

    $ph = implode(',', array_fill(0, count($eligiblePriorIds), '?'));
    $itStmt = $pdo->prepare(
        "SELECT oi.qty_outers, p.product_name
         FROM order_items oi
         INNER JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id IN ($ph)"
    );
    $itStmt->execute($eligiblePriorIds);
    $priorZ = 0;
    $priorL = 0;
    foreach ($itStmt->fetchAll() as $pit) {
        $qty = max(0, (int)$pit['qty_outers']);
        $rng = classify_sankranti_product((string)$pit['product_name']);
        if ($rng === 'zipper_115g') {
            $priorZ += $qty;
        } elseif ($rng === 'latkan_20g') {
            $priorL += $qty;
        }
    }
    if ($priorZ === 0 && $priorL === 0) {
        return $currentOnly + ['splitCapApplied' => false];
    }

    $priorZFree = calculate_zipper_115g_free_latkan($priorZ);
    $priorLFree = calculate_latkan_20g_free_latkan($priorL);
    $combZFree = calculate_zipper_115g_free_latkan($priorZ + $currentOnly['zipper115gOuters']);
    $combLFree = calculate_latkan_20g_free_latkan($priorL + $currentOnly['latkan20gOuters']);

    $netZFree = max(0, $combZFree - $priorZFree);
    $netLFree = max(0, $combLFree - $priorLFree);
    $netTotal = $netZFree + $netLFree;
    $splitCapApplied = ($netZFree !== $currentOnly['zipper115gFreePcs']) || ($netLFree !== $currentOnly['latkan20gFreePcs']);

    $parts = [];
    if ($netZFree > 0) {
        $parts[] = "{$currentOnly['zipper115gOuters']}x 100g Zipper -> {$netZFree} Free";
    }
    if ($netLFree > 0) {
        $parts[] = "{$currentOnly['latkan20gOuters']}x 20g Latkan/Mix -> {$netLFree} Free";
    }

    $label = '';
    if ($netTotal > 0) {
        $label = "Sankranti Offer: +{$netTotal} FREE Latkan Pcs (" . implode(' + ', $parts) . ')' . ($splitCapApplied ? ' [Same-Day Shop Cap]' : '');
    }

    return [
        'isActiveDate' => $currentOnly['isActiveDate'],
        'isEligibleTier' => $currentOnly['isEligibleTier'],
        'zipper115gOuters' => $currentOnly['zipper115gOuters'],
        'zipper115gFreePcs' => $netZFree,
        'latkan20gOuters' => $currentOnly['latkan20gOuters'],
        'latkan20gFreePcs' => $netLFree,
        'totalFreeLatkanPcs' => $netTotal,
        'splitCapApplied' => $splitCapApplied,
        'summaryLabel' => $label,
    ];
}

function ensure_field_feedbacks_table(PDO $pdo): void
{
    static $ensured = false;
    if ($ensured) {
        return;
    }
    $ensured = true;
    try {
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS field_feedbacks (
              id CHAR(36) PRIMARY KEY,
              feedback_date DATE NOT NULL,
              submitted_by CHAR(36) NOT NULL,
              account_id CHAR(36) NULL,
              zone_name VARCHAR(120) NULL,
              category VARCHAR(80) NOT NULL,
              other_specify VARCHAR(191) NULL,
              review_text TEXT NOT NULL,
              photo_urls JSON NULL,
              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              INDEX idx_field_feedbacks_date (feedback_date),
              INDEX idx_field_feedbacks_user (submitted_by)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    } catch (Throwable $e) {
        // Ignore if table already exists or lacks DDL permission
    }
}

function ensure_rep_beat_shops_table(PDO $pdo): void
{
    static $ensured = false;
    if ($ensured) {
        return;
    }
    $ensured = true;
    try {
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS rep_beat_shops (
              id BIGINT AUTO_INCREMENT PRIMARY KEY,
              beat_date DATE NOT NULL,
              sales_rep_id CHAR(36) NOT NULL,
              sort_order INT NOT NULL DEFAULT 1,
              shop_name VARCHAR(191) NOT NULL,
              phone VARCHAR(64) NULL,
              zone_name VARCHAR(120) NULL,
              account_tier VARCHAR(32) NULL,
              notes VARCHAR(255) NULL,
              matched_account_id CHAR(36) NULL,
              assigned_by CHAR(36) NULL,
              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              INDEX idx_rbs_rep_date (sales_rep_id, beat_date)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    } catch (Throwable $e) {
        // Ignore if table already exists or lacks DDL permission
    }
}

function append_unique_remark_tag(string $remarks, string $prefix, string $tag): string
{
    $clean = trim($remarks);
    $escaped = preg_quote($prefix, '/');
    $clean = trim((string)preg_replace('/\[' . $escaped . '[^\]]*\]/', '', $clean));
    if ($tag === '') {
        return trim((string)preg_replace('/\s{2,}/', ' ', $clean));
    }
    return trim(($clean !== '' ? $clean . ' ' : '') . '[' . $tag . ']');
}

/**
 * Computes route distance (km) from chronological lat/lng waypoints while filtering GPS jitter & coarse jumps.
 * @param array<int, array{lat: float, lng: float, source?: string}> $points
 */
function compute_route_km(array $points): float
{
    $totalKm = 0.0;
    $prevLat = null;
    $prevLng = null;
    foreach ($points as $pt) {
        $lat = isset($pt['lat']) ? (float)$pt['lat'] : 0.0;
        $lng = isset($pt['lng']) ? (float)$pt['lng'] : 0.0;
        if (!is_valid_gps_pair($lat, $lng)) {
            continue;
        }
        if ($prevLat !== null && $prevLng !== null) {
            $distKm = haversine_meters($prevLat, $prevLng, $lat, $lng) / 1000.0;
            $src = (string)($pt['source'] ?? 'heartbeat');
            if ($src === 'heartbeat' && $distKm < 0.03) {
                continue;
            }
            if ($src === 'heartbeat' && $distKm > 40.0) {
                continue;
            }
            if ($distKm < 80.0) {
                $totalKm += $distKm;
            }
        }
        $prevLat = $lat;
        $prevLng = $lng;
    }
    return round($totalKm, 1);
}

function format_public_actor_name(?array $userRow, string $fallback = 'Team Member'): string
{
    if (!$userRow) {
        return $fallback;
    }
    $role = (string)($userRow['role'] ?? '');
    $name = trim((string)($userRow['full_name'] ?? ''));
    if ($role === 'superadmin' || strcasecmp($name, 'Super Admin') === 0) {
        return 'Marketing Coordinator';
    }
    return $name !== '' ? $name : $fallback;
}

function format_order_rep_label(?array $userRow): string
{
    if (!$userRow) {
        return 'Unknown Rep';
    }
    $name = trim((string)($userRow['full_name'] ?? ''));
    if ($name === '') {
        return 'Unknown Rep';
    }
    $role = (string)($userRow['role'] ?? 'sales_rep');
    if ($role === 'superadmin' || strcasecmp($name, 'Super Admin') === 0) {
        return 'Office / Digital Desk (Marketing Coordinator)';
    }
    if ($role !== 'sales_rep') {
        return "Office / Digital Desk ({$name})";
    }
    return $name;
}

function is_sankranti_offer_enabled_globally(PDO $pdo): bool
{
    try {
        $stmt = $pdo->query('SELECT sankranti_offer_enabled FROM billing_settings WHERE id = 1 LIMIT 1');
        $val = $stmt->fetchColumn();
        if ($val === false || $val === null) {
            return true;
        }
        return (bool)(int)$val;
    } catch (Throwable $e) {
        return true;
    }
}

/**
 * Rebuilds an active linked TAX_INVOICE's lines and totals from overridden order items inside an active transaction.
 */
function sync_active_tax_invoice_for_order(PDO $pdo, array $invRow, array $validatedItems, array $productNamesMap): string
{
    $invId = (string)$invRow['id'];
    $taxMode = (string)($invRow['tax_mode'] ?? 'NONE');
    $setRow = $pdo->query('SELECT default_hsn, default_gst_pct FROM billing_settings WHERE id = 1 LIMIT 1')->fetch();
    $defHsn = $setRow && !empty($setRow['default_hsn']) ? (string)$setRow['default_hsn'] : '33074100';
    $defGst = $taxMode === 'NONE' ? 0.0 : ($setRow ? (float)$setRow['default_gst_pct'] : 5.0);

    $oldItStmt = $pdo->prepare('SELECT product_id, hsn_code, gst_pct FROM invoice_items WHERE invoice_id = :iid');
    $oldItStmt->execute([':iid' => $invId]);
    $oldMeta = [];
    foreach ($oldItStmt->fetchAll() as $row) {
        if ($row['product_id'] !== null) {
            $oldMeta[(int)$row['product_id']] = [
                'hsn' => (string)$row['hsn_code'],
                'gst' => (float)$row['gst_pct'],
            ];
        }
    }

    $rawItems = [];
    foreach ($validatedItems as $oi) {
        $pid = (int)$oi['product_id'];
        $meta = $oldMeta[$pid] ?? null;
        $rawItems[] = [
            'productId' => $pid,
            'itemName' => $productNamesMap[$pid] ?? ("SKU #$pid"),
            'hsnCode' => $meta && $meta['hsn'] !== '' ? $meta['hsn'] : $defHsn,
            'fragrance' => (string)$oi['fragrance'],
            'qty' => (int)$oi['qty_outers'],
            'unitLabel' => 'Outer',
            'rate' => (float)$oi['applied_rate'],
            'schemeApplied' => $oi['scheme_applied'],
            'gstPct' => $taxMode === 'NONE' ? 0.0 : ($meta ? $meta['gst'] : $defGst),
        ];
    }

    $totals = calculate_invoice_totals(
        $rawItems,
        (float)($invRow['discount_amount'] ?? 0.0),
        (float)($invRow['freight_charge'] ?? 0.0),
        $taxMode
    );

    $pdo->prepare(
        'UPDATE invoices
         SET subtotal = :sub,
             taxable_amount = :taxable,
             cgst_amount = :cgst,
             sgst_amount = :sgst,
             igst_amount = :igst,
             round_off = :rnd,
             grand_total = :grand
         WHERE id = :id'
    )->execute([
        ':sub' => number_format($totals['subtotal'], 2, '.', ''),
        ':taxable' => number_format($totals['taxableAmount'], 2, '.', ''),
        ':cgst' => number_format($totals['cgstAmount'], 2, '.', ''),
        ':sgst' => number_format($totals['sgstAmount'], 2, '.', ''),
        ':igst' => number_format($totals['igstAmount'], 2, '.', ''),
        ':rnd' => number_format($totals['roundOff'], 2, '.', ''),
        ':grand' => number_format($totals['grandTotal'], 2, '.', ''),
        ':id' => $invId,
    ]);

    $pdo->prepare('DELETE FROM invoice_items WHERE invoice_id = :iid')->execute([':iid' => $invId]);
    $insItem = $pdo->prepare(
        'INSERT INTO invoice_items
         (invoice_id, product_id, item_name, hsn_code, fragrance, qty, unit_label, rate, scheme_applied, gst_pct, taxable_value, tax_amount, line_total)
         VALUES
         (:iid, :pid, :name, :hsn, :frag, :qty, :unit, :rate, :scheme, :gst, :tval, :tamt, :ltot)'
    );
    foreach ($totals['items'] as $it) {
        $insItem->execute([
            ':iid' => $invId,
            ':pid' => $it['productId'],
            ':name' => substr($it['itemName'], 0, 191),
            ':hsn' => substr($it['hsnCode'], 0, 32),
            ':frag' => substr($it['fragrance'], 0, 120),
            ':qty' => $it['qty'],
            ':unit' => substr($it['unitLabel'], 0, 24),
            ':rate' => number_format($it['rate'], 2, '.', ''),
            ':scheme' => $it['schemeApplied'] !== null ? substr($it['schemeApplied'], 0, 191) : null,
            ':gst' => number_format($it['gstPct'], 2, '.', ''),
            ':tval' => number_format($it['taxableValue'], 2, '.', ''),
            ':tamt' => number_format($it['taxAmount'], 2, '.', ''),
            ':ltot' => number_format($it['lineTotal'], 2, '.', ''),
        ]);
    }

    return (string)$invRow['doc_number'];
}

/**
 * Builds a deterministic fingerprint for invoice line items (SKU/Name + Fragrance + Qty + Rate)
 * so exact duplicate bills for the same party and grand total can be rejected reliably.
 */
function build_invoice_items_signature(array $items): string
{
    $parts = [];
    foreach ($items as $it) {
        $pid = $it['productId'] ?? ($it['product_id'] ?? null);
        $name = strtolower(trim((string)($it['itemName'] ?? ($it['item_name'] ?? ''))));
        $skuKey = ($pid !== null && (int)$pid > 0) ? ('pid:' . (int)$pid) : ('name:' . $name);
        $frag = strtolower(trim((string)($it['fragrance'] ?? 'standard')));
        $qty = max(1, (int)($it['qty'] ?? 1));
        $rate = number_format((float)($it['rate'] ?? 0.0), 2, '.', '');
        $parts[] = "{$skuKey}|{$frag}|{$qty}|{$rate}";
    }
    sort($parts, SORT_STRING);
    return implode(';;', $parts);
}

function account_segment(?string $tier): string
{
    $t = strtolower(trim((string)$tier));
    return ($t === 'wholesaler' || $t === 'distributor') ? 'B2B' : 'B2C';
}

function format_account_application_row(array $app, array $userMap): array
{
    $reqUser = $userMap[(string)$app['requested_by']] ?? null;
    $revUser = !empty($app['reviewed_by']) ? ($userMap[(string)$app['reviewed_by']] ?? null) : null;
    return [
        'id' => (string)$app['id'],
        'businessName' => (string)$app['business_name'],
        'contactPerson' => $app['contact_person'] !== null ? (string)$app['contact_person'] : null,
        'phone' => (string)$app['phone'],
        'requestedTier' => (string)$app['requested_tier'],
        'segment' => account_segment((string)$app['requested_tier']),
        'zone' => (string)$app['zone'],
        'address' => $app['address'] !== null ? (string)$app['address'] : null,
        'gstin' => isset($app['gstin']) && $app['gstin'] !== null ? (string)$app['gstin'] : null,
        'potentialTier' => $app['potential_tier'] !== null ? (string)$app['potential_tier'] : 'High',
        'latitude' => $app['latitude'] !== null ? (float)$app['latitude'] : null,
        'longitude' => $app['longitude'] !== null ? (float)$app['longitude'] : null,
        'remarks' => $app['remarks'] !== null ? (string)$app['remarks'] : null,
        'status' => (string)$app['status'],
        'requestedBy' => (string)$app['requested_by'],
        'requestedByName' => format_public_actor_name($reqUser, 'Field Rep'),
        'reviewedByName' => $revUser ? format_public_actor_name($revUser) : null,
        'reviewNotes' => $app['review_notes'] !== null ? (string)$app['review_notes'] : null,
        'createdAccountId' => $app['created_account_id'] !== null ? (string)$app['created_account_id'] : null,
        'createdAt' => iso_ist((string)$app['created_at']) ?? '',
        'reviewedAt' => iso_ist($app['reviewed_at'] ?? null),
    ];
}

function is_valid_gstin(string $gstin): bool
{
    $clean = strtoupper(trim($gstin));
    return preg_match('/^(0[1-9]|[1-2][0-9]|3[0-8])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $clean) === 1;
}

function extract_gstin_state_code(?string $gstin): string
{
    $clean = strtoupper(trim((string)$gstin));
    if (preg_match('/^(0[1-9]|[1-2][0-9]|3[0-8])/', $clean, $m)) {
        return $m[1];
    }
    return '27';
}

function sanitize_csv_cell(mixed $val): string
{
    $s = (string)$val;
    if ($s !== '' && preg_match('/^[=+\-@\t\r]/', $s)) {
        return "'" . $s;
    }
    return $s;
}

function is_allowed_maps_host(string $host): bool
{
    $h = strtolower(trim($host));
    return in_array($h, [
        'maps.app.goo.gl',
        'goo.gl',
        'maps.google.com',
        'maps.google.co.in',
        'www.google.com',
        'www.google.co.in',
        'google.com',
    ], true);
}

function extract_coords_from_text(string $raw): ?array
{
    $text = trim($raw);
    if ($text === '') {
        return null;
    }
    $decoded = urldecode($text);
    // 1. Direct "lat, lng"
    if (preg_match('/^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*$/', $decoded, $m)) {
        return is_valid_gps_pair($m[1], $m[2]);
    }
    // 2. Google Maps !3dLAT!4dLNG pin coords (most accurate exact pin!)
    if (preg_match('/!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/', $decoded, $m)) {
        return is_valid_gps_pair($m[1], $m[2]);
    }
    // 3. @LAT,LNG in path
    if (preg_match('/@(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/', $decoded, $m)) {
        return is_valid_gps_pair($m[1], $m[2]);
    }
    // 4. ?q=LAT,LNG or ?ll=LAT,LNG or ?query=LAT,LNG or center=LAT,LNG
    if (preg_match('/[?&](?:q|ll|query|center|daddr|saddr)=(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/', $decoded, $m)) {
        return is_valid_gps_pair($m[1], $m[2]);
    }
    return null;
}

/**
 * Resolves raw coordinates or Google Maps share links (including maps.app.goo.gl)
 * using a strict host allowlist to prevent SSRF.
 * @return array{lat: float, lng: float, source: string}|null
 */
function resolve_google_maps_coords(string $raw): ?array
{
    $trimmed = trim($raw);
    if ($trimmed === '') {
        return null;
    }
    $direct = extract_coords_from_text($trimmed);
    if ($direct !== null) {
        $isUrl = str_starts_with(strtolower($trimmed), 'http://') || str_starts_with(strtolower($trimmed), 'https://');
        return [
            'lat' => $direct[0],
            'lng' => $direct[1],
            'source' => $isUrl ? 'map_link' : 'manual_coords',
        ];
    }

    if (!preg_match('#^https?://#i', $trimmed)) {
        return null;
    }
    $parts = parse_url($trimmed);
    if (!$parts || empty($parts['host']) || !is_allowed_maps_host((string)$parts['host'])) {
        return null;
    }
    if (!function_exists('curl_init')) {
        return null;
    }

    $currentUrl = $trimmed;
    for ($hop = 0; $hop < 4; $hop++) {
        $p = parse_url($currentUrl);
        if (!$p || empty($p['host']) || !is_allowed_maps_host((string)$p['host'])) {
            return null;
        }
        $ch = curl_init($currentUrl);
        if (!$ch) {
            return null;
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_TIMEOUT => 4,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; BlissCRM-MapResolver/1.0)',
        ]);
        $resp = curl_exec($ch);
        $hdrSize = (int)curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if (!is_string($resp) || $resp === '') {
            return null;
        }

        $headersRaw = substr($resp, 0, $hdrSize);
        $bodyRaw = substr($resp, $hdrSize);

        if ($status >= 300 && $status < 400 && preg_match('/^Location:\s*(.+)$/im', $headersRaw, $lm)) {
            $nextUrl = trim($lm[1]);
            $hit = extract_coords_from_text($nextUrl);
            if ($hit !== null) {
                return ['lat' => $hit[0], 'lng' => $hit[1], 'source' => 'map_link'];
            }
            $currentUrl = $nextUrl;
            continue;
        }

        // Inspect resolved body for !3d...!4d..., @lat,lng, or staticmap center=lat,lng
        $hitBody = extract_coords_from_text($bodyRaw);
        if ($hitBody !== null) {
            return ['lat' => $hitBody[0], 'lng' => $hitBody[1], 'source' => 'map_link'];
        }
        break;
    }
    return null;
}

function resolve_order_sankranti_enabled(mixed $orderOverride, bool $globalEnabled): bool
{
    if ($orderOverride === null || $orderOverride === '') {
        return $globalEnabled;
    }
    if (is_bool($orderOverride)) {
        return $orderOverride;
    }
    return (int)$orderOverride === 1;
}

function ensure_orders_offer_column(PDO $pdo): void
{
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;
    try {
        $col = $pdo->query("SHOW COLUMNS FROM orders LIKE 'apply_sankranti_offer'")->fetch();
        if (!$col) {
            $pdo->exec('ALTER TABLE orders ADD COLUMN apply_sankranti_offer TINYINT(1) NULL DEFAULT NULL AFTER delivery_return_reason');
        }
    } catch (Throwable $e) {
        // Ignore if database already has column or lacks DDL privileges
    }
}

function ensure_users_avatar_column(PDO $pdo): void
{
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;
    try {
        $col = $pdo->query("SHOW COLUMNS FROM users LIKE 'avatar_url'")->fetch();
        if (!$col) {
            $pdo->exec('ALTER TABLE users ADD COLUMN avatar_url VARCHAR(255) NULL DEFAULT NULL AFTER assigned_zone');
        }
    } catch (Throwable $e) {
        // Ignore if database already has column or lacks DDL privileges
    }
}

function remove_user_avatar_file(?string $avatarUrl): void
{
    if (!$avatarUrl || !is_string($avatarUrl)) {
        return;
    }
    if (!preg_match('#^/uploads/avatars/(avatar_[A-Za-z0-9_.-]+\.jpg)$#', $avatarUrl, $m)) {
        return;
    }
    $path = dirname(__DIR__) . '/uploads/avatars/' . $m[1];
    if (is_file($path)) {
        @unlink($path);
    }
}

function save_user_avatar(string $userId, mixed $dataUrl): string
{
    if (!is_string($dataUrl) || trim($dataUrl) === '') {
        json_response(400, ['error' => 'Avatar image payload is required.']);
    }
    if (strlen($dataUrl) > 220000) {
        json_response(400, ['error' => 'Compressed profile photo exceeds maximum allowed size (150KB).']);
    }
    if (!preg_match(SAFE_JPEG_DATA_URL_RE, $dataUrl)) {
        json_response(400, ['error' => 'Profile photo must be a valid JPEG image.']);
    }
    $commaPos = strpos($dataUrl, ',');
    $rawB64 = $commaPos !== false ? substr($dataUrl, $commaPos + 1) : '';
    $binary = base64_decode($rawB64, true);
    if ($binary === false || strlen($binary) < 16) {
        json_response(400, ['error' => 'Could not decode profile photo image.']);
    }
    $imgInfo = @getimagesizefromstring($binary);
    if (
        $imgInfo === false ||
        !in_array((int)($imgInfo[2] ?? 0), [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) ||
        (int)($imgInfo[0] ?? 0) < 16 ||
        (int)($imgInfo[1] ?? 0) < 16 ||
        (int)($imgInfo[0] ?? 0) > 1024 ||
        (int)($imgInfo[1] ?? 0) > 1024
    ) {
        json_response(400, ['error' => 'Profile photo failed image integrity check. Please upload a valid square photo.']);
    }
    $uploadRoot = dirname(__DIR__) . '/uploads';
    if (!is_dir($uploadRoot)) {
        @mkdir($uploadRoot, 0755, true);
    }
    $avatarDir = $uploadRoot . '/avatars';
    if (!is_dir($avatarDir)) {
        @mkdir($avatarDir, 0755, true);
    }
    @chmod($uploadRoot, 0755);
    @chmod($avatarDir, 0755);

    $safeUid = preg_replace('/[^a-zA-Z0-9_-]/', '', $userId) ?: 'user';
    $filename = 'avatar_' . $safeUid . '_' . bin2hex(random_bytes(5)) . '.jpg';
    $destPath = $avatarDir . '/' . $filename;
    if (file_put_contents($destPath, $binary) === false) {
        json_response(500, ['error' => 'Could not save uploaded profile photo to storage.']);
    }
    @chmod($destPath, 0644);
    return '/uploads/avatars/' . $filename;
}

/**
 * Resolves prefix, sequence counter column, and starting number for invoices/docs.
 * Tax Invoices dated on or after b2c_b2b_series_start_date (2027-01-01) split cleanly
 * into separate AIEB2C0001 and AIEB2B0001 sequential series.
 */
function resolve_invoice_series_target(
    string $docType,
    string $docDate,
    array $settingsRow,
    string $partyTier,
    ?string $buyerGstin
): array {
    if ($docType === 'ESTIMATE') {
        $prefix = (string)($settingsRow['estimate_prefix'] ?? 'EST-');
        $seq = max(1, (int)($settingsRow['next_estimate_seq'] ?? 1));
        $seqCol = 'next_estimate_seq';
        return [
            'prefix' => $prefix,
            'seq' => $seq,
            'seqCol' => $seqCol,
            'segment' => 'ESTIMATE',
            'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
        ];
    }
    if ($docType === 'CHALLAN') {
        $prefix = (string)($settingsRow['challan_prefix'] ?? 'DC-');
        $seq = max(1, (int)($settingsRow['next_challan_seq'] ?? 1));
        $seqCol = 'next_challan_seq';
        return [
            'prefix' => $prefix,
            'seq' => $seq,
            'seqCol' => $seqCol,
            'segment' => 'CHALLAN',
            'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
        ];
    }
    if ($docType === 'CREDIT_NOTE') {
        $prefix = (string)($settingsRow['credit_note_prefix'] ?? 'CN-');
        $seq = max(1, (int)($settingsRow['next_credit_note_seq'] ?? 1));
        $seqCol = 'next_credit_note_seq';
        return [
            'prefix' => $prefix,
            'seq' => $seq,
            'seqCol' => $seqCol,
            'segment' => 'CREDIT_NOTE',
            'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
        ];
    }

    $seriesStartDate = trim((string)($settingsRow['b2c_b2b_series_start_date'] ?? NEW_INVOICE_SERIES_START_DATE));
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $seriesStartDate) !== 1) {
        $seriesStartDate = NEW_INVOICE_SERIES_START_DATE;
    }
    $cleanGstin = strtoupper(trim((string)($buyerGstin ?? '')));
    $isB2B = account_segment($partyTier) === 'B2B' || ($cleanGstin !== '' && is_valid_gstin($cleanGstin));

    if ($docDate >= $seriesStartDate) {
        if ($isB2B) {
            $prefix = trim((string)($settingsRow['b2b_invoice_prefix'] ?? 'AIEB2B')) ?: 'AIEB2B';
            $seq = max(1, (int)($settingsRow['next_b2b_invoice_seq'] ?? 1));
            $seqCol = 'next_b2b_invoice_seq';
            return [
                'prefix' => $prefix,
                'seq' => $seq,
                'seqCol' => $seqCol,
                'segment' => 'B2B',
                'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
            ];
        }
        $prefix = trim((string)($settingsRow['b2c_invoice_prefix'] ?? 'AIEB2C')) ?: 'AIEB2C';
        $seq = max(1, (int)($settingsRow['next_b2c_invoice_seq'] ?? 1));
        $seqCol = 'next_b2c_invoice_seq';
        return [
            'prefix' => $prefix,
            'seq' => $seq,
            'seqCol' => $seqCol,
            'segment' => 'B2C',
            'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
        ];
    }

    $prefix = (string)($settingsRow['invoice_prefix'] ?? 'INV-');
    $seq = max(1, (int)($settingsRow['next_invoice_seq'] ?? 1));
    return [
        'prefix' => $prefix,
        'seq' => $seq,
        'seqCol' => 'next_invoice_seq',
        'segment' => $isB2B ? 'B2B' : 'B2C',
        'docNumber' => $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT),
    ];
}
