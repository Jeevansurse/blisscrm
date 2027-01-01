<?php
/**
 * Bliss Premium Agarbatti CRM - PHP + MariaDB API Router
 * Local DB-backed authentication (no external APIs / no Google OAuth).
 */
declare(strict_types=1);

date_default_timezone_set('Asia/Kolkata');

require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/accounting_routes.php';
require_once __DIR__ . '/order_routes.php';
require_once __DIR__ . '/field_routes.php';
require_once __DIR__ . '/catalog_routes.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function json_response(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function get_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $path = __DIR__ . '/config.php';
    if (!file_exists($path)) {
        json_response(500, ['error' => 'Server configuration file missing.']);
    }
    $config = require $path;
    return $config;
}

function get_pdo(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $cfg = get_config();
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $cfg['db_host'],
        $cfg['db_port'],
        $cfg['db_name']
    );
    $pdo = new PDO($dsn, $cfg['db_user'], $cfg['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET time_zone = '+05:30'");
    $pdo->exec("SET NAMES utf8mb4");
    return $pdo;
}

function today_ist(): string
{
    return (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');
}

function iso_ist(?string $dt): ?string
{
    if ($dt === null || $dt === '') {
        return null;
    }
    $parsed = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $dt, new DateTimeZone('Asia/Kolkata'));
    if ($parsed instanceof DateTimeImmutable) {
        return $parsed->format('Y-m-d\TH:i:sP');
    }
    try {
        return (new DateTimeImmutable($dt, new DateTimeZone('Asia/Kolkata')))->format('Y-m-d\TH:i:sP');
    } catch (Throwable) {
        return $dt;
    }
}

function uuidv4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        json_response(400, ['error' => 'Invalid JSON request body.']);
    }
    return $decoded;
}

function get_bearer_token(): ?string
{
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? null,
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null,
    ];
    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string)$k, 'Authorization') === 0) {
                    $candidates[] = $v;
                }
            }
        }
    }
    foreach ($candidates as $header) {
        if (is_string($header) && preg_match('/^\s*Bearer\s+(.+)\s*$/i', $header, $m)) {
            $tok = trim($m[1]);
            if ($tok !== '') {
                return $tok;
            }
        }
    }
    return null;
}

function format_user(array $u): array
{
    return [
        'id' => (string)$u['id'],
        'uid' => null,
        'email' => $u['email'] !== null ? (string)$u['email'] : null,
        'fullName' => (string)$u['full_name'],
        'phone' => (string)$u['phone'],
        'role' => (string)$u['role'],
        'assignedZone' => $u['assigned_zone'] !== null ? (string)$u['assigned_zone'] : null,
        'avatarUrl' => !empty($u['avatar_url']) ? (string)$u['avatar_url'] : null,
        'isActive' => (bool)$u['is_active'],
    ];
}

function ensure_login_logs_table(PDO $pdo): void
{
    static $ensured = false;
    if ($ensured) {
        return;
    }
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS auth_login_logs (
           id BIGINT AUTO_INCREMENT PRIMARY KEY,
           user_id CHAR(36) NOT NULL,
           login_date DATE NOT NULL,
           first_login_at DATETIME NOT NULL,
           last_login_at DATETIME NOT NULL,
           UNIQUE KEY uq_auth_login_user_date (user_id, login_date),
           INDEX idx_auth_login_date (login_date)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $ensured = true;
}

function record_daily_login_activity(PDO $pdo, string $userId, bool $updateLastLogin = false): void
{
    ensure_login_logs_table($pdo);
    $d = today_ist();
    if ($updateLastLogin) {
        $stmt = $pdo->prepare(
            'INSERT INTO auth_login_logs (user_id, login_date, first_login_at, last_login_at)
             VALUES (:uid, :d, NOW(), NOW())
             ON DUPLICATE KEY UPDATE last_login_at = NOW()'
        );
        $stmt->execute([':uid' => $userId, ':d' => $d]);
    } else {
        $stmt = $pdo->prepare(
            'INSERT IGNORE INTO auth_login_logs (user_id, login_date, first_login_at, last_login_at)
             VALUES (:uid, :d, NOW(), NOW())'
        );
        $stmt->execute([':uid' => $userId, ':d' => $d]);
    }
}

function require_auth(PDO $pdo): array
{
    $token = get_bearer_token();
    if ($token === null) {
        json_response(401, ['error' => 'Authentication required. Please sign in.']);
    }
    $tokenHash = hash('sha256', $token);
    $stmt = $pdo->prepare(
        'SELECT u.*
         FROM auth_sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = :hash
           AND s.expires_at > NOW()
           AND u.is_active = 1
         LIMIT 1'
    );
    $stmt->execute([':hash' => $tokenHash]);
    $user = $stmt->fetch();
    if (!$user) {
        json_response(401, ['error' => 'Invalid or expired session. Please sign in again.']);
    }
    record_daily_login_activity($pdo, (string)$user['id'], true);
    return $user;
}

function require_roles(array $user, array $allowedRoles): void
{
    if (!is_role_allowed($user, $allowedRoles)) {
        json_response(403, ['error' => 'You do not have permission for this action.']);
    }
}

/**
 * Validates that GPS coordinates are finite non-zero WGS84 bounds.
 * @return array{0: float, 1: float}
 */
function assert_valid_gps(mixed $latVal, mixed $lngVal, string $errorMsg): array
{
    $pair = is_valid_gps_pair($latVal, $lngVal);
    if ($pair === null) {
        json_response(400, ['error' => $errorMsg]);
    }
    return $pair;
}

function record_rep_location_pin(
    PDO $pdo,
    string $userId,
    string $pingDate,
    float $lat,
    float $lng,
    string $source,
    ?string $note = null,
    ?int $accuracyM = null
): void {
    $ins = $pdo->prepare(
        'INSERT INTO rep_location_logs (user_id, ping_date, lat, lng, accuracy_m, source, note)
         VALUES (:uid, :d, :lat, :lng, :acc, :src, :note)'
    );
    $ins->execute([
        ':uid' => $userId,
        ':d' => $pingDate,
        ':lat' => $lat,
        ':lng' => $lng,
        ':acc' => $accuracyM,
        ':src' => substr($source, 0, 24),
        ':note' => ($note !== null && $note !== '') ? substr($note, 0, 191) : null,
    ]);
}

function get_client_ip(): string
{
    $raw = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    return substr(preg_replace('/[^0-9a-fA-F:\.]/', '', $raw) ?: '0.0.0.0', 0, 64);
}

function validate_photo_url(mixed $photoUrl, string $prefix = 'photo'): ?string
{
    if (!$photoUrl) {
        return null;
    }
    if (!is_string($photoUrl)) {
        json_response(400, ['error' => 'Invalid photo payload.']);
    }
    if (preg_match('#^/uploads/photos/[A-Za-z0-9_.-]+\.jpg$#', $photoUrl)) {
        return $photoUrl;
    }
    if (strlen($photoUrl) > 360000) {
        json_response(400, ['error' => 'Compressed photo exceeds maximum allowed size (250KB).']);
    }
    if (!preg_match(SAFE_JPEG_DATA_URL_RE, $photoUrl)) {
        json_response(400, ['error' => 'Storefront photo must be a valid compressed JPEG image.']);
    }
    $commaPos = strpos($photoUrl, ',');
    $rawB64 = $commaPos !== false ? substr($photoUrl, $commaPos + 1) : '';
    $binary = base64_decode($rawB64, true);
    if ($binary === false || strlen($binary) < 16) {
        json_response(400, ['error' => 'Could not decode JPEG photo payload.']);
    }
    $imgInfo = @getimagesizefromstring($binary);
    if (
        $imgInfo === false ||
        !in_array((int)($imgInfo[2] ?? 0), [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) ||
        (int)($imgInfo[0] ?? 0) < 1 ||
        (int)($imgInfo[1] ?? 0) < 1 ||
        (int)($imgInfo[0] ?? 0) > 4096 ||
        (int)($imgInfo[1] ?? 0) > 4096
    ) {
        json_response(400, ['error' => 'Uploaded photo failed image integrity check. Please capture a valid photo.']);
    }
    $uploadDir = dirname(__DIR__) . '/uploads/photos';
    if (!is_dir($uploadDir)) {
        @mkdir($uploadDir, 0755, true);
    }
    $safePrefix = preg_replace('/[^a-zA-Z0-9_-]/', '', $prefix) ?: 'photo';
    $filename = $safePrefix . '_' . bin2hex(random_bytes(16)) . '.jpg';
    $destPath = $uploadDir . '/' . $filename;
    if (file_put_contents($destPath, $binary) === false) {
        json_response(500, ['error' => 'Could not save uploaded photo to storage.']);
    }
    @chmod($destPath, 0644);
    return '/uploads/photos/' . $filename;
}

function load_account_order_stats(PDO $pdo, ?array $accountIds = null): array
{
    $sql = "SELECT account_id,
                   COUNT(*) AS booked_order_count,
                   MAX(CASE WHEN dispatch_status = 'Delivered' THEN order_date END) AS last_delivered_date,
                   MAX(order_date) AS last_order_date
            FROM orders
            WHERE visit_outcome = 'Order Booked' AND dispatch_status != 'Cancelled'";
    $params = [];
    if (is_array($accountIds)) {
        if (count($accountIds) === 0) {
            return [];
        }
        $ph = implode(',', array_fill(0, count($accountIds), '?'));
        $sql .= " AND account_id IN ($ph)";
        $params = array_values($accountIds);
    }
    $sql .= ' GROUP BY account_id';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $stats = [];
    foreach ($stmt->fetchAll() as $st) {
        $stats[(string)$st['account_id']] = $st;
    }
    return $stats;
}

function format_account_row(array $a, ?array $stats, DateTimeImmutable $refDateObj, DateTimeZone $istTz): array
{
    $lastDelivered = ($stats && !empty($stats['last_delivered_date'])) ? (string)$stats['last_delivered_date'] : null;
    $lastBooked = ($stats && !empty($stats['last_order_date'])) ? (string)$stats['last_order_date'] : null;
    $daysSince = null;
    $reorderDue = false;
    if ($lastDelivered !== null) {
        $delivObj = DateTimeImmutable::createFromFormat('Y-m-d', $lastDelivered, $istTz);
        if ($delivObj instanceof DateTimeImmutable) {
            $daysSince = (int)$delivObj->diff($refDateObj)->format('%r%a');
            $hasNewerOrder = $lastBooked !== null && $lastBooked > $lastDelivered;
            $reorderDue = $daysSince >= 12 && !$hasNewerOrder;
        }
    }
    return [
        'id' => (string)$a['id'],
        'businessName' => (string)$a['business_name'],
        'contactPerson' => $a['contact_person'] !== null ? (string)$a['contact_person'] : null,
        'phone' => (string)$a['phone'],
        'accountType' => (string)$a['account_type'],
        'segment' => account_segment((string)$a['account_type']),
        'zone' => (string)$a['zone'],
        'address' => $a['address'] !== null ? (string)$a['address'] : null,
        'gstin' => isset($a['gstin']) && $a['gstin'] !== null ? (string)$a['gstin'] : '',
        'potentialTier' => $a['potential_tier'] !== null ? (string)$a['potential_tier'] : null,
        'creditLimit' => isset($a['credit_limit']) && $a['credit_limit'] !== null ? (float)$a['credit_limit'] : null,
        'creditDays' => isset($a['credit_days']) ? (int)$a['credit_days'] : 15,
        'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
        'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
        'locationSource' => isset($a['location_source']) && $a['location_source'] !== null ? (string)$a['location_source'] : null,
        'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
        'isActive' => !isset($a['is_active']) || (bool)(int)$a['is_active'],
        'bookedOrderCount' => $stats ? (int)$stats['booked_order_count'] : 0,
        'lastDeliveredDate' => $lastDelivered,
        'daysSinceLastDelivery' => $daysSince,
        'reorderDue' => $reorderDue,
        'createdBy' => isset($a['created_by']) && $a['created_by'] !== null ? (string)$a['created_by'] : null,
        'createdAt' => iso_ist((string)$a['created_at']) ?? '',
    ];
}

function compute_validated_order_items(
    PDO $pdo,
    array $items,
    string $tier,
    bool $allowCustomRates = false
): array
{
    $allPrices = $pdo->query('SELECT * FROM product_prices')->fetchAll();
    $allProducts = $pdo->query('SELECT * FROM products')->fetchAll();
    $productMap = [];
    foreach ($allProducts as $p) {
        $productMap[(int)$p['id']] = $p;
    }

    $computedTotal = 0.0;
    $validatedItems = [];
    foreach ($items as $rawItem) {
        if (!is_array($rawItem)) {
            continue;
        }
        $pid = (int)($rawItem['productId'] ?? 0);
        if (!isset($productMap[$pid])) {
            continue;
        }
        $prod = $productMap[$pid];
        $baseRate = (float)$prod['mrp'];
        foreach ($allPrices as $pr) {
            if ((int)$pr['product_id'] === $pid && (string)$pr['tier'] === $tier) {
                $baseRate = (float)$pr['price_with_scheme'];
                break;
            }
        }
        $defaultScheme = (string)($prod['scheme_label'] ?? 'Standard');
        $schemeApplied = isset($rawItem['schemeApplied']) && is_string($rawItem['schemeApplied'])
            ? trim($rawItem['schemeApplied'])
            : $defaultScheme;
        if ($schemeApplied === '') {
            $schemeApplied = $defaultScheme ?: 'Standard';
        }

        // Allow Sales Manager / Accountant / Super Admin custom old-counter rate override on edit/approve
        if ($allowCustomRates && isset($rawItem['appliedRate']) && is_numeric($rawItem['appliedRate'])) {
            $rate = max(0.0, round((float)$rawItem['appliedRate'], 2));
        } else {
            // Apply server-locked tier rate
            $rate = compute_order_item_rate($baseRate, $defaultScheme, $schemeApplied, $tier);
        }
        $qty = max(1, (int)($rawItem['qtyOuters'] ?? 1));
        $lineTotal = round($rate * $qty, 2);
        $computedTotal += $lineTotal;

        $frags = json_decode((string)$prod['fragrances'], true);
        $defaultFrag = is_array($frags) && isset($frags[0]) ? (string)$frags[0] : 'Standard';
        $fragrance = trim((string)($rawItem['fragrance'] ?? '')) ?: $defaultFrag;

        $validatedItems[] = [
            'product_id' => $pid,
            'product_name' => (string)$prod['product_name'],
            'fragrance' => $fragrance,
            'qty_outers' => $qty,
            'applied_rate' => number_format($rate, 2, '.', ''),
            'scheme_applied' => $schemeApplied,
            'line_total' => number_format($lineTotal, 2, '.', ''),
        ];
    }

    return [$validatedItems, $computedTotal];
}

function format_sample_product_row(array $sp): array
{
    $frags = json_decode((string)$sp['fragrances'], true);
    if (!is_array($frags)) {
        $frags = [];
    }
    return [
        'id' => (int)$sp['id'],
        'productName' => (string)$sp['product_name'],
        'weightLabel' => (string)$sp['weight_label'],
        'fragrances' => array_values($frags),
        'isActive' => (bool)$sp['is_active'],
    ];
}

function format_shop_sample_row(array $ss, array $accountMap, array $userMap): array
{
    $aid = (string)$ss['account_id'];
    $spid = isset($ss['sample_product_id']) && $ss['sample_product_id'] !== null ? (int)$ss['sample_product_id'] : null;
    $repId = (string)$ss['sales_rep_id'];
    $acc = $accountMap[$aid] ?? null;
    $rep = $userMap[$repId] ?? null;
    $logger = $ss['logged_by'] ? ($userMap[(string)$ss['logged_by']] ?? null) : null;
    return [
        'id' => (int)$ss['id'],
        'sampleDate' => (string)$ss['sample_date'],
        'salesRepId' => $repId,
        'repName' => format_public_actor_name($rep, 'Field Rep'),
        'accountId' => $aid,
        'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Shop',
        'accountZone' => $acc ? (string)$acc['zone'] : '',
        'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
        'accountPhone' => $acc ? (string)$acc['phone'] : '',
        'sampleProductId' => $spid,
        'productName' => (string)($ss['product_name'] ?: ($spid ? "Sample SKU #$spid" : 'Sample SKU')),
        'fragrance' => (string)$ss['fragrance'],
        'qtyPieces' => (int)$ss['qty_pieces'],
        'checkinLat' => $ss['checkin_lat'] !== null ? (float)$ss['checkin_lat'] : null,
        'checkinLng' => $ss['checkin_lng'] !== null ? (float)$ss['checkin_lng'] : null,
        'notes' => $ss['notes'] !== null ? (string)$ss['notes'] : null,
        'loggedBy' => $ss['logged_by'] !== null ? (string)$ss['logged_by'] : null,
        'loggedByName' => $logger ? format_public_actor_name($logger) : format_public_actor_name($rep, 'Team Member'),
        'createdAt' => iso_ist((string)$ss['created_at']) ?? '',
    ];
}

function fetch_order_payment_stats(PDO $pdo, array $orderIds): array
{
    if (count($orderIds) === 0) {
        return ['payments' => [], 'invoices' => []];
    }
    $ph = implode(',', array_fill(0, count($orderIds), '?'));
    $payStmt = $pdo->prepare(
        "SELECT order_id,
                SUM(amount) AS total_collected,
                GROUP_CONCAT(DISTINCT payment_mode SEPARATOR '+') AS modes,
                MAX(verification_status) AS verif_status
         FROM party_payments
         WHERE entry_type = 'PAYMENT' AND verification_status != 'Rejected' AND order_id IN ($ph)
         GROUP BY order_id"
    );
    $payStmt->execute($orderIds);
    $payments = [];
    foreach ($payStmt->fetchAll() as $pr) {
        $payments[(string)$pr['order_id']] = [
            'amount' => round((float)$pr['total_collected'], 2),
            'mode' => $pr['modes'] !== null ? (string)$pr['modes'] : null,
            'status' => $pr['verif_status'] !== null ? (string)$pr['verif_status'] : null,
        ];
    }
    $invStmt = $pdo->prepare(
        "SELECT order_id, doc_number
         FROM invoices
         WHERE doc_type = 'TAX_INVOICE' AND status != 'Cancelled' AND order_id IN ($ph)"
    );
    $invStmt->execute($orderIds);
    $invoices = [];
    foreach ($invStmt->fetchAll() as $ir) {
        $invoices[(string)$ir['order_id']] = (string)$ir['doc_number'];
    }
    return ['payments' => $payments, 'invoices' => $invoices];
}

function get_bootstrap_data(PDO $pdo, array $currentUser, string $dateIST): array
{
    $role = (string)$currentUser['role'];
    $userId = (string)$currentUser['id'];
    $istTz = new DateTimeZone('Asia/Kolkata');
    $refDateObj = DateTimeImmutable::createFromFormat('Y-m-d', $dateIST, $istTz) ?: new DateTimeImmutable('today', $istTz);

    $isAdminOrManager = in_array($role, ['superadmin', 'marketing_coordinator', 'owner', 'admin', 'sales_manager'], true);
    $isMarketingManager = is_marketing_manager_role($role);
    $isAccountant = $role === 'accountant';
    $isRep = $role === 'sales_rep';
    $isProduction = $role === 'production';
    $isDispatch = $role === 'dispatch';
    $isDelivery = $role === 'delivery';
    $isRouteStaff = $isDelivery || $isDispatch;
    $canSeeMap = in_array($role, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager'], true);
    $canSeeMarketingManagerLocs = can_view_marketing_manager_locations($role);

    ensure_users_avatar_column($pdo);
    // Role-scoped user directory (low-privilege roles do not receive admin PII)
    $usersRows = $pdo->query('SELECT * FROM users ORDER BY full_name ASC')->fetchAll();
    $userMap = [];
    $mmUserIds = [];
    $formattedUsers = [];
    foreach ($usersRows as $u) {
        $userMap[(string)$u['id']] = $u;
        if (is_marketing_manager_role((string)($u['role'] ?? ''))) {
            $mmUserIds[(string)$u['id']] = true;
        }
        if ($isAdminOrManager || $isAccountant || $isMarketingManager || (string)$u['id'] === $userId) {
            $uFmt = format_user($u);
            if ($role !== 'superadmin' && (string)($u['role'] ?? '') === 'superadmin') {
                $uFmt['fullName'] = 'Marketing Coordinator';
            }
            $formattedUsers[] = $uFmt;
        } elseif (($isRep && (string)$u['role'] === 'sales_rep') || ($isRouteStaff && in_array((string)$u['role'], ['delivery', 'dispatch'], true))) {
            $formattedUsers[] = [
                'id' => (string)$u['id'],
                'uid' => null,
                'email' => null,
                'fullName' => (string)$u['full_name'],
                'phone' => '',
                'role' => (string)$u['role'],
                'assignedZone' => $u['assigned_zone'] !== null ? (string)$u['assigned_zone'] : null,
                'avatarUrl' => !empty($u['avatar_url']) ? (string)$u['avatar_url'] : null,
                'isActive' => (bool)$u['is_active'],
            ];
        }
    }

    // Products & tier pricing (skipped for delivery & dispatch roles)
    $productsRows = $isRouteStaff
        ? []
        : $pdo->query(
            "SELECT * FROM products
             ORDER BY CASE product_name
               WHEN 'Mixed 20gm Latkan' THEN 1
               WHEN 'MIX 20g OUTER' THEN 1
               WHEN 'Mixed 100 gm Zipper' THEN 2
               WHEN 'Mixed 115 gm Zipper' THEN 2
               ELSE 100
             END ASC, id ASC"
        )->fetchAll();
    $pricesRows = ($isRouteStaff || $isProduction)
        ? []
        : $pdo->query('SELECT * FROM product_prices ORDER BY product_id ASC, id ASC')->fetchAll();

    // Daily beats
    if ($isRouteStaff || $isProduction) {
        $dayBeats = [];
    } elseif ($isRep) {
        $beatsStmt = $pdo->prepare('SELECT * FROM daily_beats WHERE beat_date = :d AND sales_rep_id = :uid ORDER BY id ASC');
        $beatsStmt->execute([':d' => $dateIST, ':uid' => $userId]);
        $dayBeats = $beatsStmt->fetchAll();
    } else {
        $beatsStmt = $pdo->prepare('SELECT * FROM daily_beats WHERE beat_date = :d ORDER BY id ASC');
        $beatsStmt->execute([':d' => $dateIST]);
        $dayBeats = $beatsStmt->fetchAll();
    }

    // Role-scoped orders queries
    $dayOrders = [];
    if ($isAdminOrManager || $isMarketingManager) {
        $ordersStmt = $pdo->prepare('SELECT * FROM orders WHERE order_date = :d ORDER BY created_at DESC');
        $ordersStmt->execute([':d' => $dateIST]);
        $dayOrders = $ordersStmt->fetchAll();
    } elseif ($isRep) {
        $ordersStmt = $pdo->prepare('SELECT * FROM orders WHERE order_date = :d AND sales_rep_id = :uid ORDER BY created_at DESC');
        $ordersStmt->execute([':d' => $dateIST, ':uid' => $userId]);
        $dayOrders = $ordersStmt->fetchAll();
    }

    $pendingDispatchRows = ($isAdminOrManager || $isProduction || $isMarketingManager)
        ? $pdo->query(
            "SELECT * FROM orders
             WHERE visit_outcome = 'Order Booked' AND dispatch_status IN ('Pending', 'Rescheduled')
             ORDER BY order_date ASC, created_at ASC"
        )->fetchAll()
        : [];

    $deliveryOrdersRows = [];
    $deliveryBacklogCount = 0;
    if ($isAdminOrManager || $isRouteStaff || $isAccountant) {
        $deliveryOrdersStmt = $pdo->prepare(
            "SELECT * FROM orders
             WHERE visit_outcome = 'Order Booked'
               AND (order_date = :d OR (dispatch_status = 'Rescheduled' AND rescheduled_date = :d2))
             ORDER BY created_at DESC
             LIMIT 300"
        );
        $deliveryOrdersStmt->execute([':d' => $dateIST, ':d2' => $dateIST]);
        $deliveryOrdersRows = $deliveryOrdersStmt->fetchAll();

        $backlogStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM orders
             WHERE visit_outcome = 'Order Booked'
               AND approval_status = 'Approved'
               AND dispatch_status IN ('Pending', 'Dispatched', 'Rescheduled')
               AND order_date < :d
               AND order_date >= DATE_SUB(:d2, INTERVAL 14 DAY)"
        );
        $backlogStmt->execute([':d' => $dateIST, ':d2' => $dateIST]);
        $deliveryBacklogCount = (int)$backlogStmt->fetchColumn();
    }

    $allCombinedOrders = [];
    foreach ($dayOrders as $o) {
        $allCombinedOrders[$o['id']] = $o;
    }
    foreach ($pendingDispatchRows as $o) {
        $allCombinedOrders[$o['id']] = $o;
    }
    foreach ($deliveryOrdersRows as $o) {
        $allCombinedOrders[$o['id']] = $o;
    }

    $orderItemsRows = [];
    $orderPaymentStats = ['payments' => [], 'invoices' => []];
    if (count($allCombinedOrders) > 0) {
        $orderIds = array_keys($allCombinedOrders);
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
        $itemsStmt = $pdo->prepare("SELECT * FROM order_items WHERE order_id IN ($placeholders) ORDER BY id DESC");
        $itemsStmt->execute($orderIds);
        $orderItemsRows = $itemsStmt->fetchAll();
        $orderPaymentStats = fetch_order_payment_stats($pdo, $orderIds);
    }

    $allProductsNameRows = $isRouteStaff ? $pdo->query('SELECT id, product_name FROM products')->fetchAll() : $productsRows;
    $productMap = [];
    foreach ($allProductsNameRows as $p) {
        $productMap[(int)$p['id']] = $p;
    }

    // Smart zone-scoped & recent active accounts (+ referenced order accounts)
    $accountsTotalCount = (int)$pdo->query('SELECT COUNT(*) FROM accounts WHERE is_active = 1')->fetchColumn();
    $accountMap = [];
    $formattedAccounts = [];
    $listedAccountsRows = [];

    if ($isAdminOrManager || $isMarketingManager) {
        $listedAccountsRows = $pdo->query('SELECT * FROM accounts ORDER BY is_active DESC, created_at DESC LIMIT 500')->fetchAll();
    } elseif ($isRep) {
        $repZones = [];
        if (!empty($currentUser['assigned_zone'])) {
            $repZones[] = (string)$currentUser['assigned_zone'];
        }
        foreach ($dayBeats as $b) {
            if (!empty($b['zone_name'])) {
                $repZones[] = (string)$b['zone_name'];
            }
        }
        $repZones = array_values(array_unique(array_filter(array_map('trim', $repZones), static fn($z) => $z !== '' && strcasecmp($z, 'All') !== 0)));
        if (count($repZones) > 0) {
            $zPh = implode(',', array_fill(0, count($repZones), '?'));
            $accStmt = $pdo->prepare(
                "SELECT * FROM accounts
                 WHERE is_active = 1
                   AND (zone IN ($zPh) OR DATE(created_at) = ? OR created_by = ?)
                 ORDER BY business_name ASC
                 LIMIT 300"
            );
            $accStmt->execute([...$repZones, $dateIST, $userId]);
            $listedAccountsRows = $accStmt->fetchAll();
        } else {
            $listedAccountsRows = $pdo->query('SELECT * FROM accounts WHERE is_active = 1 ORDER BY created_at DESC LIMIT 200')->fetchAll();
        }
    }

    foreach ($listedAccountsRows as $a) {
        $accountMap[(string)$a['id']] = $a;
    }
    $shopSamplesRows = [];
    if ($isAdminOrManager || $isMarketingManager) {
        $shopSamplesRows = $pdo->query('SELECT * FROM shop_samples ORDER BY sample_date DESC, id DESC LIMIT 400')->fetchAll();
    } elseif ($isRep) {
        $ssStmt = $pdo->prepare('SELECT * FROM shop_samples WHERE sales_rep_id = :uid AND sample_date = :d ORDER BY created_at DESC, id DESC');
        $ssStmt->execute([':uid' => $userId, ':d' => $dateIST]);
        $shopSamplesRows = $ssStmt->fetchAll();
    }

    $missingOrderAccountIds = [];
    foreach ($allCombinedOrders as $o) {
        $aid = (string)$o['account_id'];
        if (!isset($accountMap[$aid])) {
            $missingOrderAccountIds[$aid] = true;
        }
    }
    foreach ($shopSamplesRows as $ss) {
        $aid = (string)$ss['account_id'];
        if (!isset($accountMap[$aid])) {
            $missingOrderAccountIds[$aid] = true;
        }
    }
    if (count($missingOrderAccountIds) > 0) {
        $ids = array_keys($missingOrderAccountIds);
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $extraAccStmt = $pdo->prepare("SELECT * FROM accounts WHERE id IN ($ph)");
        $extraAccStmt->execute($ids);
        foreach ($extraAccStmt->fetchAll() as $a) {
            $accountMap[(string)$a['id']] = $a;
        }
    }

    $accountStats = ($isAdminOrManager || $isRep || $isMarketingManager)
        ? load_account_order_stats($pdo, array_map(static fn($a) => (string)$a['id'], $listedAccountsRows))
        : [];
    foreach ($listedAccountsRows as $a) {
        $aid = (string)$a['id'];
        $formattedAccounts[] = format_account_row($a, $accountStats[$aid] ?? null, $refDateObj, $istTz);
    }

    // Role-scoped leads, samples & surveys (hidden for sales_rep & sales_manager)
    $canSeeLeads = in_array($role, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2'], true);
    $leadsRows = $canSeeLeads
        ? $pdo->query('SELECT * FROM leads ORDER BY created_at DESC LIMIT 300')->fetchAll()
        : [];
    $leadSamplesRows = $canSeeLeads
        ? $pdo->query('SELECT * FROM lead_samples ORDER BY sample_date DESC, id DESC LIMIT 200')->fetchAll()
        : [];
    $surveysRows = $canSeeLeads
        ? $pdo->query('SELECT * FROM competitor_surveys ORDER BY created_at DESC LIMIT 100')->fetchAll()
        : [];

    // SQL-aggregated stock summary (no unbounded ledger PHP scan)
    $stockSummary = [];
    $formattedLedger = [];
    if ($isAdminOrManager || $isProduction || $isRep) {
        $stockAggRows = $pdo->query(
            "SELECT product_id,
                    SUM(CASE WHEN movement_type = 'IN_PRODUCTION' THEN qty_outers ELSE 0 END) AS in_production,
                    SUM(CASE WHEN movement_type = 'RESERVED_ORDER' THEN qty_outers ELSE 0 END) AS reserved,
                    SUM(CASE WHEN movement_type = 'OUT_DISPATCH' THEN qty_outers ELSE 0 END) AS dispatched,
                    SUM(CASE WHEN movement_type = 'SAMPLE_ISSUED' THEN qty_outers ELSE 0 END) AS sample_issued
             FROM inventory_ledger
             GROUP BY product_id"
        )->fetchAll();
        $aggByProduct = [];
        foreach ($stockAggRows as $row) {
            $aggByProduct[(int)$row['product_id']] = $row;
        }
        foreach ($productsRows as $p) {
            $pid = (int)$p['id'];
            $agg = $aggByProduct[$pid] ?? null;
            $inProduction = $agg ? (int)$agg['in_production'] : 0;
            $reserved = $agg ? (int)$agg['reserved'] : 0;
            $dispatched = $agg ? (int)$agg['dispatched'] : 0;
            $sampleIssued = $agg ? (int)$agg['sample_issued'] : 0;
            $minStock = (int)($p['min_stock_outers'] ?? 20);
            $metrics = calculate_stock_metrics($inProduction, $reserved, $dispatched, $sampleIssued, $minStock);
            $stockSummary[] = array_merge([
                'productId' => $pid,
                'productName' => (string)$p['product_name'],
                'category' => (string)$p['category'],
                'weightLabel' => (string)$p['weight_label'],
                'minStockOuters' => $minStock,
            ], $metrics);
        }
        if ($isAdminOrManager || $isProduction) {
            $ledgerRows = $pdo->query('SELECT * FROM inventory_ledger ORDER BY created_at DESC, id DESC LIMIT 60')->fetchAll();
            $formattedLedger = array_map(static function (array $m) use ($productMap): array {
                $pid = (int)$m['product_id'];
                return [
                    'id' => (int)$m['id'],
                    'productId' => $pid,
                    'productName' => $productMap[$pid]['product_name'] ?? "SKU #$pid",
                    'fragrance' => (string)$m['fragrance'],
                    'movementType' => (string)$m['movement_type'],
                    'qtyOuters' => (int)$m['qty_outers'],
                    'referenceNote' => $m['reference_note'] !== null ? (string)$m['reference_note'] : null,
                    'createdAt' => iso_ist((string)$m['created_at']) ?? '',
                ];
            }, $ledgerRows);
        }
    }

    $canSeeFactory = in_array($role, ['superadmin', 'marketing_coordinator', 'production', 'owner', 'admin'], true);
    $rawMatRows = $canSeeFactory ? $pdo->query('SELECT * FROM raw_materials ORDER BY id ASC')->fetchAll() : [];
    $batchRows = $canSeeFactory ? $pdo->query('SELECT * FROM production_batches ORDER BY created_at DESC, id DESC LIMIT 50')->fetchAll() : [];

    $formattedProducts = [];
    foreach ($productsRows as $p) {
        $frags = json_decode((string)$p['fragrances'], true);
        if (!is_array($frags)) {
            $frags = [];
        }
        $formattedProducts[] = [
            'id' => (int)$p['id'],
            'category' => (string)$p['category'],
            'productName' => (string)$p['product_name'],
            'weightLabel' => (string)$p['weight_label'],
            'stickCount' => $p['stick_count'] !== null ? (string)$p['stick_count'] : null,
            'fragrances' => array_values($frags),
            'mrp' => (string)$p['mrp'],
            'schemeLabel' => $p['scheme_label'] !== null ? (string)$p['scheme_label'] : null,
            'outerPaidQty' => (int)$p['outer_paid_qty'],
            'outerFreeQty' => (int)$p['outer_free_qty'],
            'minStockOuters' => (int)$p['min_stock_outers'],
            'isActive' => (bool)$p['is_active'],
        ];
    }

    $sampleProductsRows = ($isRouteStaff || $isProduction)
        ? []
        : $pdo->query('SELECT * FROM sample_products ORDER BY id ASC')->fetchAll();
    $formattedSampleProducts = array_map('format_sample_product_row', $sampleProductsRows);

    $formattedPrices = array_map(static fn(array $pr): array => [
        'id' => (int)$pr['id'],
        'productId' => (int)$pr['product_id'],
        'tier' => (string)$pr['tier'],
        'priceWithScheme' => (string)$pr['price_with_scheme'],
        'priceWithoutScheme' => $pr['price_without_scheme'] !== null ? (string)$pr['price_without_scheme'] : null,
        'notes' => $pr['notes'] !== null ? (string)$pr['notes'] : null,
    ], $pricesRows);

    $itemsByOrder = [];
    foreach ($orderItemsRows as $it) {
        $pid = (int)$it['product_id'];
        $itemsByOrder[$it['order_id']][] = [
            'id' => (int)$it['id'],
            'orderId' => (string)$it['order_id'],
            'productId' => $pid,
            'productName' => $productMap[$pid]['product_name'] ?? "SKU #$pid",
            'fragrance' => (string)$it['fragrance'],
            'qtyOuters' => (int)$it['qty_outers'],
            'appliedRate' => (string)$it['applied_rate'],
            'schemeApplied' => $it['scheme_applied'] !== null ? (string)$it['scheme_applied'] : null,
            'lineTotal' => (string)$it['line_total'],
        ];
    }

    $formatOrderRow = static function (array $o) use ($accountMap, $userMap, $itemsByOrder, $orderPaymentStats, $mmUserIds, $canSeeMarketingManagerLocs): array {
        $oid = (string)$o['id'];
        $payStat = $orderPaymentStats['payments'][$oid] ?? null;
        $invNo = $orderPaymentStats['invoices'][$oid] ?? null;
        $acc = $accountMap[$o['account_id']] ?? null;
        $rep = $userMap[$o['sales_rep_id']] ?? null;
        $accLat = ($acc && $acc['latitude'] !== null) ? (float)$acc['latitude'] : null;
        $accLng = ($acc && $acc['longitude'] !== null) ? (float)$acc['longitude'] : null;
        $hideMmLoc = !$canSeeMarketingManagerLocs && isset($mmUserIds[(string)$o['sales_rep_id']]);
        $chkLat = (!$hideMmLoc && $o['checkin_lat'] !== null) ? (float)$o['checkin_lat'] : null;
        $chkLng = (!$hideMmLoc && $o['checkin_lng'] !== null) ? (float)$o['checkin_lng'] : null;
        $remStr = trim((string)($o['remarks'] ?? ''));
        $isRemoteChannel = str_starts_with($remStr, '[Phone Call Order]') || str_starts_with($remStr, '[Digital / Office Order]');
        $geoDistanceMeters = null;
        $geoMismatch = false;
        if ($accLat !== null && $accLng !== null && $chkLat !== null && $chkLng !== null && ($accLat != 0.0 || $accLng != 0.0)) {
            $geoDistanceMeters = haversine_meters($accLat, $accLng, $chkLat, $chkLng);
            $geoMismatch = !$isRemoteChannel && $geoDistanceMeters > 300;
        }
        $approver = !empty($o['approved_by']) ? ($userMap[(string)$o['approved_by']] ?? null) : null;
        return [
            'id' => (string)$o['id'],
            'orderDate' => (string)$o['order_date'],
            'salesRepId' => (string)$o['sales_rep_id'],
            'accountId' => (string)$o['account_id'],
            'visitOutcome' => (string)$o['visit_outcome'],
            'isRepeatOrder' => (bool)$o['is_repeat_order'],
            'totalAmount' => (string)$o['total_amount'],
            'originalTotalAmount' => isset($o['original_total_amount']) && $o['original_total_amount'] !== null
                ? (string)$o['original_total_amount']
                : (string)$o['total_amount'],
            'paymentMode' => (string)$o['payment_mode'],
            'dispatchStatus' => (string)$o['dispatch_status'],
            'approvalStatus' => (string)($o['approval_status'] ?? 'Approved'),
            'approvedBy' => !empty($o['approved_by']) ? (string)$o['approved_by'] : null,
            'approvedByName' => $approver ? format_public_actor_name($approver) : null,
            'approvedAt' => iso_ist($o['approved_at'] ?? null),
            'checkinLat' => $chkLat,
            'checkinLng' => $chkLng,
            'geoDistanceMeters' => $geoDistanceMeters,
            'geoMismatch' => $geoMismatch,
            'photoUrl' => $o['photo_url'] !== null ? (string)$o['photo_url'] : null,
            'remarks' => $o['remarks'] !== null ? (string)$o['remarks'] : null,
            'rateChangeReason' => isset($o['rate_change_reason']) && $o['rate_change_reason'] !== null
                ? (string)$o['rate_change_reason']
                : null,
            'dispatchReason' => isset($o['dispatch_reason']) && $o['dispatch_reason'] !== null
                ? (string)$o['dispatch_reason']
                : null,
            'rescheduledDate' => isset($o['rescheduled_date']) && $o['rescheduled_date'] !== null
                ? (string)$o['rescheduled_date']
                : null,
            'collectedAmount' => $payStat ? (float)$payStat['amount'] : 0.0,
            'collectedMode' => $payStat ? $payStat['mode'] : null,
            'paymentVerificationStatus' => $payStat ? $payStat['status'] : null,
            'invoiceNumber' => $invNo,
            'customerAskedGstBill' => isset($o['customer_asked_gst_bill']) && $o['customer_asked_gst_bill'] !== null ? (bool)(int)$o['customer_asked_gst_bill'] : null,
            'billGivenAtDelivery' => isset($o['bill_given_at_delivery']) && $o['bill_given_at_delivery'] !== null ? (bool)(int)$o['bill_given_at_delivery'] : null,
            'deliveryTripId' => !empty($o['delivery_trip_id']) ? (string)$o['delivery_trip_id'] : null,
            'returnedQtyOuters' => isset($o['returned_qty_outers']) ? (int)$o['returned_qty_outers'] : 0,
            'deliveryReturnReason' => !empty($o['delivery_return_reason']) ? (string)$o['delivery_return_reason'] : null,
            'applySankrantiOffer' => array_key_exists('apply_sankranti_offer', $o) && $o['apply_sankranti_offer'] !== null
                ? (bool)(int)$o['apply_sankranti_offer']
                : null,
            'createdAt' => iso_ist((string)$o['created_at']) ?? '',
            'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Outlet',
            'accountContactPerson' => ($acc && $acc['contact_person'] !== null) ? (string)$acc['contact_person'] : null,
            'accountZone' => $acc ? (string)$acc['zone'] : 'â€”',
            'accountAddress' => ($acc && $acc['address'] !== null) ? (string)$acc['address'] : null,
            'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
            'accountPhone' => $acc ? (string)$acc['phone'] : '',
            'accountLat' => $accLat,
            'accountLng' => $accLng,
            'repName' => format_order_rep_label($rep),
            'items' => $itemsByOrder[$o['id']] ?? [],
        ];
    };

    $formattedOrders = array_map($formatOrderRow, $dayOrders);
    $formattedPendingDispatchOrders = array_map($formatOrderRow, $pendingDispatchRows);
    $formattedDeliveryOrders = array_map($formatOrderRow, $deliveryOrdersRows);

    $leadMap = [];
    $formattedLeads = [];
    foreach ($leadsRows as $l) {
        $leadMap[(string)$l['id']] = $l;
        $formattedLeads[] = [
            'id' => (string)$l['id'],
            'businessName' => (string)$l['business_name'],
            'contactPerson' => $l['contact_person'] !== null ? (string)$l['contact_person'] : null,
            'phone' => (string)$l['phone'],
            'cityZone' => (string)$l['city_zone'],
            'leadType' => (string)$l['lead_type'],
            'optInSource' => (string)($l['opt_in_source'] ?? 'Cold_Scrape'),
            'source' => (string)$l['source'],
            'stage' => (string)$l['stage'],
            'nextFollowupDate' => $l['next_followup_date'] !== null ? (string)$l['next_followup_date'] : null,
            'competitorNotes' => $l['competitor_notes'] !== null ? (string)$l['competitor_notes'] : null,
            'createdAt' => iso_ist((string)$l['created_at']) ?? '',
        ];
    }

    $formattedLeadSamples = array_map(static function (array $ls) use ($leadMap, $productMap, $userMap): array {
        $lid = (string)$ls['lead_id'];
        $pid = (int)$ls['product_id'];
        $leadRow = $leadMap[$lid] ?? null;
        $prodRow = $productMap[$pid] ?? null;
        $logger = $ls['logged_by'] ? ($userMap[$ls['logged_by']] ?? null) : null;
        return [
            'id' => (int)$ls['id'],
            'sampleDate' => (string)$ls['sample_date'],
            'leadId' => $lid,
            'leadName' => $leadRow ? (string)$leadRow['business_name'] : 'Unknown Lead',
            'leadZone' => $leadRow ? (string)$leadRow['city_zone'] : '',
            'productId' => $pid,
            'productName' => $prodRow ? (string)$prodRow['product_name'] : "SKU #$pid",
            'fragrance' => (string)$ls['fragrance'],
            'sampleQty' => (int)$ls['sample_qty'],
            'unitLabel' => (string)($ls['unit_label'] ?? 'Sample Pack'),
            'notes' => $ls['notes'] !== null ? (string)$ls['notes'] : null,
            'loggedBy' => $ls['logged_by'] !== null ? (string)$ls['logged_by'] : null,
            'loggedByName' => $logger ? format_public_actor_name($logger) : 'Team Member',
            'createdAt' => iso_ist((string)$ls['created_at']) ?? '',
        ];
    }, $leadSamplesRows);

    $formattedShopSamples = array_map(
        static fn(array $ss): array => format_shop_sample_row($ss, $accountMap, $userMap),
        $shopSamplesRows
    );

    $formattedSurveys = array_map(static fn(array $s): array => [
        'id' => (int)$s['id'],
        'zone' => (string)$s['zone'],
        'competitorBrand' => (string)$s['competitor_brand'],
        'packSize' => (string)$s['pack_size'],
        'price' => (string)$s['price'],
        'scheme' => $s['scheme'] !== null ? (string)$s['scheme'] : null,
        'notes' => $s['notes'] !== null ? (string)$s['notes'] : null,
        'createdAt' => iso_ist((string)$s['created_at']) ?? '',
    ], $surveysRows);

    $formattedBeats = array_map(static function (array $b) use ($userMap, $mmUserIds, $canSeeMarketingManagerLocs): array {
        $rep = $userMap[$b['sales_rep_id']] ?? null;
        $hideMmLoc = !$canSeeMarketingManagerLocs && isset($mmUserIds[(string)$b['sales_rep_id']]);
        return [
            'id' => (int)$b['id'],
            'beatDate' => (string)$b['beat_date'],
            'salesRepId' => (string)$b['sales_rep_id'],
            'repName' => $rep ? (string)$rep['full_name'] : 'Sales Rep',
            'repPhone' => $rep ? (string)$rep['phone'] : '',
            'zoneName' => (string)$b['zone_name'],
            'targetVisits' => (int)$b['target_visits'],
            'targetConversions' => (int)$b['target_conversions'],
            'targetNewShops' => (int)$b['target_new_shops'],
            'targetRevenue' => isset($b['target_revenue']) ? (float)$b['target_revenue'] : 18450.0,
            'reportingCheckinAt' => iso_ist($b['reporting_checkin_at'] !== null ? (string)$b['reporting_checkin_at'] : null),
            'reportingLat' => (!$hideMmLoc && $b['reporting_lat'] !== null) ? (float)$b['reporting_lat'] : null,
            'reportingLng' => (!$hideMmLoc && $b['reporting_lng'] !== null) ? (float)$b['reporting_lng'] : null,
            'firstOutletCheckinAt' => iso_ist($b['first_outlet_checkin_at'] !== null ? (string)$b['first_outlet_checkin_at'] : null),
            'firstOutletPhotoUrl' => $b['first_outlet_photo_url'] !== null ? (string)$b['first_outlet_photo_url'] : null,
            'status' => (string)$b['status'],
            'assignedByName' => !empty($b['assigned_by']) && isset($userMap[(string)$b['assigned_by']])
                ? format_public_actor_name($userMap[(string)$b['assigned_by']])
                : null,
            'assignedAt' => iso_ist($b['assigned_at'] ?? null),
        ];
    }, $dayBeats);

    $formattedRawMaterials = array_map(static fn(array $r): array => [
        'id' => (int)$r['id'],
        'materialName' => (string)$r['material_name'],
        'unit' => (string)$r['unit'],
        'currentStock' => (string)$r['current_stock'],
        'minReorderLevel' => (string)$r['min_reorder_level'],
    ], $rawMatRows);

    $formattedBatches = array_map(static function (array $b) use ($productMap, $userMap): array {
        $pid = (int)$b['product_id'];
        $logger = $b['logged_by'] ? ($userMap[$b['logged_by']] ?? null) : null;
        return [
            'id' => (int)$b['id'],
            'batchDate' => (string)$b['batch_date'],
            'productId' => $pid,
            'productName' => $productMap[$pid]['product_name'] ?? "SKU #$pid",
            'fragrance' => (string)$b['fragrance'],
            'outersProduced' => (int)$b['outers_produced'],
            'wastageQty' => $b['wastage_qty'] !== null ? (string)$b['wastage_qty'] : null,
            'wastageNotes' => $b['wastage_notes'] !== null ? (string)$b['wastage_notes'] : null,
            'rawMaterialConsumed' => $b['raw_material_consumed'] !== null ? (string)$b['raw_material_consumed'] : null,
            'loggedByName' => $logger ? format_public_actor_name($logger, 'Factory') : 'Factory',
            'createdAt' => iso_ist((string)$b['created_at']) ?? '',
        ];
    }, $batchRows);

    $formattedOrderAuditLogs = [];
    if (in_array($role, ['superadmin', 'owner', 'admin', 'marketing_coordinator'], true)) {
        $auditRows = $pdo->query(
            'SELECT l.*, o.order_date, u.full_name AS actor_name, u.role AS actor_role, a.business_name AS account_name, r.full_name AS booked_by_name, r.role AS booked_by_role
             FROM (
               SELECT id, order_id, action_type, before_total, after_total, before_summary, after_summary, reason, acted_by, created_at
               FROM order_audit_logs
               ORDER BY created_at DESC, id DESC
               LIMIT 150
             ) l
             INNER JOIN orders o ON o.id = l.order_id
             LEFT JOIN accounts a ON a.id = o.account_id
             LEFT JOIN users r ON r.id = o.sales_rep_id
             LEFT JOIN users u ON u.id = l.acted_by
             ORDER BY l.created_at DESC, l.id DESC'
        )->fetchAll();
        foreach ($auditRows as $ar) {
            $rawActorRole = $ar['actor_role'] !== null ? (string)$ar['actor_role'] : '';
            $rawActorName = $ar['actor_name'] !== null ? (string)$ar['actor_name'] : 'Team';
            $rawBookedName = $ar['booked_by_name'] !== null ? (string)$ar['booked_by_name'] : 'Field Rep';
            $rawBookedRole = $ar['booked_by_role'] !== null ? (string)$ar['booked_by_role'] : 'sales_rep';
            $formattedOrderAuditLogs[] = [
                'id' => (int)$ar['id'],
                'orderId' => (string)$ar['order_id'],
                'orderDate' => (string)$ar['order_date'],
                'accountName' => $ar['account_name'] !== null ? (string)$ar['account_name'] : 'Outlet',
                'bookedByName' => $ar['booked_by_name'] !== null
                    ? format_order_rep_label(['full_name' => $rawBookedName, 'role' => $rawBookedRole])
                    : 'Field Rep',
                'actionType' => (string)$ar['action_type'],
                'beforeTotal' => (float)$ar['before_total'],
                'afterTotal' => (float)$ar['after_total'],
                'beforeSummary' => $ar['before_summary'] !== null ? (string)$ar['before_summary'] : null,
                'afterSummary' => $ar['after_summary'] !== null ? (string)$ar['after_summary'] : null,
                'reason' => $ar['reason'] !== null ? (string)$ar['reason'] : null,
                'actedByName' => ($rawActorRole === 'superadmin' || strcasecmp($rawActorName, 'Super Admin') === 0)
                    ? 'Marketing Coordinator'
                    : $rawActorName,
                'actedByRole' => $rawActorRole === 'superadmin' ? 'marketing_coordinator' : $rawActorRole,
                'createdAt' => iso_ist((string)$ar['created_at']) ?? '',
            ];
        }
    }

    $formattedRepLocations = [];
    if ($canSeeMap) {
        $locStmt = $pdo->prepare(
            'SELECT * FROM rep_location_logs WHERE ping_date = :d ORDER BY created_at ASC, id ASC'
        );
        $locStmt->execute([':d' => $dateIST]);
        foreach ($locStmt->fetchAll() as $loc) {
            $locUid = (string)$loc['user_id'];
            if (!$canSeeMarketingManagerLocs && isset($mmUserIds[$locUid])) {
                continue;
            }
            $uRow = $userMap[$locUid] ?? null;
            $formattedRepLocations[] = [
                'id' => (int)$loc['id'],
                'userId' => $locUid,
                'repName' => $uRow ? (string)$uRow['full_name'] : 'Field Rep',
                'pingDate' => (string)$loc['ping_date'],
                'lat' => (float)$loc['lat'],
                'lng' => (float)$loc['lng'],
                'accuracyM' => $loc['accuracy_m'] !== null ? (int)$loc['accuracy_m'] : null,
                'source' => (string)$loc['source'],
                'note' => isset($loc['note']) && $loc['note'] !== null ? (string)$loc['note'] : null,
                'createdAt' => iso_ist((string)$loc['created_at']) ?? '',
            ];
        }
    }

    $formattedB2bApps = [];
    try {
        if ($isAdminOrManager || $isMarketingManager) {
            $appRows = $pdo->query("SELECT * FROM account_applications ORDER BY FIELD(status, 'Pending', 'Approved', 'Rejected'), created_at DESC LIMIT 100")->fetchAll();
            $formattedB2bApps = array_map(static fn(array $r): array => format_account_application_row($r, $userMap), $appRows);
        } elseif ($isRep) {
            $appStmt = $pdo->prepare('SELECT * FROM account_applications WHERE requested_by = :uid ORDER BY created_at DESC LIMIT 50');
            $appStmt->execute([':uid' => $userId]);
            $formattedB2bApps = array_map(static fn(array $r): array => format_account_application_row($r, $userMap), $appStmt->fetchAll());
        }
    } catch (Throwable $e) {
        $formattedB2bApps = [];
    }

    $formattedDeliveryTrips = [];
    if ($isAdminOrManager || $isRouteStaff || $isAccountant) {
        try {
            $trStmt = $pdo->prepare('SELECT * FROM delivery_trips WHERE trip_date = :d ORDER BY created_at DESC');
            $trStmt->execute([':d' => $dateIST]);
            foreach ($trStmt->fetchAll() as $tr) {
                $drv = !empty($tr['driver_id']) ? ($userMap[(string)$tr['driver_id']] ?? null) : null;
                $ver = !empty($tr['verified_by']) ? ($userMap[(string)$tr['verified_by']] ?? null) : null;
                $formattedDeliveryTrips[] = [
                    'id' => (string)$tr['id'],
                    'tripDate' => (string)$tr['trip_date'],
                    'tripCode' => (string)$tr['trip_code'],
                    'zoneName' => (string)$tr['zone_name'],
                    'driverId' => !empty($tr['driver_id']) ? (string)$tr['driver_id'] : null,
                    'driverName' => $drv ? (string)$drv['full_name'] : 'Unassigned Driver',
                    'vehicleNo' => !empty($tr['vehicle_no']) ? (string)$tr['vehicle_no'] : null,
                    'status' => (string)$tr['status'],
                    'expectedCash' => (float)$tr['expected_cash'],
                    'actualCashHanded' => $tr['actual_cash_handed'] !== null ? (float)$tr['actual_cash_handed'] : null,
                    'handoverNotes' => !empty($tr['handover_notes']) ? (string)$tr['handover_notes'] : null,
                    'verifiedByName' => $ver ? format_public_actor_name($ver) : null,
                    'verifiedAt' => iso_ist($tr['verified_at'] ?? null),
                    'createdAt' => iso_ist((string)$tr['created_at']) ?? '',
                ];
            }
        } catch (Throwable $e) {
            $formattedDeliveryTrips = [];
        }
    }

    $formattedFieldFeedbacks = [];
    if (in_array($role, ['superadmin', 'owner'], true)) {
        ensure_field_feedbacks_table($pdo);
        try {
            $ffRows = $pdo->query(
                'SELECT ff.*, u.full_name AS author_name, u.role AS author_role, u.avatar_url AS author_avatar, a.business_name AS account_name
                 FROM field_feedbacks ff
                 INNER JOIN users u ON u.id = ff.submitted_by
                 LEFT JOIN accounts a ON a.id = ff.account_id
                 ORDER BY ff.created_at DESC
                 LIMIT 200'
            )->fetchAll();
            foreach ($ffRows as $ff) {
                $photos = json_decode((string)($ff['photo_urls'] ?? '[]'), true);
                $formattedFieldFeedbacks[] = [
                    'id' => (string)$ff['id'],
                    'feedbackDate' => (string)$ff['feedback_date'],
                    'submittedBy' => (string)$ff['submitted_by'],
                    'submittedByName' => (string)$ff['author_name'],
                    'submittedByRole' => (string)$ff['author_role'],
                    'submittedByAvatarUrl' => !empty($ff['author_avatar']) ? (string)$ff['author_avatar'] : null,
                    'accountId' => !empty($ff['account_id']) ? (string)$ff['account_id'] : null,
                    'accountName' => !empty($ff['account_name']) ? (string)$ff['account_name'] : null,
                    'zoneName' => !empty($ff['zone_name']) ? (string)$ff['zone_name'] : null,
                    'category' => (string)$ff['category'],
                    'otherSpecify' => !empty($ff['other_specify']) ? (string)$ff['other_specify'] : null,
                    'reviewText' => (string)$ff['review_text'],
                    'photoUrls' => is_array($photos) ? array_values($photos) : [],
                    'createdAt' => iso_ist((string)$ff['created_at']) ?? '',
                ];
            }
        } catch (Throwable $e) {
            $formattedFieldFeedbacks = [];
        }
    }

    $formattedRepBeatShops = [];
    if ($isAdminOrManager || $isMarketingManager || $isRep) {
        ensure_rep_beat_shops_table($pdo);
        try {
            if ($isRep) {
                $bsStmt = $pdo->prepare('SELECT * FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :uid ORDER BY sort_order ASC, id ASC');
                $bsStmt->execute([':d' => $dateIST, ':uid' => $userId]);
            } else {
                $bsStmt = $pdo->prepare('SELECT * FROM rep_beat_shops WHERE beat_date = :d ORDER BY sales_rep_id ASC, sort_order ASC, id ASC');
                $bsStmt->execute([':d' => $dateIST]);
            }
            foreach ($bsStmt->fetchAll() as $bs) {
                $rUser = $userMap[(string)$bs['sales_rep_id']] ?? null;
                $formattedRepBeatShops[] = [
                    'id' => (int)$bs['id'],
                    'beatDate' => (string)$bs['beat_date'],
                    'salesRepId' => (string)$bs['sales_rep_id'],
                    'repName' => $rUser ? (string)$rUser['full_name'] : 'Field Rep',
                    'sortOrder' => (int)$bs['sort_order'],
                    'shopName' => (string)$bs['shop_name'],
                    'phone' => $bs['phone'] !== null ? (string)$bs['phone'] : null,
                    'zoneName' => $bs['zone_name'] !== null ? (string)$bs['zone_name'] : null,
                    'accountTier' => $bs['account_tier'] !== null ? (string)$bs['account_tier'] : null,
                    'notes' => $bs['notes'] !== null ? (string)$bs['notes'] : null,
                    'matchedAccountId' => $bs['matched_account_id'] !== null ? (string)$bs['matched_account_id'] : null,
                    'createdAt' => iso_ist((string)$bs['created_at']) ?? '',
                ];
            }
        } catch (Throwable $e) {
            $formattedRepBeatShops = [];
        }
    }

    return [
        'currentUser' => format_user($currentUser),
        'dateIST' => $dateIST,
        'sankrantiOfferEnabled' => is_sankranti_offer_enabled_globally($pdo),
        'accountsTotalCount' => $accountsTotalCount,
        'users' => $formattedUsers,
        'products' => $formattedProducts,
        'sampleProducts' => $formattedSampleProducts,
        'prices' => $formattedPrices,
        'accounts' => $formattedAccounts,
        'b2bApplications' => $formattedB2bApps,
        'deliveryTrips' => $formattedDeliveryTrips,
        'fieldFeedbacks' => $formattedFieldFeedbacks,
        'repBeatShops' => $formattedRepBeatShops,
        'orders' => $formattedOrders,
        'pendingDispatchOrders' => $formattedPendingDispatchOrders,
        'deliveryOrders' => $formattedDeliveryOrders,
        'deliveryBacklogCount' => $deliveryBacklogCount,
        'leads' => $formattedLeads,
        'leadSamples' => $formattedLeadSamples,
        'shopSamples' => $formattedShopSamples,
        'competitorSurveys' => $formattedSurveys,
        'dailyBeats' => $formattedBeats,
        'orderAuditLogs' => $formattedOrderAuditLogs,
        'repLocations' => $formattedRepLocations,
        'stockSummary' => $stockSummary,
        'inventoryLedger' => $formattedLedger,
        'rawMaterials' => $formattedRawMaterials,
        'productionBatches' => $formattedBatches,
    ];
}

// Parse route relative to /api
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uriPath = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$route = preg_replace('#^/api/?#', '/', $uriPath);
if ($route === '') {
    $route = '/';
}

try {
    $pdo = get_pdo();

    // GET /api/health
    if ($method === 'GET' && $route === '/health') {
        $pdo->query('SELECT 1');
        json_response(200, [
            'ok' => true,
            'status' => 'healthy',
            'database' => 'connected',
            'dateIST' => today_ist(),
        ]);
    }

    // POST /api/auth/login (with brute-force rate limiting)
    if ($method === 'POST' && $route === '/auth/login') {
        $body = read_json_body();
        $identifier = trim((string)($body['identifier'] ?? $body['email'] ?? $body['phone'] ?? ''));
        $password = (string)($body['password'] ?? '');

        if ($identifier === '' || $password === '') {
            json_response(400, ['error' => 'Email or phone number and password are required.']);
        }

        $clientIp = get_client_ip();
        $identNorm = strtolower($identifier);
        $pdo->exec('DELETE FROM login_attempts WHERE failed_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE)');
        $rateStmt = $pdo->prepare(
            'SELECT
               SUM(CASE WHEN ip_address = :ip AND identifier = :ident THEN 1 ELSE 0 END) AS pair_fails,
               SUM(CASE WHEN ip_address = :ip2 THEN 1 ELSE 0 END) AS ip_fails
             FROM login_attempts
             WHERE failed_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)'
        );
        $rateStmt->execute([':ip' => $clientIp, ':ident' => $identNorm, ':ip2' => $clientIp]);
        $rateRow = $rateStmt->fetch();
        if ((int)($rateRow['pair_fails'] ?? 0) >= 8 || (int)($rateRow['ip_fails'] ?? 0) >= 25) {
            json_response(429, ['error' => 'Too many failed sign-in attempts from this network. Please wait 15 minutes and try again.']);
        }

        $stmt = $pdo->prepare(
            'SELECT * FROM users
             WHERE is_active = 1 AND (LOWER(email) = LOWER(:ident_email) OR phone = :ident_phone)
             LIMIT 1'
        );
        $stmt->execute([
            ':ident_email' => $identifier,
            ':ident_phone' => $identifier,
        ]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, (string)$user['password_hash'])) {
            $failIns = $pdo->prepare('INSERT INTO login_attempts (ip_address, identifier) VALUES (:ip, :ident)');
            $failIns->execute([':ip' => $clientIp, ':ident' => substr($identNorm, 0, 191)]);
            json_response(401, ['error' => 'Invalid email/phone or password.']);
        }

        $clrRate = $pdo->prepare('DELETE FROM login_attempts WHERE ip_address = :ip OR identifier = :ident');
        $clrRate->execute([':ip' => $clientIp, ':ident' => $identNorm]);

        // Purge expired sessions opportunistically
        $pdo->exec('DELETE FROM auth_sessions WHERE expires_at <= NOW()');

        $token = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $token);
        $ttlDays = (int)(get_config()['session_ttl_days'] ?? 14);

        $ins = $pdo->prepare(
            'INSERT INTO auth_sessions (token_hash, user_id, expires_at)
             VALUES (:hash, :uid, DATE_ADD(NOW(), INTERVAL :days DAY))'
        );
        $ins->bindValue(':hash', $tokenHash, PDO::PARAM_STR);
        $ins->bindValue(':uid', $user['id'], PDO::PARAM_STR);
        $ins->bindValue(':days', $ttlDays, PDO::PARAM_INT);
        $ins->execute();

        record_daily_login_activity($pdo, (string)$user['id'], true);

        json_response(200, [
            'token' => $token,
            'user' => format_user($user),
        ]);
    }

    // POST /api/auth/logout
    if ($method === 'POST' && $route === '/auth/logout') {
        $token = get_bearer_token();
        if ($token !== null) {
            $del = $pdo->prepare('DELETE FROM auth_sessions WHERE token_hash = :hash');
            $del->execute([':hash' => hash('sha256', $token)]);
        }
        json_response(200, ['ok' => true]);
    }

    // GET /api/auth/me
    if ($method === 'GET' && $route === '/auth/me') {
        $user = require_auth($pdo);
        json_response(200, ['user' => format_user($user)]);
    }

    // POST /api/auth/change-password
    if ($method === 'POST' && $route === '/auth/change-password') {
        $user = require_auth($pdo);
        $body = read_json_body();
        $currentPassword = (string)($body['currentPassword'] ?? '');
        $newPassword = (string)($body['newPassword'] ?? '');
        if ($currentPassword === '' || strlen($newPassword) < 6) {
            json_response(400, ['error' => 'Current password and a new password (min 6 chars) are required.']);
        }
        if (!password_verify($currentPassword, (string)$user['password_hash'])) {
            json_response(400, ['error' => 'Current password is incorrect.']);
        }
        $upd = $pdo->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
        $upd->execute([
            ':hash' => password_hash($newPassword, PASSWORD_DEFAULT),
            ':id' => $user['id'],
        ]);
        // Revoke all other sessions for this user while keeping the active session
        $currentToken = get_bearer_token();
        if ($currentToken !== null) {
            $delSess = $pdo->prepare('DELETE FROM auth_sessions WHERE user_id = :uid AND token_hash <> :hash');
            $delSess->execute([':uid' => $user['id'], ':hash' => hash('sha256', $currentToken)]);
        }
        json_response(200, ['ok' => true]);
    }

    // GET /api/bootstrap
    if ($method === 'GET' && $route === '/bootstrap') {
        $user = require_auth($pdo);
        $reqDate = (string)($_GET['date'] ?? today_ist());
        $dateIST = preg_match(DATE_RE, $reqDate) ? $reqDate : today_ist();
        json_response(200, get_bootstrap_data($pdo, $user, $dateIST));
    }

    // GET /api/delivery/orders?date=YYYY-MM-DD OR ?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
    if ($method === 'GET' && $route === '/delivery/orders') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager', 'accountant', 'dispatch', 'delivery']);
        $reqFrom = (string)($_GET['dateFrom'] ?? '');
        $reqTo = (string)($_GET['dateTo'] ?? '');
        if (preg_match(DATE_RE, $reqFrom) && preg_match(DATE_RE, $reqTo)) {
            if ($reqFrom > $reqTo) {
                [$reqFrom, $reqTo] = [$reqTo, $reqFrom];
            }
            $rangeStmt = $pdo->prepare(
                "SELECT * FROM orders
                 WHERE visit_outcome = 'Order Booked'
                   AND (
                     (order_date BETWEEN :from1 AND :to1)
                     OR (dispatch_status = 'Rescheduled' AND rescheduled_date BETWEEN :from2 AND :to2)
                   )
                 ORDER BY order_date DESC, created_at DESC
                 LIMIT 600"
            );
            $rangeStmt->execute([
                ':from1' => $reqFrom,
                ':to1' => $reqTo,
                ':from2' => $reqFrom,
                ':to2' => $reqTo,
            ]);
            $rows = $rangeStmt->fetchAll();
            $orders = [];
            if (count($rows) > 0) {
                $oIds = array_map(static fn($r) => (string)$r['id'], $rows);
                $ph = implode(',', array_fill(0, count($oIds), '?'));
                $rangePaymentStats = fetch_order_payment_stats($pdo, $oIds);
                $itemsStmt = $pdo->prepare("SELECT * FROM order_items WHERE order_id IN ($ph) ORDER BY id DESC");
                $itemsStmt->execute($oIds);
                $pRows = $pdo->query('SELECT id, product_name FROM products')->fetchAll();
                $pMap = [];
                foreach ($pRows as $p) {
                    $pMap[(int)$p['id']] = (string)$p['product_name'];
                }
                $itemsByOrd = [];
                foreach ($itemsStmt->fetchAll() as $it) {
                    $pid = (int)$it['product_id'];
                    $itemsByOrd[(string)$it['order_id']][] = [
                        'id' => (int)$it['id'],
                        'orderId' => (string)$it['order_id'],
                        'productId' => $pid,
                        'productName' => $pMap[$pid] ?? "SKU #$pid",
                        'fragrance' => (string)$it['fragrance'],
                        'qtyOuters' => (int)$it['qty_outers'],
                        'appliedRate' => (string)$it['applied_rate'],
                        'schemeApplied' => $it['scheme_applied'] !== null ? (string)$it['scheme_applied'] : null,
                        'lineTotal' => (string)$it['line_total'],
                    ];
                }
                $accIds = array_values(array_unique(array_map(static fn($r) => (string)$r['account_id'], $rows)));
                $accPh = implode(',', array_fill(0, count($accIds), '?'));
                $accStmt = $pdo->prepare("SELECT * FROM accounts WHERE id IN ($accPh)");
                $accStmt->execute($accIds);
                $accMap = [];
                foreach ($accStmt->fetchAll() as $a) {
                    $accMap[(string)$a['id']] = $a;
                }
                $uRows = $pdo->query('SELECT id, full_name, role FROM users')->fetchAll();
                $uMap = [];
                foreach ($uRows as $u) {
                    $uMap[(string)$u['id']] = format_order_rep_label($u);
                }
                foreach ($rows as $o) {
                    $acc = $accMap[(string)$o['account_id']] ?? null;
                    $accLat = ($acc && $acc['latitude'] !== null) ? (float)$acc['latitude'] : null;
                    $accLng = ($acc && $acc['longitude'] !== null) ? (float)$acc['longitude'] : null;
                    $chkLat = $o['checkin_lat'] !== null ? (float)$o['checkin_lat'] : null;
                    $chkLng = $o['checkin_lng'] !== null ? (float)$o['checkin_lng'] : null;
                    $remStr = trim((string)($o['remarks'] ?? ''));
                    $isRemote = str_starts_with($remStr, '[Phone Call Order]') || str_starts_with($remStr, '[Digital / Office Order]');
                    $geoDist = null;
                    $geoMismatch = false;
                    if ($accLat !== null && $accLng !== null && $chkLat !== null && $chkLng !== null && ($accLat != 0.0 || $accLng != 0.0)) {
                        $geoDist = haversine_meters($accLat, $accLng, $chkLat, $chkLng);
                        $geoMismatch = !$isRemote && $geoDist > 300;
                    }
                    $oid = (string)$o['id'];
                    $payStat = $rangePaymentStats['payments'][$oid] ?? null;
                    $invNo = $rangePaymentStats['invoices'][$oid] ?? null;
                    $orders[] = [
                        'id' => (string)$o['id'],
                        'orderDate' => (string)$o['order_date'],
                        'salesRepId' => (string)$o['sales_rep_id'],
                        'accountId' => (string)$o['account_id'],
                        'visitOutcome' => (string)$o['visit_outcome'],
                        'isRepeatOrder' => (bool)$o['is_repeat_order'],
                        'totalAmount' => (string)$o['total_amount'],
                        'originalTotalAmount' => isset($o['original_total_amount']) && $o['original_total_amount'] !== null ? (string)$o['original_total_amount'] : (string)$o['total_amount'],
                        'paymentMode' => (string)$o['payment_mode'],
                        'dispatchStatus' => (string)$o['dispatch_status'],
                        'approvalStatus' => (string)($o['approval_status'] ?? 'Approved'),
                        'approvedBy' => !empty($o['approved_by']) ? (string)$o['approved_by'] : null,
                        'approvedByName' => !empty($o['approved_by']) ? ($uMap[(string)$o['approved_by']] ?? null) : null,
                        'approvedAt' => iso_ist($o['approved_at'] ?? null),
                        'checkinLat' => $chkLat,
                        'checkinLng' => $chkLng,
                        'geoDistanceMeters' => $geoDist,
                        'geoMismatch' => $geoMismatch,
                        'photoUrl' => $o['photo_url'] !== null ? (string)$o['photo_url'] : null,
                        'remarks' => $o['remarks'] !== null ? (string)$o['remarks'] : null,
                        'rateChangeReason' => isset($o['rate_change_reason']) && $o['rate_change_reason'] !== null ? (string)$o['rate_change_reason'] : null,
                        'dispatchReason' => isset($o['dispatch_reason']) && $o['dispatch_reason'] !== null ? (string)$o['dispatch_reason'] : null,
                        'rescheduledDate' => isset($o['rescheduled_date']) && $o['rescheduled_date'] !== null ? (string)$o['rescheduled_date'] : null,
                        'collectedAmount' => $payStat ? (float)$payStat['amount'] : 0.0,
                        'collectedMode' => $payStat ? $payStat['mode'] : null,
                        'paymentVerificationStatus' => $payStat ? $payStat['status'] : null,
                        'invoiceNumber' => $invNo,
                        'customerAskedGstBill' => isset($o['customer_asked_gst_bill']) && $o['customer_asked_gst_bill'] !== null ? (bool)(int)$o['customer_asked_gst_bill'] : null,
                        'billGivenAtDelivery' => isset($o['bill_given_at_delivery']) && $o['bill_given_at_delivery'] !== null ? (bool)(int)$o['bill_given_at_delivery'] : null,
                        'deliveryTripId' => !empty($o['delivery_trip_id']) ? (string)$o['delivery_trip_id'] : null,
                        'returnedQtyOuters' => isset($o['returned_qty_outers']) ? (int)$o['returned_qty_outers'] : 0,
                        'deliveryReturnReason' => !empty($o['delivery_return_reason']) ? (string)$o['delivery_return_reason'] : null,
                        'createdAt' => iso_ist((string)$o['created_at']) ?? '',
                        'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Outlet',
                        'accountContactPerson' => ($acc && $acc['contact_person'] !== null) ? (string)$acc['contact_person'] : null,
                        'accountZone' => $acc ? (string)$acc['zone'] : 'â€”',
                        'accountAddress' => ($acc && $acc['address'] !== null) ? (string)$acc['address'] : null,
                        'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
                        'accountPhone' => $acc ? (string)$acc['phone'] : '',
                        'accountLat' => $accLat,
                        'accountLng' => $accLng,
                        'repName' => $uMap[(string)$o['sales_rep_id']] ?? 'Unknown Rep',
                        'items' => $itemsByOrd[(string)$o['id']] ?? [],
                    ];
                }
            }
            json_response(200, [
                'dateIST' => $reqTo,
                'dateFrom' => $reqFrom,
                'dateTo' => $reqTo,
                'orders' => $orders,
            ]);
        }
        $reqDate = (string)($_GET['date'] ?? today_ist());
        $dateIST = preg_match(DATE_RE, $reqDate) ? $reqDate : today_ist();
        $boot = get_bootstrap_data($pdo, $user, $dateIST);
        json_response(200, [
            'dateIST' => $dateIST,
            'orders' => $boot['deliveryOrders'] ?? [],
        ]);
    }

    // GET /api/tracking/live (Lightweight 60s Live Rep Map poll)
    if ($method === 'GET' && $route === '/tracking/live') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager']);

        $reqDate = (string)($_GET['date'] ?? today_ist());
        $dateIST = preg_match(DATE_RE, $reqDate) ? $reqDate : today_ist();
        $canSeeMmLocs = can_view_marketing_manager_locations((string)$user['role']);

        $uRows = $pdo->query("SELECT id, full_name, role FROM users WHERE role IN ('sales_rep', 'marketing_manager', 'marketing_manager_2')")->fetchAll();
        $uMap = [];
        $mmIds = [];
        foreach ($uRows as $ur) {
            $uid = (string)$ur['id'];
            $uMap[$uid] = (string)$ur['full_name'];
            if (is_marketing_manager_role((string)$ur['role'])) {
                $mmIds[$uid] = true;
            }
        }

        $locStmt = $pdo->prepare('SELECT * FROM rep_location_logs WHERE ping_date = :d ORDER BY created_at ASC, id ASC');
        $locStmt->execute([':d' => $dateIST]);
        $locs = [];
        foreach ($locStmt->fetchAll() as $loc) {
            $lUid = (string)$loc['user_id'];
            if (!$canSeeMmLocs && isset($mmIds[$lUid])) {
                continue;
            }
            $locs[] = [
                'id' => (int)$loc['id'],
                'userId' => $lUid,
                'repName' => $uMap[$lUid] ?? 'Field Rep',
                'pingDate' => (string)$loc['ping_date'],
                'lat' => (float)$loc['lat'],
                'lng' => (float)$loc['lng'],
                'accuracyM' => $loc['accuracy_m'] !== null ? (int)$loc['accuracy_m'] : null,
                'source' => (string)$loc['source'],
                'note' => isset($loc['note']) && $loc['note'] !== null ? (string)$loc['note'] : null,
                'createdAt' => iso_ist((string)$loc['created_at']) ?? '',
            ];
        }
        json_response(200, ['dateIST' => $dateIST, 'repLocations' => $locs]);
    }

    // GET /api/accounts (Paginated server search across all shops)
    if ($method === 'GET' && $route === '/accounts') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'sales_rep']);

        $q = trim((string)($_GET['q'] ?? ''));
        $tier = trim((string)($_GET['tier'] ?? 'all'));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 50)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));

        $where = [];
        $params = [];
        $includeInactive = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator'], true) && !empty($_GET['includeInactive']);
        if (!$includeInactive) {
            $where[] = 'is_active = 1';
        }
        if ($q !== '') {
            $where[] = '(business_name LIKE :q1 OR contact_person LIKE :q2 OR phone LIKE :q3 OR zone LIKE :q4 OR address LIKE :q5 OR COALESCE(gstin, \'\') LIKE :q6)';
            $like = '%' . $q . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
            $params[':q4'] = $like;
            $params[':q5'] = $like;
            $params[':q6'] = $like;
        }
        if ($tier !== 'all' && in_array($tier, VALID_TIERS, true)) {
            $where[] = 'account_type = :tier';
            $params[':tier'] = $tier;
        }
        $whereSql = count($where) > 0 ? ('WHERE ' . implode(' AND ', $where)) : '';

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM accounts $whereSql");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $sel = $pdo->prepare("SELECT * FROM accounts $whereSql ORDER BY business_name ASC LIMIT $limit OFFSET $offset");
        $sel->execute($params);
        $rows = $sel->fetchAll();

        $istTz = new DateTimeZone('Asia/Kolkata');
        $refDateObj = new DateTimeImmutable('today', $istTz);
        $stats = load_account_order_stats($pdo, array_map(static fn($a) => (string)$a['id'], $rows));
        $formatted = array_map(
            static fn($a) => format_account_row($a, $stats[(string)$a['id']] ?? null, $refDateObj, $istTz),
            $rows
        );
        json_response(200, ['accounts' => $formatted, 'total' => $total]);
    }

    // POST /api/utils/resolve-map-coords (Parse lat/lng or Google Maps links incl. maps.app.goo.gl)
    if ($method === 'POST' && $route === '/utils/resolve-map-coords') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager']);

        $body = read_json_body();
        $rawInput = trim((string)($body['input'] ?? $body['url'] ?? ''));
        if ($rawInput === '') {
            json_response(400, ['error' => 'Paste a Google Maps share link or coordinates (lat, lng).']);
        }
        $resolved = resolve_google_maps_coords($rawInput);
        if ($resolved === null) {
            json_response(422, ['error' => 'Could not extract valid latitude & longitude from that link or text. Try opening the pin in Google Maps and copying coordinates or Share link.']);
        }
        json_response(200, [
            'latitude' => $resolved['lat'],
            'longitude' => $resolved['lng'],
            'source' => $resolved['source'],
        ]);
    }

    if (handle_order_routes($pdo, $method, $route)) {
        return;
    }
    if (handle_field_routes($pdo, $method, $route)) {
        return;
    }
    if (handle_catalog_routes($pdo, $method, $route)) {
        return;
    }

    if (handle_accounting_routes($pdo, $method, $route)) {
        return;
    }

    json_response(404, ['error' => 'API endpoint not found.']);
} catch (Throwable $e) {
    error_log('Bliss CRM API error: ' . $e->getMessage());
    $isDuplicate = $e instanceof PDOException && str_contains($e->getMessage(), 'Duplicate entry');
    json_response(
        $isDuplicate ? 409 : 500,
        ['error' => $isDuplicate ? 'A record with this phone number or email already exists.' : 'Server error processing request.']
    );
}
