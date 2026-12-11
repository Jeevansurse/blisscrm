<?php
/**
 * Pure domain helpers for Bliss Premium Agarbatti CRM.
 * Safe to include in both the HTTP API router and CLI unit tests.
 */
declare(strict_types=1);

const VALID_ROLES = ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager', 'sales_rep', 'production', 'delivery'];
const VALID_OUTCOMES = ['Order Booked', 'No Order', 'Shop Closed', 'Follow-up Needed'];
const VALID_TIERS = ['retailer', 'wholesaler', 'distributor'];
const VALID_STAGES = ['New Lead', 'Contacted', 'Sample Sent', 'Negotiation', 'Converted', 'Lost'];
const VALID_DISPATCH = ['Pending', 'Dispatched', 'Delivered', 'Cancelled'];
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
    ?string $defaultScheme,
    ?string $schemeApplied,
    string $tier
): float {
    $def = (string)($defaultScheme ?? '');
    $app = (string)($schemeApplied ?? '');
    $hasAltOption = str_contains($def, '30+1');
    $isAltSelected = $hasAltOption && str_contains($app, '30+1');
    return $isAltSelected ? $baseRate + ($tier === 'distributor' ? 15.0 : 10.0) : $baseRate;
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
