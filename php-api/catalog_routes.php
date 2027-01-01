<?php
/**
 * Bliss CRM - Production, Inventory, Raw Materials, Products, Pricing & Users Routes
 */
declare(strict_types=1);

function handle_catalog_routes(PDO $pdo, string $method, string $route): bool
{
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

    // DELETE /api/products/:id (Safe Delete for unused SKUs; Safe Archive is_active=0 when linked to orders/invoices/batches)
    if ($method === 'DELETE' && preg_match('#^/products/(\d+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator']);

        $productId = (int)$m[1];
        $sel = $pdo->prepare('SELECT id, product_name FROM products WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $productId]);
        $existing = $sel->fetch();
        if (!$existing) {
            json_response(404, ['error' => 'Product not found.']);
        }

        $usedStmt = $pdo->prepare(
            'SELECT
                (SELECT COUNT(*) FROM order_items WHERE product_id = :p1)
                + (SELECT COUNT(*) FROM inventory_ledger WHERE product_id = :p2)
                + (SELECT COUNT(*) FROM production_batches WHERE product_id = :p3)
                + (SELECT COUNT(*) FROM invoice_items WHERE product_id = :p4) AS ref_count'
        );
        $usedStmt->execute([':p1' => $productId, ':p2' => $productId, ':p3' => $productId, ':p4' => $productId]);
        $refCount = (int)$usedStmt->fetchColumn();

        if ($refCount === 0) {
            $pdo->prepare('DELETE FROM products WHERE id = :id')->execute([':id' => $productId]);
            json_response(200, [
                'ok' => true,
                'mode' => 'deleted',
                'id' => $productId,
                'message' => "\"{$existing['product_name']}\" deleted permanently (it had no orders, stock, or invoice records).",
            ]);
        }

        $pdo->prepare('UPDATE products SET is_active = 0 WHERE id = :id')->execute([':id' => $productId]);
        json_response(200, [
            'ok' => true,
            'mode' => 'archived',
            'id' => $productId,
            'message' => "\"{$existing['product_name']}\" is used in past orders/stock/invoices, so it was archived (Inactive) — hidden from new orders while keeping all past invoices & tallies 100% safe.",
        ]);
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

    // POST /api/prices/recalculate-margins (Apply 11.5% Wholesaler & 16% Distributor off Retailer rate)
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
            foreach (['wholesaler' => '11.5%', 'distributor' => '16%'] as $t => $pctLabel) {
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

    // PATCH /api/settings/sankranti-offer (Super Admin global master toggle: Yes = Apply Offer, No = Regular Rate)
    if ($method === 'PATCH' && $route === '/settings/sankranti-offer') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);

        $body = read_json_body();
        if (!array_key_exists('enabled', $body) || !is_bool($body['enabled'])) {
            json_response(400, ['error' => 'Boolean field "enabled" is required.']);
        }
        $enabled = $body['enabled'] ? 1 : 0;
        $pdo->exec("INSERT IGNORE INTO billing_settings (id, company_name) VALUES (1, 'AI Enterprises — Bliss Premium Agarbatti')");
        try {
            $pdo->prepare('UPDATE billing_settings SET sankranti_offer_enabled = :en WHERE id = 1')
                ->execute([':en' => $enabled]);
        } catch (Throwable $e) {
            if (stripos($e->getMessage(), 'sankranti_offer_enabled') !== false) {
                $pdo->exec('ALTER TABLE billing_settings ADD COLUMN sankranti_offer_enabled TINYINT(1) NOT NULL DEFAULT 1');
                $pdo->prepare('UPDATE billing_settings SET sankranti_offer_enabled = :en WHERE id = 1')
                    ->execute([':en' => $enabled]);
            } else {
                throw $e;
            }
        }

        json_response(200, [
            'ok' => true,
            'sankrantiOfferEnabled' => (bool)$enabled,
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

    // POST /api/users/:id/avatar (Super Admin ONLY — upload or replace a user's profile picture)
    if ($method === 'POST' && preg_match('#^/users/([^/]+)/avatar$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_users_avatar_column($pdo);

        $targetId = $m[1];
        if (!preg_match(UUID_RE, $targetId)) {
            json_response(400, ['error' => 'Valid user ID is required.']);
        }
        $sel = $pdo->prepare('SELECT * FROM users WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $targetId]);
        $target = $sel->fetch();
        if (!$target) {
            json_response(404, ['error' => 'User not found.']);
        }

        $body = read_json_body();
        $newPath = save_user_avatar($targetId, $body['avatarDataUrl'] ?? null);
        remove_user_avatar_file($target['avatar_url'] ?? null);

        $pdo->prepare('UPDATE users SET avatar_url = :av WHERE id = :id')
            ->execute([':av' => $newPath, ':id' => $targetId]);

        $sel->execute([':id' => $targetId]);
        json_response(200, format_user($sel->fetch()));
    }

    // DELETE /api/users/:id/avatar (Super Admin ONLY — remove profile picture)
    if ($method === 'DELETE' && preg_match('#^/users/([^/]+)/avatar$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_users_avatar_column($pdo);

        $targetId = $m[1];
        if (!preg_match(UUID_RE, $targetId)) {
            json_response(400, ['error' => 'Valid user ID is required.']);
        }
        $sel = $pdo->prepare('SELECT * FROM users WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $targetId]);
        $target = $sel->fetch();
        if (!$target) {
            json_response(404, ['error' => 'User not found.']);
        }
        remove_user_avatar_file($target['avatar_url'] ?? null);
        $pdo->prepare('UPDATE users SET avatar_url = NULL WHERE id = :id')
            ->execute([':id' => $targetId]);

        $sel->execute([':id' => $targetId]);
        json_response(200, format_user($sel->fetch()));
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

    return false;
}
