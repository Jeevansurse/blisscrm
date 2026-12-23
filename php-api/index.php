<?php
/**
 * Bliss Premium Agarbatti CRM - PHP + MariaDB API Router
 * Local DB-backed authentication (no external APIs / no Google OAuth).
 */
declare(strict_types=1);

date_default_timezone_set('Asia/Kolkata');

require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/accounting_routes.php';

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
        'isActive' => (bool)$u['is_active'],
    ];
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
        'zone' => (string)$a['zone'],
        'address' => $a['address'] !== null ? (string)$a['address'] : null,
        'potentialTier' => $a['potential_tier'] !== null ? (string)$a['potential_tier'] : null,
        'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
        'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
        'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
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
        'repName' => $rep ? (string)$rep['full_name'] : 'Field Rep',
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
        'loggedByName' => $logger ? (string)$logger['full_name'] : ($rep ? (string)$rep['full_name'] : 'Team Member'),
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
         WHERE entry_type = 'PAYMENT' AND order_id IN ($ph)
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
    $isAccountant = $role === 'accountant';
    $isRep = $role === 'sales_rep';
    $isProduction = $role === 'production';
    $isDispatch = $role === 'dispatch';
    $isDelivery = $role === 'delivery';
    $isRouteStaff = $isDelivery || $isDispatch;
    $canSeeMap = in_array($role, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'sales_manager'], true);

    // Role-scoped user directory (low-privilege roles do not receive admin PII)
    $usersRows = $pdo->query('SELECT * FROM users ORDER BY full_name ASC')->fetchAll();
    $userMap = [];
    $formattedUsers = [];
    foreach ($usersRows as $u) {
        $userMap[(string)$u['id']] = $u;
        if ($isAdminOrManager || $isAccountant || (string)$u['id'] === $userId) {
            $formattedUsers[] = format_user($u);
        } elseif ($isRep && (string)$u['role'] === 'sales_rep') {
            $formattedUsers[] = [
                'id' => (string)$u['id'],
                'uid' => null,
                'email' => null,
                'fullName' => (string)$u['full_name'],
                'phone' => '',
                'role' => (string)$u['role'],
                'assignedZone' => $u['assigned_zone'] !== null ? (string)$u['assigned_zone'] : null,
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
    if ($isAdminOrManager) {
        $ordersStmt = $pdo->prepare('SELECT * FROM orders WHERE order_date = :d ORDER BY created_at DESC');
        $ordersStmt->execute([':d' => $dateIST]);
        $dayOrders = $ordersStmt->fetchAll();
    } elseif ($isRep) {
        $ordersStmt = $pdo->prepare('SELECT * FROM orders WHERE order_date = :d AND sales_rep_id = :uid ORDER BY created_at DESC');
        $ordersStmt->execute([':d' => $dateIST, ':uid' => $userId]);
        $dayOrders = $ordersStmt->fetchAll();
    }

    $pendingDispatchRows = ($isAdminOrManager || $isProduction)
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

    // Smart zone-scoped & recent accounts (+ referenced order accounts)
    $accountsTotalCount = (int)$pdo->query('SELECT COUNT(*) FROM accounts')->fetchColumn();
    $accountMap = [];
    $formattedAccounts = [];
    $listedAccountsRows = [];

    if ($isAdminOrManager) {
        $listedAccountsRows = $pdo->query('SELECT * FROM accounts ORDER BY created_at DESC LIMIT 500')->fetchAll();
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
                 WHERE zone IN ($zPh)
                    OR DATE(created_at) = ?
                    OR created_by = ?
                 ORDER BY business_name ASC
                 LIMIT 300"
            );
            $accStmt->execute([...$repZones, $dateIST, $userId]);
            $listedAccountsRows = $accStmt->fetchAll();
        } else {
            $listedAccountsRows = $pdo->query('SELECT * FROM accounts ORDER BY created_at DESC LIMIT 200')->fetchAll();
        }
    }

    foreach ($listedAccountsRows as $a) {
        $accountMap[(string)$a['id']] = $a;
    }
    $shopSamplesRows = [];
    if ($isAdminOrManager) {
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

    $accountStats = ($isAdminOrManager || $isRep)
        ? load_account_order_stats($pdo, array_map(static fn($a) => (string)$a['id'], $listedAccountsRows))
        : [];
    foreach ($listedAccountsRows as $a) {
        $aid = (string)$a['id'];
        $formattedAccounts[] = format_account_row($a, $accountStats[$aid] ?? null, $refDateObj, $istTz);
    }

    // Role-scoped leads, samples & surveys (hidden for sales_rep & sales_manager)
    $canSeeLeads = in_array($role, ['superadmin', 'owner', 'admin', 'marketing_coordinator'], true);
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

    $formatOrderRow = static function (array $o) use ($accountMap, $userMap, $itemsByOrder, $orderPaymentStats): array {
        $oid = (string)$o['id'];
        $payStat = $orderPaymentStats['payments'][$oid] ?? null;
        $invNo = $orderPaymentStats['invoices'][$oid] ?? null;
        $acc = $accountMap[$o['account_id']] ?? null;
        $rep = $userMap[$o['sales_rep_id']] ?? null;
        $accLat = ($acc && $acc['latitude'] !== null) ? (float)$acc['latitude'] : null;
        $accLng = ($acc && $acc['longitude'] !== null) ? (float)$acc['longitude'] : null;
        $chkLat = $o['checkin_lat'] !== null ? (float)$o['checkin_lat'] : null;
        $chkLng = $o['checkin_lng'] !== null ? (float)$o['checkin_lng'] : null;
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
            'approvedByName' => $approver ? (string)$approver['full_name'] : null,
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
            'createdAt' => iso_ist((string)$o['created_at']) ?? '',
            'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Outlet',
            'accountContactPerson' => ($acc && $acc['contact_person'] !== null) ? (string)$acc['contact_person'] : null,
            'accountZone' => $acc ? (string)$acc['zone'] : '—',
            'accountAddress' => ($acc && $acc['address'] !== null) ? (string)$acc['address'] : null,
            'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
            'accountPhone' => $acc ? (string)$acc['phone'] : '',
            'accountLat' => $accLat,
            'accountLng' => $accLng,
            'repName' => $rep ? (string)$rep['full_name'] : 'Unknown Rep',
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
            'loggedByName' => $logger ? (string)$logger['full_name'] : 'Team Member',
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

    $formattedBeats = array_map(static function (array $b) use ($userMap): array {
        $rep = $userMap[$b['sales_rep_id']] ?? null;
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
            'reportingLat' => $b['reporting_lat'] !== null ? (float)$b['reporting_lat'] : null,
            'reportingLng' => $b['reporting_lng'] !== null ? (float)$b['reporting_lng'] : null,
            'firstOutletCheckinAt' => iso_ist($b['first_outlet_checkin_at'] !== null ? (string)$b['first_outlet_checkin_at'] : null),
            'firstOutletPhotoUrl' => $b['first_outlet_photo_url'] !== null ? (string)$b['first_outlet_photo_url'] : null,
            'status' => (string)$b['status'],
            'assignedByName' => !empty($b['assigned_by']) && isset($userMap[(string)$b['assigned_by']])
                ? (string)$userMap[(string)$b['assigned_by']]['full_name']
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
            'loggedByName' => $logger ? (string)$logger['full_name'] : 'Factory',
            'createdAt' => iso_ist((string)$b['created_at']) ?? '',
        ];
    }, $batchRows);

    $formattedOrderAuditLogs = [];
    if ($isAdminOrManager) {
        $auditRows = $pdo->query(
            'SELECT l.*, o.order_date, u.full_name AS actor_name, u.role AS actor_role, a.business_name AS account_name, r.full_name AS booked_by_name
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
            $formattedOrderAuditLogs[] = [
                'id' => (int)$ar['id'],
                'orderId' => (string)$ar['order_id'],
                'orderDate' => (string)$ar['order_date'],
                'accountName' => $ar['account_name'] !== null ? (string)$ar['account_name'] : 'Outlet',
                'bookedByName' => $ar['booked_by_name'] !== null ? (string)$ar['booked_by_name'] : 'Field Rep',
                'actionType' => (string)$ar['action_type'],
                'beforeTotal' => (float)$ar['before_total'],
                'afterTotal' => (float)$ar['after_total'],
                'beforeSummary' => $ar['before_summary'] !== null ? (string)$ar['before_summary'] : null,
                'afterSummary' => $ar['after_summary'] !== null ? (string)$ar['after_summary'] : null,
                'reason' => $ar['reason'] !== null ? (string)$ar['reason'] : null,
                'actedByName' => $ar['actor_name'] !== null ? (string)$ar['actor_name'] : 'Team',
                'actedByRole' => $ar['actor_role'] !== null ? (string)$ar['actor_role'] : '',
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
            $uRow = $userMap[(string)$loc['user_id']] ?? null;
            $formattedRepLocations[] = [
                'id' => (int)$loc['id'],
                'userId' => (string)$loc['user_id'],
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

    return [
        'currentUser' => format_user($currentUser),
        'dateIST' => $dateIST,
        'accountsTotalCount' => $accountsTotalCount,
        'users' => $formattedUsers,
        'products' => $formattedProducts,
        'sampleProducts' => $formattedSampleProducts,
        'prices' => $formattedPrices,
        'accounts' => $formattedAccounts,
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
            'SELECT COUNT(*) FROM login_attempts WHERE failed_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE) AND (ip_address = :ip OR identifier = :ident)'
        );
        $rateStmt->execute([':ip' => $clientIp, ':ident' => $identNorm]);
        if ((int)$rateStmt->fetchColumn() >= 8) {
            json_response(429, ['error' => 'Too many failed sign-in attempts. Please wait 15 minutes and try again.']);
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
                $uRows = $pdo->query('SELECT id, full_name FROM users')->fetchAll();
                $uMap = [];
                foreach ($uRows as $u) {
                    $uMap[(string)$u['id']] = (string)$u['full_name'];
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
                        'createdAt' => iso_ist((string)$o['created_at']) ?? '',
                        'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Outlet',
                        'accountContactPerson' => ($acc && $acc['contact_person'] !== null) ? (string)$acc['contact_person'] : null,
                        'accountZone' => $acc ? (string)$acc['zone'] : '—',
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

    // GET /api/tracking/live (Lightweight 60s Live Rep Map poll for Chairman/Admin/Coordinator/Sales Manager)
    if ($method === 'GET' && $route === '/tracking/live') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'sales_manager']);

        $reqDate = (string)($_GET['date'] ?? today_ist());
        $dateIST = preg_match(DATE_RE, $reqDate) ? $reqDate : today_ist();

        $uRows = $pdo->query("SELECT id, full_name FROM users WHERE role = 'sales_rep'")->fetchAll();
        $uMap = [];
        foreach ($uRows as $ur) {
            $uMap[(string)$ur['id']] = (string)$ur['full_name'];
        }

        $locStmt = $pdo->prepare('SELECT * FROM rep_location_logs WHERE ping_date = :d ORDER BY created_at ASC, id ASC');
        $locStmt->execute([':d' => $dateIST]);
        $locs = [];
        foreach ($locStmt->fetchAll() as $loc) {
            $locs[] = [
                'id' => (int)$loc['id'],
                'userId' => (string)$loc['user_id'],
                'repName' => $uMap[(string)$loc['user_id']] ?? 'Field Rep',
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
        require_roles($user, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'sales_manager', 'sales_rep']);

        $q = trim((string)($_GET['q'] ?? ''));
        $tier = trim((string)($_GET['tier'] ?? 'all'));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 50)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));

        $where = [];
        $params = [];
        if ($q !== '') {
            $where[] = '(business_name LIKE :q1 OR contact_person LIKE :q2 OR phone LIKE :q3 OR zone LIKE :q4 OR address LIKE :q5)';
            $like = '%' . $q . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
            $params[':q4'] = $like;
            $params[':q5'] = $like;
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

    // POST /api/orders
    if ($method === 'POST' && $route === '/orders') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep']);

        $body = read_json_body();
        $idempotencyKey = isset($body['idempotencyKey']) && is_string($body['idempotencyKey'])
            ? substr(trim($body['idempotencyKey']), 0, 100)
            : null;
        if ($idempotencyKey === '') {
            $idempotencyKey = null;
        }
        $salesRepId = $user['role'] === 'sales_rep'
            ? (string)$user['id']
            : (string)($body['salesRepId'] ?? '');
        $accountId = (string)($body['accountId'] ?? '');
        $visitOutcome = (string)($body['visitOutcome'] ?? '');
        $items = is_array($body['items'] ?? null) ? $body['items'] : [];

        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid sales representative is required.']);
        }
        $repCheck = $pdo->prepare('SELECT id FROM users WHERE id = :id AND is_active = 1 LIMIT 1');
        $repCheck->execute([':id' => $salesRepId]);
        if (!$repCheck->fetch()) {
            json_response(400, ['error' => 'Selected sales representative is inactive or not found.']);
        }
        if (!preg_match(UUID_RE, $accountId)) {
            json_response(400, ['error' => 'Valid outlet/party is required.']);
        }
        if (!in_array($visitOutcome, VALID_OUTCOMES, true)) {
            json_response(400, ['error' => 'Invalid visit outcome.']);
        }
        if ($visitOutcome === 'Order Booked' && count($items) === 0) {
            json_response(400, ['error' => 'Add at least one SKU to the order cart before submitting.']);
        }

        if ($idempotencyKey !== null) {
            $dupStmt = $pdo->prepare('SELECT * FROM orders WHERE idempotency_key = :k LIMIT 1');
            $dupStmt->execute([':k' => $idempotencyKey]);
            $existingOrder = $dupStmt->fetch();
            if ($existingOrder) {
                json_response(200, ['order' => $existingOrder, 'deduplicated' => true]);
            }
        }

        $safePhoto = validate_photo_url($body['photoUrl'] ?? null, 'visit');
        $rawDate = $body['orderDate'] ?? null;
        $orderDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();

        $accStmt = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
        $accStmt->execute([':id' => $accountId]);
        $account = $accStmt->fetch();
        if (!$account) {
            json_response(400, ['error' => 'Selected outlet account was not found.']);
        }

        $tier = (string)$account['account_type'];
        $computedTotal = 0.0;
        $validatedItems = [];
        $moqTag = '';
        $sankrantiTag = '';
        if ($visitOutcome === 'Order Booked') {
            $effectiveTier = $tier;
            if ($tier === 'wholesaler') {
                [, $wholesalerSubtotal] = compute_validated_order_items($pdo, $items, 'wholesaler');
                $priorStmt = $pdo->prepare(
                    "SELECT COUNT(*) FROM orders
                     WHERE account_id = :aid AND visit_outcome = 'Order Booked' AND dispatch_status != 'Cancelled'"
                );
                $priorStmt->execute([':aid' => $accountId]);
                $bookedOrderCount = (int)$priorStmt->fetchColumn();
                $moqStatus = evaluate_wholesaler_moq($tier, $bookedOrderCount, $wholesalerSubtotal);
                $effectiveTier = $moqStatus['effectivePricingTier'];
                if (!$moqStatus['qualified']) {
                    $moqReqFmt = number_format($moqStatus['moqRequired'], 0);
                    $moqTag = $moqStatus['isTrialOrder']
                        ? "Wholesaler MOQ: Below ₹{$moqReqFmt} Trial Min — Retailer Rate Applied"
                        : "Wholesaler MOQ: Below ₹{$moqReqFmt} Regular Min — Retailer Rate Applied";
                } elseif ($moqStatus['isTrialOrder']) {
                    $moqTag = 'Wholesaler MOQ: 1-Time Trial Qualified (₹5,000+)';
                }
            }
            [$validatedItems, $computedTotal] = compute_validated_order_items($pdo, $items, $effectiveTier);
            $sankranti = calculate_sankranti_offer($tier, $orderDate, $validatedItems);
            if ($sankranti['totalFreeLatkanPcs'] > 0) {
                $sankrantiTag = $sankranti['summaryLabel'];
            }
        }

        $orderId = uuidv4();
        $isRepeat = !empty($body['isRepeatOrder']) ? 1 : 0;
        $paymentMode = is_string($body['paymentMode'] ?? null) ? substr($body['paymentMode'], 0, 40) : 'Cash';
        $dispatchStatus = $visitOutcome === 'Order Booked' ? 'Pending' : 'Cancelled';
        $approvalStatus = $visitOutcome === 'Order Booked' ? 'Pending Approval' : 'Approved';
        $canRemoteAnyLocation = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator'], true);
        $orderChannel = isset($body['orderChannel']) && is_string($body['orderChannel'])
            ? trim($body['orderChannel'])
            : 'Field Visit';
        $isDigitalOrPhoneRemote = $canRemoteAnyLocation && in_array($orderChannel, ['Phone Call', 'Digital / Office'], true);

        if ($isDigitalOrPhoneRemote) {
            $gpsPair = is_valid_gps_pair($body['checkinLat'] ?? null, $body['checkinLng'] ?? null);
            $checkinLat = $gpsPair ? $gpsPair[0] : null;
            $checkinLng = $gpsPair ? $gpsPair[1] : null;
        } else {
            [$checkinLat, $checkinLng] = assert_valid_gps(
                $body['checkinLat'] ?? null,
                $body['checkinLng'] ?? null,
                'Live GPS coordinates are required for all shop visits and orders. Please enable GPS location and try again.'
            );
        }
        $remarksText = isset($body['remarks']) && is_string($body['remarks']) ? trim($body['remarks']) : '';
        if ($orderChannel === 'Phone Call' && !str_starts_with($remarksText, '[Phone Call Order]')) {
            $remarksText = $remarksText !== '' ? "[Phone Call Order] {$remarksText}" : '[Phone Call Order]';
        } elseif ($orderChannel === 'Digital / Office' && !str_starts_with($remarksText, '[Digital / Office Order]')) {
            $remarksText = $remarksText !== '' ? "[Digital / Office Order] {$remarksText}" : '[Digital / Office Order]';
        }
        if ($moqTag !== '') {
            $remarksText = append_unique_remark_tag($remarksText, 'Wholesaler MOQ:', $moqTag);
        }
        if ($sankrantiTag !== '') {
            $remarksText = append_unique_remark_tag($remarksText, 'Sankranti Offer:', $sankrantiTag);
        }
        $remarks = $remarksText !== '' ? substr($remarksText, 0, 500) : null;

        $pdo->beginTransaction();
        try {
            $insOrder = $pdo->prepare(
                'INSERT INTO orders (id, idempotency_key, order_date, sales_rep_id, account_id, visit_outcome, is_repeat_order, total_amount, original_total_amount, payment_mode, dispatch_status, approval_status, checkin_lat, checkin_lng, photo_url, remarks)
                 VALUES (:id, :idem, :odate, :rep, :acc, :outcome, :repeat_ord, :total, :orig_total, :pay, :disp, :appr, :lat, :lng, :photo, :remarks)'
            );
            $insOrder->execute([
                ':id' => $orderId,
                ':idem' => $idempotencyKey,
                ':odate' => $orderDate,
                ':rep' => $salesRepId,
                ':acc' => $accountId,
                ':outcome' => $visitOutcome,
                ':repeat_ord' => $isRepeat,
                ':total' => number_format($computedTotal, 2, '.', ''),
                ':orig_total' => number_format($computedTotal, 2, '.', ''),
                ':pay' => $paymentMode,
                ':disp' => $dispatchStatus,
                ':appr' => $approvalStatus,
                ':lat' => $checkinLat,
                ':lng' => $checkinLng,
                ':photo' => $safePhoto,
                ':remarks' => $remarks,
            ]);

            $gpsAccuracy = isset($body['gpsAccuracyMeters']) && is_numeric($body['gpsAccuracyMeters'])
                ? (float)$body['gpsAccuracyMeters']
                : null;
            if (
                $visitOutcome === 'Order Booked' &&
                !$isDigitalOrPhoneRemote &&
                $account['latitude'] === null &&
                $checkinLat !== null &&
                $checkinLng !== null &&
                ($gpsAccuracy === null || $gpsAccuracy <= 50.0)
            ) {
                $pdo->prepare(
                    'UPDATE accounts SET latitude = :lat, longitude = :lng WHERE id = :id AND latitude IS NULL'
                )->execute([
                    ':lat' => $checkinLat,
                    ':lng' => $checkinLng,
                    ':id' => $accountId,
                ]);
            }

            if ($visitOutcome === 'Order Booked' && count($validatedItems) > 0) {
                $insItem = $pdo->prepare(
                    'INSERT INTO order_items (order_id, product_id, fragrance, qty_outers, applied_rate, scheme_applied, line_total)
                     VALUES (:oid, :pid, :frag, :qty, :rate, :scheme, :total)'
                );
                $insLedger = $pdo->prepare(
                    'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
                     VALUES (:pid, :frag, "RESERVED_ORDER", :qty, :note)'
                );
                $shortId = substr($orderId, 0, 8);
                foreach ($validatedItems as $it) {
                    $insItem->execute([
                        ':oid' => $orderId,
                        ':pid' => $it['product_id'],
                        ':frag' => $it['fragrance'],
                        ':qty' => $it['qty_outers'],
                        ':rate' => $it['applied_rate'],
                        ':scheme' => $it['scheme_applied'],
                        ':total' => $it['line_total'],
                    ]);
                    $insLedger->execute([
                        ':pid' => $it['product_id'],
                        ':frag' => $it['fragrance'],
                        ':qty' => $it['qty_outers'],
                        ':note' => "Reserved for {$account['business_name']} (Order $shortId)",
                    ]);
                }

                if ($isRepeat === 1 && !(bool)$account['is_repeat_customer']) {
                    $updAcc = $pdo->prepare('UPDATE accounts SET is_repeat_customer = 1 WHERE id = :id');
                    $updAcc->execute([':id' => $accountId]);
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $fetchStmt = $pdo->prepare('SELECT * FROM orders WHERE id = :id');
        $fetchStmt->execute([':id' => $orderId]);
        json_response(201, ['order' => $fetchStmt->fetch(), 'deduplicated' => false]);
    }

    // PATCH /api/orders/:id (Order rate/item edit & optional approval for Super Admin / Coordinator / Sales Manager / Accountant / Chairman)
    if ($method === 'PATCH' && preg_match('#^/orders/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_manager', 'accountant', 'owner']);

        $orderId = $m[1];
        $body = read_json_body();
        $items = is_array($body['items'] ?? null) ? $body['items'] : [];
        if (!preg_match(UUID_RE, $orderId) || count($items) === 0) {
            json_response(400, ['error' => 'Valid order ID and at least one line item are required.']);
        }
        $markApproved = !empty($body['approve']) || (($body['approvalStatus'] ?? '') === 'Approved');

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1');
            $sel->execute([':id' => $orderId]);
            $existing = $sel->fetch();
            if (!$existing) {
                $pdo->rollBack();
                json_response(404, ['error' => 'Order not found.']);
            }
            $isSuperOverrideRole = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator'], true);
            $isDeliveredEdit = $existing['dispatch_status'] === 'Delivered';
            $allowedEditStatuses = $isSuperOverrideRole
                ? ['Pending', 'Dispatched', 'Rescheduled', 'Delivered']
                : ['Pending', 'Dispatched', 'Rescheduled'];
            if ($existing['visit_outcome'] !== 'Order Booked' || !in_array($existing['dispatch_status'], $allowedEditStatuses, true)) {
                $pdo->rollBack();
                json_response(
                    400,
                    [
                        'error' => $isDeliveredEdit
                            ? 'Delivered orders can only be adjusted by Super Admin or Marketing Coordinator.'
                            : 'Only Pending, Rescheduled, or Dispatched booked orders can have rates/items updated.',
                    ]
                );
            }

            $accStmt = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
            $accStmt->execute([':id' => $existing['account_id']]);
            $account = $accStmt->fetch();
            $tier = $account ? (string)$account['account_type'] : 'retailer';

            [$validatedItems, $computedTotal] = compute_validated_order_items($pdo, $items, $tier, true);
            if (count($validatedItems) === 0) {
                $pdo->rollBack();
                json_response(400, ['error' => 'Provide at least one valid SKU item.']);
            }

            $oldItemsStmt = $pdo->prepare('SELECT * FROM order_items WHERE order_id = :oid');
            $oldItemsStmt->execute([':oid' => $orderId]);
            $oldItems = $oldItemsStmt->fetchAll();

            $prodNameRows = $pdo->query('SELECT id, product_name FROM products')->fetchAll();
            $pNames = [];
            foreach ($prodNameRows as $pn) {
                $pNames[(int)$pn['id']] = (string)$pn['product_name'];
            }
            $fmtSummary = static function (array $rows) use ($pNames): string {
                return implode('; ', array_map(static function ($r) use ($pNames) {
                    $pid = (int)$r['product_id'];
                    $name = $pNames[$pid] ?? ("SKU #$pid");
                    return sprintf('%s (%s) x%d @ Rs.%s', $name, (string)$r['fragrance'], (int)$r['qty_outers'], (string)$r['applied_rate']);
                }, $rows));
            };
            $beforeTotal = round((float)$existing['total_amount'], 2);
            $afterTotal = round($computedTotal, 2);
            $beforeSummary = $fmtSummary($oldItems);
            $afterSummary = $fmtSummary($validatedItems);

            $extraCollectedAmount = ($isDeliveredEdit && $isSuperOverrideRole && isset($body['extraCollectedAmount']) && is_numeric($body['extraCollectedAmount']))
                ? round(max(0.0, (float)$body['extraCollectedAmount']), 2)
                : 0.0;
            $ratesOrItemsChanged = ($beforeSummary !== $afterSummary) || abs($afterTotal - $beforeTotal) > 0.009;
            $needsReason = $ratesOrItemsChanged || $extraCollectedAmount > 0.0;
            $rateChangeReason = '';
            if (isset($body['rateChangeReason']) && is_string($body['rateChangeReason'])) {
                $rateChangeReason = substr(trim($body['rateChangeReason']), 0, 500);
            } elseif (isset($body['reason']) && is_string($body['reason'])) {
                $rateChangeReason = substr(trim($body['reason']), 0, 500);
            }
            if ($needsReason && strlen($rateChangeReason) < 3) {
                $pdo->rollBack();
                json_response(400, ['error' => 'Please enter a reason note explaining the rate, quantity, or cash adjustment.']);
            }
            if ($ratesOrItemsChanged) {
                $invCheck = $pdo->prepare("SELECT doc_number FROM invoices WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled' LIMIT 1");
                $invCheck->execute([':oid' => $orderId]);
                $issuedInv = $invCheck->fetch();
                if ($issuedInv) {
                    $pdo->rollBack();
                    json_response(400, ['error' => "Tax Invoice {$issuedInv['doc_number']} is already issued for this order. Cancel that invoice first or issue a Credit Note for the difference."]);
                }
            }

            $shortId = substr($orderId, 0, 8);
            $ledgerType = in_array($existing['dispatch_status'], ['Dispatched', 'Delivered'], true)
                ? 'OUT_DISPATCH'
                : 'RESERVED_ORDER';
            $insLedger = $pdo->prepare(
                'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
                 VALUES (:pid, :frag, :mtype, :qty, :note)'
            );
            foreach ($oldItems as $old) {
                $insLedger->execute([
                    ':pid' => $old['product_id'],
                    ':frag' => $old['fragrance'],
                    ':mtype' => $ledgerType,
                    ':qty' => -(int)$old['qty_outers'],
                    ':note' => "Order edit reversal (Order $shortId)",
                ]);
            }

            $pdo->prepare('DELETE FROM order_items WHERE order_id = :oid')->execute([':oid' => $orderId]);

            $insItem = $pdo->prepare(
                'INSERT INTO order_items (order_id, product_id, fragrance, qty_outers, applied_rate, scheme_applied, line_total)
                 VALUES (:oid, :pid, :frag, :qty, :rate, :scheme, :total)'
            );
            foreach ($validatedItems as $it) {
                $insItem->execute([
                    ':oid' => $orderId,
                    ':pid' => $it['product_id'],
                    ':frag' => $it['fragrance'],
                    ':qty' => $it['qty_outers'],
                    ':rate' => $it['applied_rate'],
                    ':scheme' => $it['scheme_applied'],
                    ':total' => $it['line_total'],
                ]);
                $insLedger->execute([
                    ':pid' => $it['product_id'],
                    ':frag' => $it['fragrance'],
                    ':mtype' => $ledgerType,
                    ':qty' => $it['qty_outers'],
                    ':note' => "Updated order line (Order $shortId)",
                ]);
            }

            $remarks = array_key_exists('remarks', $body) && is_string($body['remarks'])
                ? substr(trim($body['remarks']), 0, 500)
                : (string)($existing['remarks'] ?? '');
            $sankranti = calculate_sankranti_offer($tier, (string)$existing['order_date'], $validatedItems);
            $remarks = append_unique_remark_tag($remarks, 'Sankranti Offer:', $sankranti['summaryLabel']);
            $remarks = substr($remarks, 0, 500);
            $reasonToSave = $rateChangeReason !== '' ? $rateChangeReason : ($existing['rate_change_reason'] ?? null);
            if ($markApproved) {
                $updOrder = $pdo->prepare(
                    'UPDATE orders
                     SET total_amount = :total, remarks = :remarks, rate_change_reason = :rreason, approval_status = "Approved", approved_by = :uid, approved_at = NOW()
                     WHERE id = :id'
                );
                $updOrder->execute([
                    ':total' => number_format($computedTotal, 2, '.', ''),
                    ':remarks' => ($remarks !== null && $remarks !== '') ? $remarks : null,
                    ':rreason' => ($reasonToSave !== null && $reasonToSave !== '') ? $reasonToSave : null,
                    ':uid' => $user['id'],
                    ':id' => $orderId,
                ]);
            } else {
                $updOrder = $pdo->prepare(
                    'UPDATE orders SET total_amount = :total, remarks = :remarks, rate_change_reason = :rreason WHERE id = :id'
                );
                $updOrder->execute([
                    ':total' => number_format($computedTotal, 2, '.', ''),
                    ':remarks' => ($remarks !== null && $remarks !== '') ? $remarks : null,
                    ':rreason' => ($reasonToSave !== null && $reasonToSave !== '') ? $reasonToSave : null,
                    ':id' => $orderId,
                ]);
            }

            $actionType = $isDeliveredEdit
                ? 'POST_DELIVERY_ADJUSTED'
                : ($markApproved
                    ? ($ratesOrItemsChanged ? 'RATES_EDITED_AND_APPROVED' : 'APPROVED')
                    : 'RATES_EDITED');
            $auditReason = $rateChangeReason;
            if ($isDeliveredEdit && $extraCollectedAmount > 0.0) {
                $paidStmt = $pdo->prepare(
                    "SELECT COALESCE(SUM(amount), 0)
                     FROM party_payments
                     WHERE order_id = :oid AND entry_type = 'PAYMENT' AND verification_status != 'Rejected'"
                );
                $paidStmt->execute([':oid' => $orderId]);
                $alreadyPaid = (float)$paidStmt->fetchColumn();
                if ($alreadyPaid + $extraCollectedAmount > $computedTotal + 1.0) {
                    $pdo->rollBack();
                    json_response(400, [
                        'error' => 'Total collected (Rs.' . number_format($alreadyPaid + $extraCollectedAmount, 2) . ') exceeds updated order total (Rs.' . number_format($computedTotal, 2) . '). Increase delivered quantities first.',
                    ]);
                }
                $extraMode = isset($body['extraCollectedMode']) && in_array((string)$body['extraCollectedMode'], VALID_PAYMENT_MODES, true)
                    ? (string)$body['extraCollectedMode']
                    : 'Cash';
                $extraDateRaw = $body['extraCollectionDate'] ?? null;
                $extraDate = (is_string($extraDateRaw) && preg_match(DATE_RE, $extraDateRaw)) ? $extraDateRaw : today_ist();
                $verifyNow = !empty($body['verifyExtraPayment']);
                $pdo->prepare(
                    'INSERT INTO party_payments
                     (payment_date, account_id, order_id, entry_type, payment_mode, amount, notes, verification_status, collected_by, verified_by)
                     VALUES (:pdate, :aid, :oid, "PAYMENT", :pmode, :amt, :notes, :vst, :uid, :vid)'
                )->execute([
                    ':pdate' => $extraDate,
                    ':aid' => (string)$existing['account_id'],
                    ':oid' => $orderId,
                    ':pmode' => $extraMode,
                    ':amt' => number_format($extraCollectedAmount, 2, '.', ''),
                    ':notes' => substr("[Post-Delivery Override] {$rateChangeReason}", 0, 500),
                    ':vst' => $verifyNow ? 'Verified' : 'Pending Verification',
                    ':uid' => $user['id'],
                    ':vid' => $verifyNow ? $user['id'] : null,
                ]);
                $auditReason = trim($rateChangeReason . " | +Rs.{$extraCollectedAmount} ({$extraMode}" . ($verifyNow ? ', Verified' : ', Pending') . ')');
            }
            $insAudit = $pdo->prepare(
                'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, before_summary, after_summary, reason, acted_by)
                 VALUES (:oid, :act, :btot, :atot, :bsum, :asum, :reason, :uid)'
            );
            $insAudit->execute([
                ':oid' => $orderId,
                ':act' => $actionType,
                ':btot' => number_format($beforeTotal, 2, '.', ''),
                ':atot' => number_format($afterTotal, 2, '.', ''),
                ':bsum' => $beforeSummary !== '' ? $beforeSummary : null,
                ':asum' => $afterSummary !== '' ? $afterSummary : null,
                ':reason' => $auditReason !== '' ? $auditReason : null,
                ':uid' => $user['id'],
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $fetchStmt = $pdo->prepare('SELECT * FROM orders WHERE id = :id');
        $fetchStmt->execute([':id' => $orderId]);
        json_response(200, $fetchStmt->fetch() ?: []);
    }

    // PATCH /api/orders/:id/approve (1-click approval without altering line items)
    if ($method === 'PATCH' && preg_match('#^/orders/([^/]+)/approve$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_manager', 'accountant', 'owner']);
        $orderId = $m[1];
        if (!preg_match(UUID_RE, $orderId)) {
            json_response(400, ['error' => 'Invalid order ID.']);
        }
        $body = read_json_body();
        $reason = isset($body['reason']) && is_string($body['reason']) ? substr(trim($body['reason']), 0, 500) : '';

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1');
            $sel->execute([':id' => $orderId]);
            $existing = $sel->fetch();
            if (!$existing) {
                $pdo->rollBack();
                json_response(404, ['error' => 'Order not found.']);
            }
            if ($existing['visit_outcome'] !== 'Order Booked' || $existing['dispatch_status'] === 'Cancelled') {
                $pdo->rollBack();
                json_response(400, ['error' => 'Only active booked orders can be approved.']);
            }
            $upd = $pdo->prepare(
                'UPDATE orders SET approval_status = "Approved", approved_by = :uid, approved_at = NOW() WHERE id = :id'
            );
            $upd->execute([':uid' => $user['id'], ':id' => $orderId]);

            $insAudit = $pdo->prepare(
                'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                 VALUES (:oid, "APPROVED", :btot, :atot, :reason, :uid)'
            );
            $tot = number_format((float)$existing['total_amount'], 2, '.', '');
            $insAudit->execute([
                ':oid' => $orderId,
                ':btot' => $tot,
                ':atot' => $tot,
                ':reason' => $reason !== '' ? $reason : 'Approved booked rates as-is',
                ':uid' => $user['id'],
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        json_response(200, ['ok' => true, 'id' => $orderId, 'approvalStatus' => 'Approved']);
    }

    // PATCH /api/orders/:id/dispatch
    if ($method === 'PATCH' && preg_match('#^/orders/([^/]+)/dispatch$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'marketing_coordinator', 'production', 'dispatch', 'delivery']);

        $orderId = $m[1];
        $body = read_json_body();
        $dispatchStatus = (string)($body['dispatchStatus'] ?? '');
        if (!preg_match(UUID_RE, $orderId) || !in_array($dispatchStatus, VALID_DISPATCH, true)) {
            json_response(400, ['error' => 'Invalid order ID or dispatch status.']);
        }
        $role = (string)$user['role'];
        if ($role === 'owner' && $dispatchStatus !== 'Rescheduled') {
            json_response(403, ['error' => 'Chairman can only reschedule orders here.']);
        }
        if ($role === 'dispatch' && $dispatchStatus !== 'Dispatched') {
            json_response(403, ['error' => 'Dispatch Person can only mark approved orders Dispatched after checking remarks & packing.']);
        }
        if ($role === 'dispatch' && !empty($body['collectedAmount'])) {
            json_response(403, ['error' => 'Dispatch Person cannot record cash or UPI collections.']);
        }
        if ($role === 'delivery' && $dispatchStatus === 'Dispatched') {
            json_response(403, ['error' => 'Only Dispatch Person or Coordinator can mark orders Dispatched.']);
        }

        $reason = isset($body['reason']) && is_string($body['reason']) ? substr(trim($body['reason']), 0, 500) : '';
        if (in_array($dispatchStatus, ['Cancelled', 'Rescheduled'], true) && strlen($reason) < 3) {
            json_response(400, ['error' => 'Please enter a clear reason (at least 3 characters) to cancel or reschedule this order.']);
        }
        $rescheduleDate = null;
        if ($dispatchStatus === 'Rescheduled') {
            $rawResched = $body['rescheduledDate'] ?? null;
            $rescheduleDate = (is_string($rawResched) && preg_match(DATE_RE, $rawResched))
                ? $rawResched
                : (new DateTimeImmutable('tomorrow', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');
        }

        $collectedAmount = isset($body['collectedAmount']) ? round((float)$body['collectedAmount'], 2) : 0.0;
        $colModeRaw = (string)($body['collectedMode'] ?? 'Cash');
        $colMode = in_array($colModeRaw, VALID_PAYMENT_MODES, true) ? $colModeRaw : 'Cash';
        $proofUrl = validate_photo_url($body['proofDataUrl'] ?? null, 'upi_proof');
        if ($dispatchStatus === 'Delivered' && $collectedAmount > 0.0 && $colMode === 'UPI' && $proofUrl === null) {
            json_response(400, ['error' => 'UPI payment receipt screenshot is mandatory when recording a UPI collection.']);
        }

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1');
            $sel->execute([':id' => $orderId]);
            $existing = $sel->fetch();
            if (!$existing) {
                $pdo->rollBack();
                json_response(404, ['error' => 'Order not found.']);
            }
            $prevStatus = (string)$existing['dispatch_status'];
            if ($prevStatus === 'Cancelled') {
                $canReopenToRescheduled = in_array($role, ['superadmin', 'owner'], true) && $dispatchStatus === 'Rescheduled';
                if (!$canReopenToRescheduled) {
                    $pdo->rollBack();
                    json_response(400, ['error' => 'Only Super Admin or Chairman can move a Cancelled order to Rescheduled.']);
                }
            }
            if ($prevStatus === 'Delivered') {
                if (!($role === 'superadmin' && $dispatchStatus === 'Cancelled')) {
                    $pdo->rollBack();
                    json_response(400, ['error' => 'Delivered orders are locked. Only Super Admin can cancel/reverse a delivered order with a reason.']);
                }
            }
            if (in_array($dispatchStatus, ['Dispatched', 'Delivered'], true) && (string)($existing['approval_status'] ?? 'Approved') !== 'Approved') {
                $pdo->rollBack();
                json_response(400, ['error' => 'Approval Pending by Sales Manager: Order rates must be approved before Dispatch or Delivery actions.']);
            }
            if ($dispatchStatus === 'Dispatched' && !in_array($prevStatus, ['Pending', 'Rescheduled'], true)) {
                $pdo->rollBack();
                json_response(400, ['error' => 'Only Pending or Rescheduled orders can be marked Dispatched.']);
            }
            if ($dispatchStatus === 'Delivered' && $prevStatus !== 'Dispatched') {
                $pdo->rollBack();
                json_response(400, ['error' => 'Order must be marked Dispatched by Dispatch Person before Delivery can mark it Delivered.']);
            }
            if ($dispatchStatus === 'Delivered' && $collectedAmount > 0.0) {
                $paidStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM party_payments WHERE order_id = :oid AND entry_type = 'PAYMENT'");
                $paidStmt->execute([':oid' => $orderId]);
                $alreadyPaid = (float)$paidStmt->fetchColumn();
                $finalOrderAmt = (float)$existing['total_amount'];
                if ($alreadyPaid + $collectedAmount > $finalOrderAmt + 1.0) {
                    $pdo->rollBack();
                    json_response(400, ['error' => 'Collected amount exceeds the final approved order total (Rs.' . number_format($finalOrderAmt, 2) . ').']);
                }
            }
            if ($dispatchStatus === 'Cancelled' && $prevStatus !== 'Cancelled') {
                $invCheck = $pdo->prepare("SELECT doc_number FROM invoices WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled' LIMIT 1");
                $invCheck->execute([':oid' => $orderId]);
                $invRow = $invCheck->fetch();
                if ($invRow) {
                    $pdo->rollBack();
                    json_response(400, ['error' => "Order has active Tax Invoice {$invRow['doc_number']}. Cancel that invoice first in Billing & Accounts."]);
                }
                $verPayCheck = $pdo->prepare("SELECT COUNT(*) FROM party_payments WHERE order_id = :oid AND entry_type = 'PAYMENT' AND verification_status = 'Verified'");
                $verPayCheck->execute([':oid' => $orderId]);
                if ((int)$verPayCheck->fetchColumn() > 0) {
                    $pdo->rollBack();
                    json_response(400, ['error' => 'Order already has a Verified payment in Accounting. Resolve/adjust it in Billing & Accounts first.']);
                }
                // Void any unverified doorstep collection logged on a reversed/cancelled order
                $pdo->prepare("DELETE FROM party_payments WHERE order_id = :oid AND entry_type = 'PAYMENT' AND verification_status = 'Pending Verification'")
                    ->execute([':oid' => $orderId]);
            }

            $upd = $pdo->prepare(
                'UPDATE orders
                 SET dispatch_status = :status,
                     dispatch_reason = :dreason,
                     rescheduled_date = :rdate
                 WHERE id = :id'
            );
            $upd->execute([
                ':status' => $dispatchStatus,
                ':dreason' => in_array($dispatchStatus, ['Cancelled', 'Rescheduled'], true)
                    ? $reason
                    : ($dispatchStatus === 'Dispatched' && $reason !== '' ? $reason : $existing['dispatch_reason'] ?? null),
                ':rdate' => $dispatchStatus === 'Rescheduled' ? $rescheduleDate : null,
                ':id' => $orderId,
            ]);

            $itemsStmt = $pdo->prepare('SELECT * FROM order_items WHERE order_id = :oid');
            $itemsStmt->execute([':oid' => $orderId]);
            $items = $itemsStmt->fetchAll();
            $shortId = substr($orderId, 0, 8);
            $insLedger = $pdo->prepare(
                'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
                 VALUES (:pid, :frag, :mtype, :qty, :note)'
            );

            if ($dispatchStatus === 'Dispatched' && in_array($prevStatus, ['Pending', 'Rescheduled'], true)) {
                foreach ($items as $it) {
                    $insLedger->execute([
                        ':pid' => $it['product_id'],
                        ':frag' => $it['fragrance'],
                        ':mtype' => 'RESERVED_ORDER',
                        ':qty' => -(int)$it['qty_outers'],
                        ':note' => "Released reservation on Dispatched (Order $shortId)",
                    ]);
                    $insLedger->execute([
                        ':pid' => $it['product_id'],
                        ':frag' => $it['fragrance'],
                        ':mtype' => 'OUT_DISPATCH',
                        ':qty' => (int)$it['qty_outers'],
                        ':note' => "Warehouse Dispatched order $shortId",
                    ]);
                }
                $pdo->prepare(
                    'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                     VALUES (:oid, "DISPATCHED", :btot, :atot, :reason, :uid)'
                )->execute([
                    ':oid' => $orderId,
                    ':btot' => number_format((float)$existing['total_amount'], 2, '.', ''),
                    ':atot' => number_format((float)$existing['total_amount'], 2, '.', ''),
                    ':reason' => $reason !== '' ? $reason : 'Packing & remarks verified for dispatch',
                    ':uid' => $user['id'],
                ]);
            } elseif ($dispatchStatus === 'Rescheduled' && $prevStatus !== 'Rescheduled') {
                if ($prevStatus === 'Dispatched') {
                    foreach ($items as $it) {
                        $insLedger->execute([
                            ':pid' => $it['product_id'],
                            ':frag' => $it['fragrance'],
                            ':mtype' => 'OUT_DISPATCH',
                            ':qty' => -(int)$it['qty_outers'],
                            ':note' => "Returned to stock on Reschedule to {$rescheduleDate} (Order $shortId)",
                        ]);
                        $insLedger->execute([
                            ':pid' => $it['product_id'],
                            ':frag' => $it['fragrance'],
                            ':mtype' => 'RESERVED_ORDER',
                            ':qty' => (int)$it['qty_outers'],
                            ':note' => "Re-reserved on Reschedule to {$rescheduleDate} (Order $shortId)",
                        ]);
                    }
                } elseif ($prevStatus === 'Cancelled') {
                    foreach ($items as $it) {
                        $insLedger->execute([
                            ':pid' => $it['product_id'],
                            ':frag' => $it['fragrance'],
                            ':mtype' => 'RESERVED_ORDER',
                            ':qty' => (int)$it['qty_outers'],
                            ':note' => "Re-opened from Cancelled to Rescheduled ({$rescheduleDate}, Order $shortId)",
                        ]);
                    }
                }
                $pdo->prepare(
                    'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                     VALUES (:oid, "RESCHEDULED", :btot, :atot, :reason, :uid)'
                )->execute([
                    ':oid' => $orderId,
                    ':btot' => $prevStatus === 'Cancelled' ? '0.00' : number_format((float)$existing['total_amount'], 2, '.', ''),
                    ':atot' => number_format((float)$existing['total_amount'], 2, '.', ''),
                    ':reason' => ($prevStatus === 'Cancelled' ? 'Re-opened from Cancelled & rescheduled to ' : 'Rescheduled to ') . "{$rescheduleDate}: {$reason}",
                    ':uid' => $user['id'],
                ]);
            } elseif ($dispatchStatus === 'Cancelled' && $prevStatus !== 'Cancelled') {
                if (in_array($prevStatus, ['Pending', 'Rescheduled'], true)) {
                    foreach ($items as $it) {
                        $insLedger->execute([
                            ':pid' => $it['product_id'],
                            ':frag' => $it['fragrance'],
                            ':mtype' => 'RESERVED_ORDER',
                            ':qty' => -(int)$it['qty_outers'],
                            ':note' => "Released reservation on cancellation (Order $shortId)",
                        ]);
                    }
                } elseif (in_array($prevStatus, ['Dispatched', 'Delivered'], true)) {
                    foreach ($items as $it) {
                        $insLedger->execute([
                            ':pid' => $it['product_id'],
                            ':frag' => $it['fragrance'],
                            ':mtype' => 'OUT_DISPATCH',
                            ':qty' => -(int)$it['qty_outers'],
                            ':note' => ($prevStatus === 'Delivered' ? 'Reversed after delivery' : 'Returned/cancelled after dispatch') . " (Order $shortId)",
                        ]);
                    }
                }
                $pdo->prepare(
                    'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                     VALUES (:oid, :act, :btot, 0.00, :reason, :uid)'
                )->execute([
                    ':oid' => $orderId,
                    ':act' => $prevStatus === 'Delivered' ? 'DELIVERY_REVERSED' : 'CANCELLED',
                    ':btot' => number_format((float)$existing['total_amount'], 2, '.', ''),
                    ':reason' => $reason,
                    ':uid' => $user['id'],
                ]);
            } elseif ($dispatchStatus === 'Delivered' && $collectedAmount > 0.0) {
                $colNote = isset($body['collectionNote']) && is_string($body['collectionNote'])
                    ? substr(trim($body['collectionNote']), 0, 500)
                    : null;
                $insPay = $pdo->prepare(
                    'INSERT INTO party_payments
                     (payment_date, account_id, order_id, entry_type, payment_mode, amount, proof_url, notes, verification_status, collected_by)
                     VALUES (:pdate, :aid, :oid, "PAYMENT", :pmode, :amt, :proof, :notes, "Pending Verification", :uid)'
                );
                $insPay->execute([
                    ':pdate' => today_ist(),
                    ':aid' => (string)$existing['account_id'],
                    ':oid' => $orderId,
                    ':pmode' => $colMode,
                    ':amt' => number_format($collectedAmount, 2, '.', ''),
                    ':proof' => $proofUrl,
                    ':notes' => $colNote !== '' ? $colNote : 'Doorstep collection at delivery',
                    ':uid' => $user['id'],
                ]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id');
        $sel->execute([':id' => $orderId]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/accounts
    if ($method === 'POST' && $route === '/accounts') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep']);

        $body = read_json_body();
        $businessName = trim((string)($body['businessName'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $accountType = (string)($body['accountType'] ?? '');
        $zone = trim((string)($body['zone'] ?? ''));

        if ($businessName === '') {
            json_response(400, ['error' => 'Shop / business name is required.']);
        }
        if ($phone === '') {
            json_response(400, ['error' => 'Phone number is required.']);
        }
        if (!in_array($accountType, VALID_TIERS, true)) {
            json_response(400, ['error' => 'Account tier must be retailer, wholesaler, or distributor.']);
        }
        if ($zone === '') {
            json_response(400, ['error' => 'Market zone is required.']);
        }

        $id = uuidv4();
        $contact = isset($body['contactPerson']) && is_string($body['contactPerson']) ? trim($body['contactPerson']) : null;
        $address = isset($body['address']) && is_string($body['address']) ? trim($body['address']) : null;
        $potential = isset($body['potentialTier']) && is_string($body['potentialTier']) ? trim($body['potentialTier']) : 'High';
        $canRemoteAddAccount = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator'], true);
        if ($canRemoteAddAccount) {
            $gpsPair = is_valid_gps_pair($body['latitude'] ?? null, $body['longitude'] ?? null);
            $lat = $gpsPair ? $gpsPair[0] : null;
            $lng = $gpsPair ? $gpsPair[1] : null;
        } else {
            [$lat, $lng] = assert_valid_gps(
                $body['latitude'] ?? null,
                $body['longitude'] ?? null,
                'Live GPS location is required to add a new shop. Please enable location and try again.'
            );
        }

        $ins = $pdo->prepare(
            'INSERT INTO accounts (id, business_name, contact_person, phone, account_type, zone, address, potential_tier, latitude, longitude, is_repeat_customer, created_by)
             VALUES (:id, :name, :contact, :phone, :type, :zone, :address, :potential, :lat, :lng, 0, :created_by)'
        );
        $ins->execute([
            ':id' => $id,
            ':name' => $businessName,
            ':contact' => $contact !== '' ? $contact : null,
            ':phone' => $phone,
            ':type' => $accountType,
            ':zone' => $zone,
            ':address' => $address !== '' ? $address : null,
            ':potential' => $potential,
            ':lat' => $lat,
            ':lng' => $lng,
            ':created_by' => $user['id'],
        ]);

        // Record map pin when physical GPS is captured (skip for office/digital remote buyer creation)
        if ($lat !== null && $lng !== null) {
            record_rep_location_pin(
                $pdo,
                (string)$user['id'],
                today_ist(),
                $lat,
                $lng,
                'shop_added',
                "New Shop: {$businessName} ({$zone})"
            );
        }

        $sel = $pdo->prepare('SELECT * FROM accounts WHERE id = :id');
        $sel->execute([':id' => $id]);
        $a = $sel->fetch();
        json_response(201, [
            'id' => (string)$a['id'],
            'businessName' => (string)$a['business_name'],
            'contactPerson' => $a['contact_person'],
            'phone' => (string)$a['phone'],
            'accountType' => (string)$a['account_type'],
            'zone' => (string)$a['zone'],
            'address' => $a['address'],
            'potentialTier' => $a['potential_tier'],
            'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
            'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
            'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
            'createdBy' => isset($a['created_by']) && $a['created_by'] !== null ? (string)$a['created_by'] : null,
            'createdAt' => iso_ist((string)$a['created_at']) ?? '',
        ]);
    }

    // PATCH /api/accounts/:id/location (Delivery / Field Rep / Manager pin fix at shop door)
    if ($method === 'PATCH' && preg_match('#^/accounts/([^/]+)/location$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['sales_rep', 'delivery', 'sales_manager', 'marketing_coordinator', 'superadmin']);

        $accId = $m[1];
        if (!preg_match(UUID_RE, $accId)) {
            json_response(400, ['error' => 'Invalid shop/account ID.']);
        }
        $sel = $pdo->prepare('SELECT id FROM accounts WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $accId]);
        if (!$sel->fetch()) {
            json_response(404, ['error' => 'Shop account not found.']);
        }
        $body = read_json_body();
        [$lat, $lng] = assert_valid_gps(
            $body['latitude'] ?? null,
            $body['longitude'] ?? null,
            'Valid GPS coordinates are required to update shop location.'
        );
        $pdo->prepare('UPDATE accounts SET latitude = :lat, longitude = :lng WHERE id = :id')
            ->execute([':lat' => $lat, ':lng' => $lng, ':id' => $accId]);

        json_response(200, ['ok' => true, 'id' => $accId, 'latitude' => $lat, 'longitude' => $lng]);
    }

    // PATCH /api/accounts/:id (Data management: Super Admin & Marketing Coordinator)
    if ($method === 'PATCH' && preg_match('#^/accounts/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $accId = $m[1];
        if (!preg_match(UUID_RE, $accId)) {
            json_response(400, ['error' => 'Invalid shop/account ID.']);
        }
        $sel = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $accId]);
        $existing = $sel->fetch();
        if (!$existing) {
            json_response(404, ['error' => 'Shop account not found.']);
        }

        $body = read_json_body();
        $businessName = array_key_exists('businessName', $body)
            ? trim((string)$body['businessName'])
            : (string)$existing['business_name'];
        $phone = array_key_exists('phone', $body)
            ? trim((string)$body['phone'])
            : (string)$existing['phone'];
        $accountType = array_key_exists('accountType', $body)
            ? (string)$body['accountType']
            : (string)$existing['account_type'];
        $zone = array_key_exists('zone', $body)
            ? trim((string)$body['zone'])
            : (string)$existing['zone'];

        if ($businessName === '' || $phone === '' || $zone === '' || !in_array($accountType, VALID_TIERS, true)) {
            json_response(400, ['error' => 'Valid business name, phone, zone, and tier (retailer/wholesaler/distributor) are required.']);
        }

        $contact = array_key_exists('contactPerson', $body)
            ? (is_string($body['contactPerson']) ? trim($body['contactPerson']) : null)
            : $existing['contact_person'];
        $address = array_key_exists('address', $body)
            ? (is_string($body['address']) ? trim($body['address']) : null)
            : $existing['address'];
        $potential = array_key_exists('potentialTier', $body) && is_string($body['potentialTier'])
            ? trim($body['potentialTier'])
            : (string)$existing['potential_tier'];

        $upd = $pdo->prepare(
            'UPDATE accounts
             SET business_name = :name, contact_person = :contact, phone = :phone, account_type = :type, zone = :zone, address = :address, potential_tier = :potential
             WHERE id = :id'
        );
        $upd->execute([
            ':name' => $businessName,
            ':contact' => ($contact !== null && $contact !== '') ? $contact : null,
            ':phone' => $phone,
            ':type' => $accountType,
            ':zone' => $zone,
            ':address' => ($address !== null && $address !== '') ? $address : null,
            ':potential' => $potential !== '' ? $potential : 'High',
            ':id' => $accId,
        ]);

        $sel->execute([':id' => $accId]);
        $a = $sel->fetch();
        json_response(200, [
            'id' => (string)$a['id'],
            'businessName' => (string)$a['business_name'],
            'contactPerson' => $a['contact_person'],
            'phone' => (string)$a['phone'],
            'accountType' => (string)$a['account_type'],
            'zone' => (string)$a['zone'],
            'address' => $a['address'],
            'potentialTier' => $a['potential_tier'],
            'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
            'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
            'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
            'createdBy' => isset($a['created_by']) && $a['created_by'] !== null ? (string)$a['created_by'] : null,
            'createdAt' => iso_ist((string)$a['created_at']) ?? '',
        ]);
    }

    // POST /api/beats
    if ($method === 'POST' && $route === '/beats') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_manager']);

        $body = read_json_body();
        $salesRepId = (string)($body['salesRepId'] ?? '');
        $zoneName = trim((string)($body['zoneName'] ?? ''));
        if (!preg_match(UUID_RE, $salesRepId) || $zoneName === '') {
            json_response(400, ['error' => 'Sales rep and zone name are required.']);
        }
        $rawDate = $body['beatDate'] ?? null;
        $beatDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $targetVisits = isset($body['targetVisits']) && is_numeric($body['targetVisits'])
            ? max(1, (int)$body['targetVisits'])
            : 45;
        $targetConversions = isset($body['targetConversions']) && is_numeric($body['targetConversions'])
            ? max(1, (int)$body['targetConversions'])
            : 25;
        $targetNewShops = isset($body['targetNewShops']) && is_numeric($body['targetNewShops'])
            ? max(0, (int)$body['targetNewShops'])
            : 10;
        $targetRevenue = isset($body['targetRevenue']) && is_numeric($body['targetRevenue'])
            ? max(0.0, round((float)$body['targetRevenue'], 2))
            : 18450.0;
        $status = ($body['status'] ?? '') === 'Pending' ? 'Pending' : 'Approved';

        $sel = $pdo->prepare('SELECT * FROM daily_beats WHERE beat_date = :d AND sales_rep_id = :r LIMIT 1');
        $sel->execute([':d' => $beatDate, ':r' => $salesRepId]);
        $existing = $sel->fetch();

        if ($existing) {
            $upd = $pdo->prepare(
                'UPDATE daily_beats
                 SET zone_name = :zone, target_visits = :tv, target_conversions = :tc, target_new_shops = :tn, target_revenue = :trev, status = :st, assigned_by = :uid, assigned_at = NOW()
                 WHERE id = :id'
            );
            $upd->execute([
                ':zone' => $zoneName,
                ':tv' => $targetVisits,
                ':tc' => $targetConversions,
                ':tn' => $targetNewShops,
                ':trev' => number_format($targetRevenue, 2, '.', ''),
                ':st' => $status,
                ':uid' => $user['id'],
                ':id' => $existing['id'],
            ]);
            $beatId = (int)$existing['id'];
        } else {
            $ins = $pdo->prepare(
                'INSERT INTO daily_beats (beat_date, sales_rep_id, zone_name, target_visits, target_conversions, target_new_shops, target_revenue, status, assigned_by, assigned_at)
                 VALUES (:d, :r, :zone, :tv, :tc, :tn, :trev, :st, :uid, NOW())'
            );
            $ins->execute([
                ':d' => $beatDate,
                ':r' => $salesRepId,
                ':zone' => $zoneName,
                ':tv' => $targetVisits,
                ':tc' => $targetConversions,
                ':tn' => $targetNewShops,
                ':trev' => number_format($targetRevenue, 2, '.', ''),
                ':st' => $status,
                ':uid' => $user['id'],
            ]);
            $beatId = (int)$pdo->lastInsertId();
        }

        $sel = $pdo->prepare('SELECT * FROM daily_beats WHERE id = :id');
        $sel->execute([':id' => $beatId]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/beats/checkin
    if ($method === 'POST' && $route === '/beats/checkin') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep']);

        $body = read_json_body();
        $salesRepId = $user['role'] === 'sales_rep'
            ? (string)$user['id']
            : (string)($body['salesRepId'] ?? '');
        $checkinType = (string)($body['checkinType'] ?? '');
        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid sales rep ID is required.']);
        }
        $repCheck = $pdo->prepare('SELECT id FROM users WHERE id = :id AND is_active = 1 LIMIT 1');
        $repCheck->execute([':id' => $salesRepId]);
        if (!$repCheck->fetch()) {
            json_response(400, ['error' => 'Selected sales rep is inactive or not found.']);
        }
        if ($checkinType !== 'reporting' && $checkinType !== 'first_outlet') {
            json_response(400, ['error' => 'Invalid check-in type.']);
        }
        $safePhoto = validate_photo_url($body['photoUrl'] ?? null, 'outlet');
        if ($checkinType === 'first_outlet' && $safePhoto === null) {
            json_response(400, ['error' => 'A storefront photo is mandatory for the 9:30 AM first outlet check-in.']);
        }
        $rawDate = $body['beatDate'] ?? null;
        $beatDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $zoneName = trim((string)($body['zoneName'] ?? '')) ?: 'General';
        [$lat, $lng] = assert_valid_gps(
            $body['lat'] ?? null,
            $body['lng'] ?? null,
            'Live GPS location is required for reporting and first outlet check-in. Please enable location and try again.'
        );
        $nowSql = (new DateTimeImmutable('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d H:i:s');

        $sel = $pdo->prepare('SELECT * FROM daily_beats WHERE beat_date = :d AND sales_rep_id = :r LIMIT 1');
        $sel->execute([':d' => $beatDate, ':r' => $salesRepId]);
        $existing = $sel->fetch();

        if ($existing) {
            if ($checkinType === 'reporting') {
                $upd = $pdo->prepare(
                    'UPDATE daily_beats SET reporting_checkin_at = :now, reporting_lat = :lat, reporting_lng = :lng WHERE id = :id'
                );
                $upd->execute([
                    ':now' => $nowSql,
                    ':lat' => $lat ?? $existing['reporting_lat'],
                    ':lng' => $lng ?? $existing['reporting_lng'],
                    ':id' => $existing['id'],
                ]);
            } else {
                $upd = $pdo->prepare(
                    'UPDATE daily_beats SET first_outlet_checkin_at = :now, first_outlet_photo_url = :photo WHERE id = :id'
                );
                $upd->execute([
                    ':now' => $nowSql,
                    ':photo' => $safePhoto ?? $existing['first_outlet_photo_url'],
                    ':id' => $existing['id'],
                ]);
            }
            $beatId = (int)$existing['id'];
        } else {
            $ins = $pdo->prepare(
                'INSERT INTO daily_beats (beat_date, sales_rep_id, zone_name, target_visits, target_conversions, target_new_shops, reporting_checkin_at, reporting_lat, reporting_lng, first_outlet_checkin_at, first_outlet_photo_url, status)
                 VALUES (:d, :r, :zone, 45, 25, 10, :rep_at, :rep_lat, :rep_lng, :first_at, :first_photo, "Approved")'
            );
            $ins->execute([
                ':d' => $beatDate,
                ':r' => $salesRepId,
                ':zone' => $zoneName,
                ':rep_at' => $checkinType === 'reporting' ? $nowSql : null,
                ':rep_lat' => $checkinType === 'reporting' ? $lat : null,
                ':rep_lng' => $checkinType === 'reporting' ? $lng : null,
                ':first_at' => $checkinType === 'first_outlet' ? $nowSql : null,
                ':first_photo' => $checkinType === 'first_outlet' ? $safePhoto : null,
            ]);
            $beatId = (int)$pdo->lastInsertId();
        }

        if ($checkinType === 'first_outlet') {
            record_rep_location_pin(
                $pdo,
                $salesRepId,
                $beatDate,
                $lat,
                $lng,
                'first_outlet',
                "9:30 AM First Outlet ({$zoneName})"
            );
        }

        $sel = $pdo->prepare('SELECT * FROM daily_beats WHERE id = :id');
        $sel->execute([':id' => $beatId]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/tracking/ping (Lightweight rep live GPS breadcrumb)
    if ($method === 'POST' && $route === '/tracking/ping') {
        $user = require_auth($pdo);
        require_roles($user, ['sales_rep', 'superadmin', 'marketing_coordinator', 'sales_manager']);

        $body = read_json_body();
        [$lat, $lng] = assert_valid_gps(
            $body['lat'] ?? null,
            $body['lng'] ?? null,
            'Valid GPS coordinates are required.'
        );
        $accuracyM = isset($body['accuracyM']) && is_numeric($body['accuracyM'])
            ? max(0, min(50000, (int)round((float)$body['accuracyM'])))
            : null;
        $source = is_string($body['source'] ?? null)
            ? substr(trim($body['source']), 0, 24)
            : 'heartbeat';
        if ($source === '') {
            $source = 'heartbeat';
        }

        $pingDate = today_ist();
        $prevStmt = $pdo->prepare(
            'SELECT lat, lng, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age_sec
             FROM rep_location_logs
             WHERE user_id = :uid AND ping_date = :d
             ORDER BY created_at DESC, id DESC
             LIMIT 1'
        );
        $prevStmt->execute([':uid' => $user['id'], ':d' => $pingDate]);
        $prev = $prevStmt->fetch();
        if ($prev && (int)$prev['age_sec'] < 90 && abs((float)$prev['lat'] - $lat) < 0.0003 && abs((float)$prev['lng'] - $lng) < 0.0003) {
            json_response(200, ['ok' => true, 'throttled' => true]);
        }

        record_rep_location_pin($pdo, (string)$user['id'], $pingDate, $lat, $lng, $source, null, $accuracyM);

        // Opportunistically keep only the last 60 days of raw breadcrumbs
        if (random_int(1, 25) === 1) {
            $cleanup = $pdo->prepare('DELETE FROM rep_location_logs WHERE ping_date < DATE_SUB(:d, INTERVAL 60 DAY)');
            $cleanup->execute([':d' => $pingDate]);
        }

        json_response(201, ['ok' => true, 'throttled' => false, 'pingDate' => $pingDate]);
    }

    // POST /api/leads
    if ($method === 'POST' && $route === '/leads') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $businessName = trim((string)($body['businessName'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $cityZone = trim((string)($body['cityZone'] ?? ''));
        if ($businessName === '' || $phone === '' || $cityZone === '') {
            json_response(400, ['error' => 'Business name, phone, and city/zone are required.']);
        }
        $id = uuidv4();
        $contact = isset($body['contactPerson']) && is_string($body['contactPerson']) ? trim($body['contactPerson']) : null;
        $rawLeadType = trim((string)($body['leadType'] ?? ''));
        $leadType = $rawLeadType !== '' ? substr($rawLeadType, 0, 32) : 'wholesaler';
        $source = is_string($body['source'] ?? null) ? substr(trim($body['source']), 0, 60) : 'Field Survey';
        $sourceVal = $source !== '' ? $source : 'Field Survey';
        $rawOptIn = isset($body['optInSource']) && is_string($body['optInSource']) ? trim($body['optInSource']) : '';
        $defaultOptIn = in_array($sourceVal, ['IndiaMART', 'Meta Ad', 'WhatsApp', 'Website'], true)
            ? 'Inbound_OptIn'
            : 'Cold_Scrape';
        $optInSource = substr($rawOptIn !== '' ? $rawOptIn : $defaultOptIn, 0, 40);
        $rawNext = $body['nextFollowupDate'] ?? null;
        $nextDate = (is_string($rawNext) && preg_match(DATE_RE, $rawNext)) ? $rawNext : today_ist();
        $notes = isset($body['competitorNotes']) && is_string($body['competitorNotes']) ? substr(trim($body['competitorNotes']), 0, 500) : null;

        $ins = $pdo->prepare(
            'INSERT INTO leads (id, business_name, contact_person, phone, city_zone, lead_type, opt_in_source, source, stage, next_followup_date, competitor_notes)
             VALUES (:id, :name, :contact, :phone, :zone, :type, :opt_in, :source, "New Lead", :next_date, :notes)'
        );
        $ins->execute([
            ':id' => $id,
            ':name' => $businessName,
            ':contact' => $contact !== '' ? $contact : null,
            ':phone' => $phone,
            ':zone' => $cityZone,
            ':type' => $leadType,
            ':opt_in' => $optInSource,
            ':source' => $sourceVal,
            ':next_date' => $nextDate,
            ':notes' => $notes !== '' ? $notes : null,
        ]);

        $sel = $pdo->prepare('SELECT * FROM leads WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(201, $sel->fetch() ?: []);
    }

    // POST /api/leads/bulk (Bulk CSV/Excel Lead Importer)
    if ($method === 'POST' && $route === '/leads/bulk') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $rows = is_array($body['rows'] ?? null) ? $body['rows'] : [];
        if (count($rows) === 0) {
            json_response(400, ['error' => 'No lead rows supplied for import.']);
        }
        if (count($rows) > 500) {
            json_response(400, ['error' => 'Please upload at most 500 leads per batch.']);
        }

        $defaultOptIn = isset($body['optInSource']) && is_string($body['optInSource'])
            ? substr(trim($body['optInSource']), 0, 40)
            : 'Cold_Scrape';
        if ($defaultOptIn === '') {
            $defaultOptIn = 'Cold_Scrape';
        }
        $defaultSource = isset($body['defaultSource']) && is_string($body['defaultSource'])
            ? substr(trim($body['defaultSource']), 0, 60)
            : 'Field Survey';
        if ($defaultSource === '') {
            $defaultSource = 'Field Survey';
        }

        $existingPhones = [];
        foreach ($pdo->query('SELECT phone FROM leads')->fetchAll() as $r) {
            $norm = normalize_indian_phone((string)$r['phone']);
            if ($norm !== '') {
                $existingPhones[$norm] = true;
            }
        }
        foreach ($pdo->query('SELECT phone FROM accounts')->fetchAll() as $r) {
            $norm = normalize_indian_phone((string)$r['phone']);
            if ($norm !== '') {
                $existingPhones[$norm] = true;
            }
        }

        $inserted = 0;
        $skippedDuplicates = 0;
        $skippedInvalid = 0;
        $today = today_ist();

        $pdo->beginTransaction();
        try {
            $ins = $pdo->prepare(
                'INSERT INTO leads (id, business_name, contact_person, phone, city_zone, lead_type, opt_in_source, source, stage, next_followup_date, competitor_notes)
                 VALUES (:id, :name, :contact, :phone, :zone, :type, :opt_in, :source, "New Lead", :next_date, :notes)'
            );
            foreach ($rows as $row) {
                if (!is_array($row)) {
                    $skippedInvalid++;
                    continue;
                }
                $businessName = trim((string)($row['businessName'] ?? $row['business_name'] ?? ''));
                $rawPhone = trim((string)($row['phone'] ?? ''));
                $normPhone = normalize_indian_phone($rawPhone);
                if ($businessName === '' || strlen($normPhone) !== 10) {
                    $skippedInvalid++;
                    continue;
                }
                if (isset($existingPhones[$normPhone])) {
                    $skippedDuplicates++;
                    continue;
                }
                $existingPhones[$normPhone] = true;

                $contact = trim((string)($row['contactPerson'] ?? $row['contact_person'] ?? ''));
                $cityZone = trim((string)($row['cityZone'] ?? $row['city_zone'] ?? '')) ?: 'General';
                $rawLeadType = trim((string)($row['leadType'] ?? $row['lead_type'] ?? ''));
                $leadType = $rawLeadType !== '' ? substr($rawLeadType, 0, 32) : 'wholesaler';
                $source = trim((string)($row['source'] ?? '')) ?: $defaultSource;
                $notes = trim((string)($row['notes'] ?? $row['competitorNotes'] ?? $row['competitor_notes'] ?? ''));
                $optIn = trim((string)($row['optInSource'] ?? $row['opt_in_source'] ?? '')) ?: $defaultOptIn;

                $ins->execute([
                    ':id' => uuidv4(),
                    ':name' => substr($businessName, 0, 191),
                    ':contact' => $contact !== '' ? substr($contact, 0, 191) : null,
                    ':phone' => $normPhone,
                    ':zone' => substr($cityZone, 0, 120),
                    ':type' => $leadType,
                    ':opt_in' => substr($optIn, 0, 40),
                    ':source' => substr($source, 0, 60),
                    ':next_date' => $today,
                    ':notes' => $notes !== '' ? substr($notes, 0, 500) : null,
                ]);
                $inserted++;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(201, [
            'inserted' => $inserted,
            'skippedDuplicates' => $skippedDuplicates,
            'skippedInvalid' => $skippedInvalid,
        ]);
    }

    // POST /api/leads/:id/sample (Non-inventory sample drop log + sets Sample Sent & +3 days IST follow-up)
    if ($method === 'POST' && preg_match('#^/leads/([^/]+)/sample$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $leadId = $m[1];
        $body = read_json_body();
        $productId = (int)($body['productId'] ?? 0);
        $fragrance = trim((string)($body['fragrance'] ?? '')) ?: 'Standard';
        $sampleQty = max(1, (int)($body['sampleQty'] ?? 1));
        $unitLabel = trim((string)($body['unitLabel'] ?? 'Sample Pack')) ?: 'Sample Pack';
        $notes = isset($body['notes']) && is_string($body['notes']) ? substr(trim($body['notes']), 0, 500) : null;
        $rawDate = $body['sampleDate'] ?? null;
        $sampleDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();

        if (!preg_match(UUID_RE, $leadId) || $productId < 1) {
            json_response(400, ['error' => 'Valid lead ID and product SKU are required.']);
        }

        $leadStmt = $pdo->prepare('SELECT * FROM leads WHERE id = :id LIMIT 1');
        $leadStmt->execute([':id' => $leadId]);
        $leadRow = $leadStmt->fetch();
        if (!$leadRow) {
            json_response(404, ['error' => 'Lead not found.']);
        }

        $prodStmt = $pdo->prepare('SELECT id, product_name FROM products WHERE id = :id LIMIT 1');
        $prodStmt->execute([':id' => $productId]);
        $prodRow = $prodStmt->fetch();
        if (!$prodRow) {
            json_response(404, ['error' => 'Selected SKU was not found.']);
        }

        $istTz = new DateTimeZone('Asia/Kolkata');
        $sampleDateObj = DateTimeImmutable::createFromFormat('Y-m-d', $sampleDate, $istTz) ?: new DateTimeImmutable('today', $istTz);
        $followupDate = $sampleDateObj->modify('+3 days')->format('Y-m-d');

        $pdo->beginTransaction();
        try {
            $ins = $pdo->prepare(
                'INSERT INTO lead_samples (sample_date, lead_id, product_id, fragrance, sample_qty, unit_label, notes, logged_by)
                 VALUES (:sdate, :lid, :pid, :frag, :qty, :unit, :notes, :uid)'
            );
            $ins->execute([
                ':sdate' => $sampleDate,
                ':lid' => $leadId,
                ':pid' => $productId,
                ':frag' => substr($fragrance, 0, 191),
                ':qty' => $sampleQty,
                ':unit' => substr($unitLabel, 0, 40),
                ':notes' => ($notes !== null && $notes !== '') ? $notes : null,
                ':uid' => $user['id'],
            ]);
            $sampleId = (int)$pdo->lastInsertId();

            $newStage = $leadRow['stage'] === 'Converted' ? 'Converted' : 'Sample Sent';
            $upd = $pdo->prepare(
                'UPDATE leads SET stage = :stage, next_followup_date = :next_date WHERE id = :id'
            );
            $upd->execute([
                ':stage' => $newStage,
                ':next_date' => $followupDate,
                ':id' => $leadId,
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $selSample = $pdo->prepare('SELECT * FROM lead_samples WHERE id = :id');
        $selSample->execute([':id' => $sampleId]);
        $selLead = $pdo->prepare('SELECT * FROM leads WHERE id = :id');
        $selLead->execute([':id' => $leadId]);

        json_response(201, [
            'sample' => $selSample->fetch(),
            'lead' => $selLead->fetch(),
            'followupDate' => $followupDate,
        ]);
    }

    // GET /api/shop-samples (Shop-by-shop single-piece samples for Chairman, Sales Manager, Coordinator & Rep)
    if ($method === 'GET' && $route === '/shop-samples') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'admin', 'marketing_coordinator', 'sales_manager', 'sales_rep']);

        $where = [];
        $params = [];
        if ($user['role'] === 'sales_rep') {
            $where[] = 'sales_rep_id = :uid';
            $params[':uid'] = $user['id'];
        }
        $reqDate = trim((string)($_GET['date'] ?? ''));
        $reqFrom = trim((string)($_GET['from'] ?? ''));
        $reqTo = trim((string)($_GET['to'] ?? ''));
        if ($reqDate !== '' && preg_match(DATE_RE, $reqDate)) {
            $where[] = 'sample_date = :sdate';
            $params[':sdate'] = $reqDate;
        } else {
            if ($reqFrom !== '' && preg_match(DATE_RE, $reqFrom)) {
                $where[] = 'sample_date >= :dfrom';
                $params[':dfrom'] = $reqFrom;
            }
            if ($reqTo !== '' && preg_match(DATE_RE, $reqTo)) {
                $where[] = 'sample_date <= :dto';
                $params[':dto'] = $reqTo;
            }
        }
        $sql = 'SELECT * FROM shop_samples';
        if (count($where) > 0) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY sample_date DESC, id DESC LIMIT 1000';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $userMap = [];
        foreach ($pdo->query('SELECT * FROM users')->fetchAll() as $u) {
            $userMap[(string)$u['id']] = $u;
        }
        $accountMap = [];
        $accIds = array_values(array_unique(array_map(static fn($r) => (string)$r['account_id'], $rows)));
        if (count($accIds) > 0) {
            $ph = implode(',', array_fill(0, count($accIds), '?'));
            $accStmt = $pdo->prepare("SELECT * FROM accounts WHERE id IN ($ph)");
            $accStmt->execute($accIds);
            foreach ($accStmt->fetchAll() as $a) {
                $accountMap[(string)$a['id']] = $a;
            }
        }
        json_response(200, [
            'shopSamples' => array_map(
                static fn(array $ss): array => format_shop_sample_row($ss, $accountMap, $userMap),
                $rows
            ),
        ]);
    }

    // POST /api/sample-products (Super Admin & Marketing Coordinator: add single-piece sample SKU & fragrances)
    if ($method === 'POST' && $route === '/sample-products') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $name = trim((string)($body['productName'] ?? ''));
        $weightLabel = trim((string)($body['weightLabel'] ?? 'Single Piece')) ?: 'Single Piece';
        $fragsRaw = $body['fragrances'] ?? [];
        if (is_string($fragsRaw)) {
            $frags = array_values(array_filter(array_map('trim', explode(',', $fragsRaw)), static fn($v) => $v !== ''));
        } elseif (is_array($fragsRaw)) {
            $frags = array_values(array_filter(array_map(static fn($v) => trim((string)$v), $fragsRaw), static fn($v) => $v !== ''));
        } else {
            $frags = [];
        }
        if ($name === '') {
            json_response(400, ['error' => 'Sample product name is required.']);
        }
        if (count($frags) === 0) {
            $frags = ['Standard'];
        }

        $ins = $pdo->prepare(
            'INSERT INTO sample_products (product_name, weight_label, fragrances, is_active) VALUES (:name, :weight, :frags, 1)'
        );
        $ins->execute([
            ':name' => substr($name, 0, 191),
            ':weight' => substr($weightLabel, 0, 64),
            ':frags' => json_encode($frags, JSON_UNESCAPED_UNICODE),
        ]);
        $newId = (int)$pdo->lastInsertId();
        $sel = $pdo->prepare('SELECT * FROM sample_products WHERE id = :id');
        $sel->execute([':id' => $newId]);
        json_response(201, format_sample_product_row($sel->fetch()));
    }

    // PATCH /api/sample-products/:id (Super Admin & Marketing Coordinator: edit single-piece sample SKU & fragrances)
    if ($method === 'PATCH' && preg_match('#^/sample-products/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $spId = (int)$m[1];
        $sel = $pdo->prepare('SELECT * FROM sample_products WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $spId]);
        $existing = $sel->fetch();
        if (!$existing) {
            json_response(404, ['error' => 'Sample SKU not found.']);
        }

        $body = read_json_body();
        $name = isset($body['productName']) && is_string($body['productName']) ? trim($body['productName']) : (string)$existing['product_name'];
        $weightLabel = isset($body['weightLabel']) && is_string($body['weightLabel']) ? (trim($body['weightLabel']) ?: 'Single Piece') : (string)$existing['weight_label'];
        $fragsRaw = $body['fragrances'] ?? null;
        if (is_string($fragsRaw)) {
            $frags = array_values(array_filter(array_map('trim', explode(',', $fragsRaw)), static fn($v) => $v !== ''));
        } elseif (is_array($fragsRaw)) {
            $frags = array_values(array_filter(array_map(static fn($v) => trim((string)$v), $fragsRaw), static fn($v) => $v !== ''));
        } else {
            $decoded = json_decode((string)$existing['fragrances'], true);
            $frags = is_array($decoded) ? $decoded : ['Standard'];
        }
        if ($name === '') {
            json_response(400, ['error' => 'Sample product name cannot be empty.']);
        }
        if (count($frags) === 0) {
            $frags = ['Standard'];
        }
        $isActive = array_key_exists('isActive', $body) ? ((bool)$body['isActive'] ? 1 : 0) : (int)$existing['is_active'];

        $upd = $pdo->prepare(
            'UPDATE sample_products SET product_name = :name, weight_label = :weight, fragrances = :frags, is_active = :active WHERE id = :id'
        );
        $upd->execute([
            ':name' => substr($name, 0, 191),
            ':weight' => substr($weightLabel, 0, 64),
            ':frags' => json_encode($frags, JSON_UNESCAPED_UNICODE),
            ':active' => $isActive,
            ':id' => $spId,
        ]);
        $sel->execute([':id' => $spId]);
        json_response(200, format_sample_product_row($sel->fetch()));
    }

    // DELETE /api/sample-products/:id (Super Admin & Marketing Coordinator)
    if ($method === 'DELETE' && preg_match('#^/sample-products/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $spId = (int)$m[1];
        $del = $pdo->prepare('DELETE FROM sample_products WHERE id = :id');
        $del->execute([':id' => $spId]);
        if ($del->rowCount() === 0) {
            json_response(404, ['error' => 'Sample SKU not found.']);
        }
        json_response(200, ['deleted' => true, 'id' => $spId]);
    }

    // POST /api/shop-samples (Log shop-by-shop single-piece sample drops with live GPS; zero inventory impact)
    if ($method === 'POST' && $route === '/shop-samples') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep']);

        $body = read_json_body();
        $accountId = (string)($body['accountId'] ?? '');
        $requestedRepId = (string)($body['salesRepId'] ?? '');
        $salesRepId = $user['role'] === 'sales_rep' ? (string)$user['id'] : ($requestedRepId ?: (string)$user['id']);
        $rawDate = $body['sampleDate'] ?? null;
        $sampleDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $notes = isset($body['notes']) && is_string($body['notes']) ? substr(trim($body['notes']), 0, 500) : null;

        if (!preg_match(UUID_RE, $accountId) || !preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid shop/outlet and sales rep are required.']);
        }
        [$lat, $lng] = assert_valid_gps(
            $body['lat'] ?? $body['checkinLat'] ?? null,
            $body['lng'] ?? $body['checkinLng'] ?? null,
            'Live GPS location is required to record Sample provided.'
        );

        $accStmt = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
        $accStmt->execute([':id' => $accountId]);
        $accRow = $accStmt->fetch();
        if (!$accRow) {
            json_response(404, ['error' => 'Selected outlet was not found.']);
        }

        $repStmt = $pdo->prepare('SELECT * FROM users WHERE id = :id LIMIT 1');
        $repStmt->execute([':id' => $salesRepId]);
        $repRow = $repStmt->fetch();
        if (!$repRow) {
            json_response(404, ['error' => 'Selected sales rep was not found.']);
        }

        $rawItems = is_array($body['items'] ?? null) ? $body['items'] : [];
        if (count($rawItems) === 0 && (isset($body['sampleProductId']) || isset($body['productId']))) {
            $rawItems = [[
                'sampleProductId' => $body['sampleProductId'] ?? $body['productId'],
                'fragrance' => $body['fragrance'] ?? 'Standard',
                'qtyPieces' => $body['qtyPieces'] ?? 1,
            ]];
        }
        if (count($rawItems) === 0) {
            json_response(400, ['error' => 'Select at least one single-piece sample SKU for drop logging.']);
        }

        $spRows = $pdo->query('SELECT * FROM sample_products')->fetchAll();
        $sampleProdMap = [];
        foreach ($spRows as $sp) {
            $sampleProdMap[(int)$sp['id']] = $sp;
        }

        $validated = [];
        foreach ($rawItems as $rawItem) {
            if (!is_array($rawItem)) {
                continue;
            }
            $spId = (int)($rawItem['sampleProductId'] ?? $rawItem['productId'] ?? 0);
            if ($spId < 1 || !isset($sampleProdMap[$spId])) {
                json_response(400, ['error' => 'Selected sample SKU was not found in the Sample SKU catalog.']);
            }
            $sp = $sampleProdMap[$spId];
            if (!(bool)$sp['is_active']) {
                json_response(400, ['error' => 'Selected sample SKU is currently inactive.']);
            }
            $frags = json_decode((string)$sp['fragrances'], true);
            $defaultFrag = is_array($frags) && isset($frags[0]) ? (string)$frags[0] : 'Standard';
            $fragrance = trim((string)($rawItem['fragrance'] ?? '')) ?: $defaultFrag;
            $qtyPieces = max(1, min(500, (int)($rawItem['qtyPieces'] ?? $rawItem['qty'] ?? 1)));
            $validated[] = [
                'sample_product_id' => $spId,
                'product_name' => (string)$sp['product_name'],
                'fragrance' => substr($fragrance, 0, 191),
                'qty_pieces' => $qtyPieces,
            ];
        }
        if (count($validated) === 0) {
            json_response(400, ['error' => 'Select at least one valid sample SKU.']);
        }

        $createdIds = [];
        $pdo->beginTransaction();
        try {
            $ins = $pdo->prepare(
                'INSERT INTO shop_samples (sample_date, sales_rep_id, account_id, sample_product_id, product_name, fragrance, qty_pieces, checkin_lat, checkin_lng, notes, logged_by)
                 VALUES (:sdate, :rid, :aid, :spid, :pname, :frag, :qty, :lat, :lng, :notes, :uid)'
            );
            foreach ($validated as $item) {
                $ins->execute([
                    ':sdate' => $sampleDate,
                    ':rid' => $salesRepId,
                    ':aid' => $accountId,
                    ':spid' => $item['sample_product_id'],
                    ':pname' => $item['product_name'],
                    ':frag' => $item['fragrance'],
                    ':qty' => $item['qty_pieces'],
                    ':lat' => $lat,
                    ':lng' => $lng,
                    ':notes' => ($notes !== null && $notes !== '') ? $notes : null,
                    ':uid' => $user['id'],
                ]);
                $createdIds[] = (int)$pdo->lastInsertId();
            }
            record_rep_location_pin(
                $pdo,
                $salesRepId,
                $sampleDate,
                $lat,
                $lng,
                null,
                'sample',
                'Sample provided: ' . (string)$accRow['business_name']
            );
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $ph = implode(',', array_fill(0, count($createdIds), '?'));
        $selStmt = $pdo->prepare("SELECT * FROM shop_samples WHERE id IN ($ph) ORDER BY id ASC");
        $selStmt->execute($createdIds);
        $accountMap = [$accountId => $accRow];
        $userMap = [(string)$user['id'] => $user, $salesRepId => $repRow];
        json_response(201, [
            'shopSamples' => array_map(
                static fn(array $ss): array => format_shop_sample_row($ss, $accountMap, $userMap),
                $selStmt->fetchAll()
            ),
        ]);
    }

    // PATCH /api/leads/:id
    if ($method === 'PATCH' && preg_match('#^/leads/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $leadId = $m[1];
        $body = read_json_body();
        $stage = (string)($body['stage'] ?? '');
        if (!preg_match(UUID_RE, $leadId) || !in_array($stage, VALID_STAGES, true)) {
            json_response(400, ['error' => 'Invalid lead ID or pipeline stage.']);
        }

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM leads WHERE id = :id LIMIT 1');
            $sel->execute([':id' => $leadId]);
            $existing = $sel->fetch();
            if (!$existing) {
                $pdo->rollBack();
                json_response(404, ['error' => 'Lead not found.']);
            }

            $notes = array_key_exists('competitorNotes', $body) && is_string($body['competitorNotes'])
                ? substr(trim($body['competitorNotes']), 0, 500)
                : $existing['competitor_notes'];
            if ($notes === '') {
                $notes = null;
            }
            $nextDate = $existing['next_followup_date'];
            if (array_key_exists('nextFollowupDate', $body)) {
                $rawNext = $body['nextFollowupDate'];
                if ($rawNext === null || $rawNext === '') {
                    $nextDate = null;
                } elseif (is_string($rawNext) && preg_match(DATE_RE, $rawNext)) {
                    $nextDate = $rawNext;
                }
            }
            $upd = $pdo->prepare('UPDATE leads SET stage = :stage, next_followup_date = :next_date, competitor_notes = :notes WHERE id = :id');
            $upd->execute([
                ':stage' => $stage,
                ':next_date' => $nextDate,
                ':notes' => $notes,
                ':id' => $leadId,
            ]);

            $createdAccount = null;
            $linkedExistingAccount = null;
            if ($existing['stage'] !== 'Converted' && $stage === 'Converted') {
                $dupAccStmt = $pdo->prepare('SELECT id, business_name FROM accounts WHERE phone = :phone LIMIT 1');
                $dupAccStmt->execute([':phone' => $existing['phone']]);
                $dupAcc = $dupAccStmt->fetch();
                if ($dupAcc) {
                    $linkedExistingAccount = [
                        'id' => (string)$dupAcc['id'],
                        'businessName' => (string)$dupAcc['business_name'],
                    ];
                } else {
                    $accId = uuidv4();
                    $insAcc = $pdo->prepare(
                        'INSERT INTO accounts (id, business_name, contact_person, phone, account_type, zone, address, potential_tier, is_repeat_customer)
                         VALUES (:id, :name, :contact, :phone, :type, :zone, :address, :potential, 0)'
                    );
                    $rawType = (string)($existing['lead_type'] ?: 'wholesaler');
                    $accType = in_array($rawType, VALID_TIERS, true) ? $rawType : 'wholesaler';
                    $convNote = $accType === $rawType
                        ? "Converted from {$existing['source']} lead"
                        : "Converted from {$existing['source']} lead ({$rawType})";
                    $insAcc->execute([
                        ':id' => $accId,
                        ':name' => $existing['business_name'],
                        ':contact' => $existing['contact_person'],
                        ':phone' => $existing['phone'],
                        ':type' => $accType,
                        ':zone' => $existing['city_zone'],
                        ':address' => $convNote,
                        ':potential' => $accType === 'distributor' ? 'Very High' : 'High',
                    ]);
                    $accSel = $pdo->prepare('SELECT * FROM accounts WHERE id = :id');
                    $accSel->execute([':id' => $accId]);
                    $accRow = $accSel->fetch();
                    if ($accRow) {
                        $createdAccount = [
                            'id' => (string)$accRow['id'],
                            'businessName' => (string)$accRow['business_name'],
                        ];
                    }
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $sel = $pdo->prepare('SELECT * FROM leads WHERE id = :id');
        $sel->execute([':id' => $leadId]);
        json_response(200, [
            'lead' => $sel->fetch(),
            'createdAccount' => $createdAccount,
            'linkedExistingAccount' => $linkedExistingAccount,
        ]);
    }

    // POST /api/competitor-surveys
    if ($method === 'POST' && $route === '/competitor-surveys') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $zone = trim((string)($body['zone'] ?? ''));
        $brand = trim((string)($body['competitorBrand'] ?? ''));
        $packSize = trim((string)($body['packSize'] ?? ''));
        if ($zone === '' || $brand === '' || $packSize === '' || !isset($body['price']) || !is_numeric($body['price'])) {
            json_response(400, ['error' => 'Zone, competitor brand, pack size, and price are required.']);
        }
        $scheme = isset($body['scheme']) && is_string($body['scheme']) ? trim($body['scheme']) : null;
        $notes = isset($body['notes']) && is_string($body['notes']) ? trim($body['notes']) : null;

        $ins = $pdo->prepare(
            'INSERT INTO competitor_surveys (zone, competitor_brand, pack_size, price, scheme, notes, logged_by)
             VALUES (:zone, :brand, :pack, :price, :scheme, :notes, :uid)'
        );
        $ins->execute([
            ':zone' => $zone,
            ':brand' => $brand,
            ':pack' => $packSize,
            ':price' => number_format((float)$body['price'], 2, '.', ''),
            ':scheme' => $scheme !== '' ? $scheme : null,
            ':notes' => $notes !== '' ? $notes : null,
            ':uid' => $user['id'],
        ]);
        $id = (int)$pdo->lastInsertId();
        $sel = $pdo->prepare('SELECT * FROM competitor_surveys WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(201, $sel->fetch() ?: []);
    }

    // POST /api/production/batches
    if ($method === 'POST' && $route === '/production/batches') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'production']);

        $body = read_json_body();
        $productId = (int)($body['productId'] ?? 0);
        $fragrance = trim((string)($body['fragrance'] ?? ''));
        $outers = (int)($body['outersProduced'] ?? 0);
        if ($productId < 1 || $fragrance === '' || $outers < 1) {
            json_response(400, ['error' => 'SKU, fragrance, and outers produced (>=1) are required.']);
        }
        $rawDate = $body['batchDate'] ?? null;
        $batchDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $wastageQty = isset($body['wastageQty']) && is_numeric($body['wastageQty']) ? (float)$body['wastageQty'] : 0.0;
        $wastageNotes = isset($body['wastageNotes']) && is_string($body['wastageNotes']) ? trim($body['wastageNotes']) : null;
        $rawConsumed = isset($body['rawMaterialConsumed']) && is_string($body['rawMaterialConsumed']) ? trim($body['rawMaterialConsumed']) : null;

        $pdo->beginTransaction();
        try {
            $ins = $pdo->prepare(
                'INSERT INTO production_batches (batch_date, product_id, fragrance, outers_produced, wastage_qty, wastage_notes, raw_material_consumed, logged_by)
                 VALUES (:bdate, :pid, :frag, :qty, :wqty, :wnotes, :raw, :uid)'
            );
            $ins->execute([
                ':bdate' => $batchDate,
                ':pid' => $productId,
                ':frag' => $fragrance,
                ':qty' => $outers,
                ':wqty' => number_format($wastageQty, 2, '.', ''),
                ':wnotes' => $wastageNotes !== '' ? $wastageNotes : null,
                ':raw' => $rawConsumed !== '' ? $rawConsumed : null,
                ':uid' => $user['id'],
            ]);
            $batchId = (int)$pdo->lastInsertId();

            $insLedger = $pdo->prepare(
                'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
                 VALUES (:pid, :frag, "IN_PRODUCTION", :qty, :note)'
            );
            $insLedger->execute([
                ':pid' => $productId,
                ':frag' => $fragrance,
                ':qty' => $outers,
                ':note' => "Factory Batch #$batchId ($batchDate)",
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $sel = $pdo->prepare('SELECT * FROM production_batches WHERE id = :id');
        $sel->execute([':id' => $batchId]);
        json_response(201, $sel->fetch() ?: []);
    }

    // POST /api/inventory/movements
    if ($method === 'POST' && $route === '/inventory/movements') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_manager', 'production']);

        $body = read_json_body();
        $productId = (int)($body['productId'] ?? 0);
        $fragrance = trim((string)($body['fragrance'] ?? ''));
        $movementType = (string)($body['movementType'] ?? '');
        $qtyOuters = (int)($body['qtyOuters'] ?? 0);
        if ($productId < 1 || $fragrance === '' || !in_array($movementType, VALID_MOVEMENTS, true) || $qtyOuters < 1) {
            json_response(400, ['error' => 'Valid SKU, fragrance, movement type, and quantity are required.']);
        }
        $refNote = isset($body['referenceNote']) && is_string($body['referenceNote']) ? trim($body['referenceNote']) : null;

        $ins = $pdo->prepare(
            'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
             VALUES (:pid, :frag, :mtype, :qty, :note)'
        );
        $ins->execute([
            ':pid' => $productId,
            ':frag' => $fragrance,
            ':mtype' => $movementType,
            ':qty' => $qtyOuters,
            ':note' => $refNote !== '' ? $refNote : null,
        ]);
        $id = (int)$pdo->lastInsertId();
        $sel = $pdo->prepare('SELECT * FROM inventory_ledger WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(201, $sel->fetch() ?: []);
    }

    // PATCH /api/raw-materials/:id
    if ($method === 'PATCH' && preg_match('#^/raw-materials/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'production']);

        $id = (int)$m[1];
        $body = read_json_body();
        if (!isset($body['currentStock']) || !is_numeric($body['currentStock'])) {
            json_response(400, ['error' => 'Valid raw material ID and stock quantity required.']);
        }
        $stock = max(0.0, (float)$body['currentStock']);
        if (isset($body['minReorderLevel']) && is_numeric($body['minReorderLevel'])) {
            $minLevel = max(0.0, (float)$body['minReorderLevel']);
            $upd = $pdo->prepare('UPDATE raw_materials SET current_stock = :stock, min_reorder_level = :min WHERE id = :id');
            $upd->execute([
                ':stock' => number_format($stock, 2, '.', ''),
                ':min' => number_format($minLevel, 2, '.', ''),
                ':id' => $id,
            ]);
        } else {
            $upd = $pdo->prepare('UPDATE raw_materials SET current_stock = :stock WHERE id = :id');
            $upd->execute([
                ':stock' => number_format($stock, 2, '.', ''),
                ':id' => $id,
            ]);
        }
        $sel = $pdo->prepare('SELECT * FROM raw_materials WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/products (Super Admin & Marketing Coordinator only)
    if ($method === 'POST' && $route === '/products') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $category = trim((string)($body['category'] ?? 'Combo Packs')) ?: 'Combo Packs';
        $productName = trim((string)($body['productName'] ?? ''));
        $weightLabel = trim((string)($body['weightLabel'] ?? ''));
        $stickCount = isset($body['stickCount']) && is_string($body['stickCount']) ? trim($body['stickCount']) : null;
        $fragsRaw = $body['fragrances'] ?? ['Standard'];
        $fragrances = is_array($fragsRaw)
            ? array_values(array_filter(array_map(static fn($f) => trim((string)$f), $fragsRaw), static fn($f) => $f !== ''))
            : array_values(array_filter(array_map('trim', explode(',', (string)$fragsRaw)), static fn($f) => $f !== ''));
        if (count($fragrances) === 0) {
            $fragrances = ['Standard'];
        }
        $mrp = isset($body['mrp']) && is_numeric($body['mrp']) ? max(0.0, (float)$body['mrp']) : -1;
        $schemeLabel = isset($body['schemeLabel']) && is_string($body['schemeLabel']) ? trim($body['schemeLabel']) : 'Standard';
        $minStockOuters = isset($body['minStockOuters']) && is_numeric($body['minStockOuters'])
            ? max(0, (int)$body['minStockOuters'])
            : 20;

        if ($productName === '' || $weightLabel === '' || $mrp < 0) {
            json_response(400, ['error' => 'Product name, pack weight label, and valid MRP are required.']);
        }

        $retailerRate = isset($body['retailerRate']) && is_numeric($body['retailerRate']) ? max(0.0, (float)$body['retailerRate']) : $mrp;
        $wholesalerRate = isset($body['wholesalerRate']) && is_numeric($body['wholesalerRate']) ? max(0.0, (float)$body['wholesalerRate']) : $retailerRate;
        $distributorRate = isset($body['distributorRate']) && is_numeric($body['distributorRate']) ? max(0.0, (float)$body['distributorRate']) : $wholesalerRate;

        $pdo->beginTransaction();
        try {
            $insProd = $pdo->prepare(
                'INSERT INTO products (category, product_name, weight_label, stick_count, fragrances, mrp, scheme_label, outer_paid_qty, outer_free_qty, min_stock_outers, is_active)
                 VALUES (:cat, :name, :weight, :sticks, :frags, :mrp, :scheme, 1, 0, :min_stock, 1)'
            );
            $insProd->execute([
                ':cat' => $category,
                ':name' => $productName,
                ':weight' => $weightLabel,
                ':sticks' => ($stickCount !== null && $stickCount !== '') ? $stickCount : null,
                ':frags' => json_encode($fragrances, JSON_UNESCAPED_UNICODE),
                ':mrp' => number_format($mrp, 2, '.', ''),
                ':scheme' => $schemeLabel !== '' ? $schemeLabel : 'Standard',
                ':min_stock' => $minStockOuters,
            ]);
            $productId = (int)$pdo->lastInsertId();

            $insPrice = $pdo->prepare(
                'INSERT INTO product_prices (product_id, tier, price_with_scheme, price_without_scheme, notes)
                 VALUES (:pid, :tier, :rate, :rate2, :notes)'
            );
            foreach ([
                ['retailer', $retailerRate],
                ['wholesaler', $wholesalerRate],
                ['distributor', $distributorRate],
            ] as [$tier, $rate]) {
                $formatted = number_format($rate, 2, '.', '');
                $insPrice->execute([
                    ':pid' => $productId,
                    ':tier' => $tier,
                    ':rate' => $formatted,
                    ':rate2' => $formatted,
                    ':notes' => "$rate/outer",
                ]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $sel = $pdo->prepare('SELECT * FROM products WHERE id = :id');
        $sel->execute([':id' => $productId]);
        json_response(201, $sel->fetch() ?: []);
    }

    // PATCH /api/products/:id (Super Admin & Marketing Coordinator only)
    if ($method === 'PATCH' && preg_match('#^/products/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $productId = (int)$m[1];
        $sel = $pdo->prepare('SELECT * FROM products WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $productId]);
        $existing = $sel->fetch();
        if (!$existing) {
            json_response(404, ['error' => 'Product not found.']);
        }

        $body = read_json_body();
        $productName = array_key_exists('productName', $body)
            ? trim((string)$body['productName'])
            : (string)$existing['product_name'];
        $category = array_key_exists('category', $body)
            ? trim((string)$body['category'])
            : (string)$existing['category'];
        $weightLabel = array_key_exists('weightLabel', $body)
            ? trim((string)$body['weightLabel'])
            : (string)$existing['weight_label'];
        $stickCount = array_key_exists('stickCount', $body)
            ? (is_string($body['stickCount']) ? trim($body['stickCount']) : null)
            : $existing['stick_count'];
        $schemeLabel = array_key_exists('schemeLabel', $body)
            ? (is_string($body['schemeLabel']) ? trim($body['schemeLabel']) : null)
            : $existing['scheme_label'];
        $mrp = array_key_exists('mrp', $body) && is_numeric($body['mrp'])
            ? max(0.0, (float)$body['mrp'])
            : (float)$existing['mrp'];
        $minStockOuters = array_key_exists('minStockOuters', $body) && is_numeric($body['minStockOuters'])
            ? max(0, (int)$body['minStockOuters'])
            : (int)$existing['min_stock_outers'];
        $isActive = array_key_exists('isActive', $body)
            ? (!empty($body['isActive']) ? 1 : 0)
            : (int)$existing['is_active'];

        $fragrancesJson = (string)$existing['fragrances'];
        if (array_key_exists('fragrances', $body)) {
            $fragsRaw = $body['fragrances'];
            $fragrances = is_array($fragsRaw)
                ? array_values(array_filter(array_map(static fn($f) => trim((string)$f), $fragsRaw), static fn($f) => $f !== ''))
                : array_values(array_filter(array_map('trim', explode(',', (string)$fragsRaw)), static fn($f) => $f !== ''));
            if (count($fragrances) > 0) {
                $fragrancesJson = json_encode($fragrances, JSON_UNESCAPED_UNICODE);
            }
        }

        if ($productName === '' || $category === '' || $weightLabel === '') {
            json_response(400, ['error' => 'Product name, category, and weight label are required.']);
        }

        $upd = $pdo->prepare(
            'UPDATE products
             SET category = :cat, product_name = :name, weight_label = :weight, stick_count = :sticks, fragrances = :frags, mrp = :mrp, scheme_label = :scheme, min_stock_outers = :min_stock, is_active = :active
             WHERE id = :id'
        );
        $upd->execute([
            ':cat' => $category,
            ':name' => $productName,
            ':weight' => $weightLabel,
            ':sticks' => ($stickCount !== null && $stickCount !== '') ? $stickCount : null,
            ':frags' => $fragrancesJson,
            ':mrp' => number_format($mrp, 2, '.', ''),
            ':scheme' => ($schemeLabel !== null && $schemeLabel !== '') ? $schemeLabel : null,
            ':min_stock' => $minStockOuters,
            ':active' => $isActive,
            ':id' => $productId,
        ]);

        $sel->execute([':id' => $productId]);
        json_response(200, $sel->fetch() ?: []);
    }

    // PATCH /api/prices/:id
    if ($method === 'PATCH' && preg_match('#^/prices/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $id = (int)$m[1];
        $body = read_json_body();
        if (!isset($body['priceWithScheme']) || !is_numeric($body['priceWithScheme']) || (float)$body['priceWithScheme'] < 0) {
            json_response(400, ['error' => 'Valid price entry ID and non-negative rate required.']);
        }
        $rate = (float)$body['priceWithScheme'];
        $without = (isset($body['priceWithoutScheme']) && $body['priceWithoutScheme'] !== '' && is_numeric($body['priceWithoutScheme']))
            ? number_format((float)$body['priceWithoutScheme'], 2, '.', '')
            : null;
        $notes = array_key_exists('notes', $body) && is_string($body['notes']) ? trim($body['notes']) : null;

        $upd = $pdo->prepare(
            'UPDATE product_prices SET price_with_scheme = :rate, price_without_scheme = :without, notes = COALESCE(:notes, notes) WHERE id = :id'
        );
        $upd->execute([
            ':rate' => number_format($rate, 2, '.', ''),
            ':without' => $without,
            ':notes' => $notes,
            ':id' => $id,
        ]);
        $sel = $pdo->prepare('SELECT * FROM product_prices WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/prices/recalculate-margins (Apply 11.5% Wholesaler & 15.35% Distributor off Retailer rate)
    if ($method === 'POST' && $route === '/prices/recalculate-margins') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $onlyProductId = isset($body['productId']) && is_numeric($body['productId']) ? (int)$body['productId'] : null;

        $sql = "SELECT product_id, price_with_scheme FROM product_prices WHERE tier = 'retailer'";
        $params = [];
        if ($onlyProductId !== null) {
            $sql .= ' AND product_id = :pid';
            $params[':pid'] = $onlyProductId;
        }
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $retailerRows = $stmt->fetchAll();

        $upd = $pdo->prepare(
            "UPDATE product_prices
             SET price_with_scheme = :rate,
                 price_without_scheme = CASE WHEN price_without_scheme IS NOT NULL THEN :without ELSE NULL END,
                 notes = :notes
             WHERE product_id = :pid AND tier = :tier"
        );
        $updatedCount = 0;
        foreach ($retailerRows as $row) {
            $pid = (int)$row['product_id'];
            $calc = calculate_uniform_margin_rates((float)$row['price_with_scheme']);
            foreach (['wholesaler' => '11.5%', 'distributor' => '15.35%'] as $t => $pctLabel) {
                $r = number_format((float)$calc[$t], 2, '.', '');
                $upd->execute([
                    ':rate' => $r,
                    ':without' => $r,
                    ':notes' => number_format((float)$calc[$t], 1, '.', '') . " ({$pctLabel} off Retailer)",
                    ':pid' => $pid,
                    ':tier' => $t,
                ]);
                $updatedCount += $upd->rowCount();
            }
        }

        $all = $pdo->query('SELECT * FROM product_prices ORDER BY product_id ASC, id ASC')->fetchAll();
        $formatted = array_map(static fn(array $pr): array => [
            'id' => (int)$pr['id'],
            'productId' => (int)$pr['product_id'],
            'tier' => (string)$pr['tier'],
            'priceWithScheme' => (string)$pr['price_with_scheme'],
            'priceWithoutScheme' => $pr['price_without_scheme'] !== null ? (string)$pr['price_without_scheme'] : null,
            'notes' => $pr['notes'] !== null ? (string)$pr['notes'] : null,
        ], $all);

        json_response(200, [
            'ok' => true,
            'updatedRows' => $updatedCount,
            'prices' => $formatted,
        ]);
    }

    // POST /api/users (Create team user with local password)
    if ($method === 'POST' && $route === '/users') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $body = read_json_body();
        $fullName = trim((string)($body['fullName'] ?? ''));
        $email = trim(strtolower((string)($body['email'] ?? '')));
        $phone = trim((string)($body['phone'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $role = (string)($body['role'] ?? 'sales_rep');
        $assignedZone = trim((string)($body['assignedZone'] ?? '')) ?: 'General';

        if ($fullName === '' || $phone === '' || strlen($password) < 6) {
            json_response(400, ['error' => 'Full name, phone number, and password (min 6 characters) are required.']);
        }
        if (!in_array($role, VALID_ROLES, true)) {
            json_response(400, ['error' => 'Valid team role is required.']);
        }
        if ($role === 'superadmin' && $user['role'] !== 'superadmin') {
            json_response(403, ['error' => 'Only a Super Admin can create another Super Admin account.']);
        }

        $id = uuidv4();
        $ins = $pdo->prepare(
            'INSERT INTO users (id, email, full_name, phone, password_hash, role, assigned_zone, is_active)
             VALUES (:id, :email, :name, :phone, :hash, :role, :zone, 1)'
        );
        $ins->execute([
            ':id' => $id,
            ':email' => $email !== '' ? $email : null,
            ':name' => $fullName,
            ':phone' => $phone,
            ':hash' => password_hash($password, PASSWORD_DEFAULT),
            ':role' => $role,
            ':zone' => $assignedZone,
        ]);

        $sel = $pdo->prepare('SELECT * FROM users WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(201, format_user($sel->fetch()));
    }

    // PATCH /api/users/:id
    if ($method === 'PATCH' && preg_match('#^/users/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $userId = $m[1];
        $body = read_json_body();
        $role = (string)($body['role'] ?? '');
        if (!preg_match(UUID_RE, $userId) || !in_array($role, VALID_ROLES, true)) {
            json_response(400, ['error' => 'Valid user ID and role required.']);
        }

        $targetSel = $pdo->prepare('SELECT * FROM users WHERE id = :id LIMIT 1');
        $targetSel->execute([':id' => $userId]);
        $targetUser = $targetSel->fetch();
        if (!$targetUser) {
            json_response(404, ['error' => 'User not found.']);
        }

        if (($targetUser['role'] === 'superadmin' || $role === 'superadmin') && $user['role'] !== 'superadmin') {
            json_response(403, ['error' => 'Only a Super Admin can modify or assign the Super Admin role.']);
        }

        $fullName = array_key_exists('fullName', $body) && is_string($body['fullName'])
            ? trim($body['fullName'])
            : (string)$targetUser['full_name'];
        $phone = array_key_exists('phone', $body) && is_string($body['phone'])
            ? trim($body['phone'])
            : (string)$targetUser['phone'];
        $email = array_key_exists('email', $body)
            ? (is_string($body['email']) ? trim(strtolower($body['email'])) : '')
            : (string)($targetUser['email'] ?? '');

        if ($fullName === '' || $phone === '') {
            json_response(400, ['error' => 'Full name and phone number are required.']);
        }

        $assignedZone = isset($body['assignedZone']) && is_string($body['assignedZone'])
            ? trim($body['assignedZone'])
            : null;
        $newPassword = isset($body['newPassword']) && is_string($body['newPassword'])
            ? $body['newPassword']
            : '';
        $hasIsActive = array_key_exists('isActive', $body);
        $isActiveVal = $hasIsActive ? (!empty($body['isActive']) ? 1 : 0) : (int)$targetUser['is_active'];

        if ($hasIsActive && $isActiveVal === 0 && (string)$user['id'] === $userId) {
            json_response(400, ['error' => 'You cannot deactivate your own currently signed-in account.']);
        }

        if ($newPassword !== '' && strlen($newPassword) < 6) {
            json_response(400, ['error' => 'New password must be at least 6 characters.']);
        }

        $upd = $pdo->prepare(
            'UPDATE users SET full_name = :name, phone = :phone, email = :email, role = :role, assigned_zone = COALESCE(:zone, assigned_zone), is_active = :active WHERE id = :id'
        );
        $upd->execute([
            ':name' => $fullName,
            ':phone' => $phone,
            ':email' => $email !== '' ? $email : null,
            ':role' => $role,
            ':zone' => $assignedZone,
            ':active' => $isActiveVal,
            ':id' => $userId,
        ]);

        if ($newPassword !== '') {
            $pwUpd = $pdo->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
            $pwUpd->execute([
                ':hash' => password_hash($newPassword, PASSWORD_DEFAULT),
                ':id' => $userId,
            ]);
        }

        // Revoke active sessions if password was reset or user was deactivated
        // Keep current session alive if Super Admin updates their own password while logged in
        if ($isActiveVal === 0) {
            $delSess = $pdo->prepare('DELETE FROM auth_sessions WHERE user_id = :id');
            $delSess->execute([':id' => $userId]);
        } elseif ($newPassword !== '') {
            if ((string)$user['id'] === $userId) {
                $curTok = get_bearer_token();
                if ($curTok !== null) {
                    $delSess = $pdo->prepare('DELETE FROM auth_sessions WHERE user_id = :id AND token_hash != :cur');
                    $delSess->execute([':id' => $userId, ':cur' => hash('sha256', $curTok)]);
                }
            } else {
                $delSess = $pdo->prepare('DELETE FROM auth_sessions WHERE user_id = :id');
                $delSess->execute([':id' => $userId]);
            }
        }

        $sel = $pdo->prepare('SELECT * FROM users WHERE id = :id');
        $sel->execute([':id' => $userId]);
        $row = $sel->fetch();
        if (!$row) {
            json_response(404, ['error' => 'User not found.']);
        }
        json_response(200, format_user($row));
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
