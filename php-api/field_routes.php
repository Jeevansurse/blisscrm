<?php
/**
 * Bliss CRM - Accounts, Beats, GPS Tracking, Leads, Samples & Surveys Routes
 */
declare(strict_types=1);

function handle_field_routes(PDO $pdo, string $method, string $route): bool
{
    // POST /api/accounts (Sales Rep can directly add Retailer B2C only; Wholesaler/Distributor goes to Sales Manager, Marketing Manager & Super Admin approval)
    if ($method === 'POST' && $route === '/accounts') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'sales_rep']);

        $body = read_json_body();
        $businessName = trim((string)($body['businessName'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $accountType = (string)($body['accountType'] ?? '');
        $zone = trim((string)($body['zone'] ?? ''));
        $gstin = isset($body['gstin']) && is_string($body['gstin'])
            ? strtoupper(substr(trim($body['gstin']), 0, 32))
            : '';
        if ($gstin !== '' && !is_valid_gstin($gstin)) {
            json_response(400, ['error' => 'Invalid 15-character GSTIN format (e.g., 27ALLPL1666M1ZJ).']);
        }
        if (is_marketing_manager_role((string)$user['role']) && !in_array($accountType, ['wholesaler', 'distributor'], true)) {
            json_response(403, ['error' => 'Marketing Manager creates Wholesaler and Distributor accounts only.']);
        }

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
        $remarks = isset($body['remarks']) && is_string($body['remarks']) ? substr(trim($body['remarks']), 0, 500) : null;
        $canRemoteAddAccount = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager'], true);
        $locationSource = 'gps';
        if ($canRemoteAddAccount) {
            $gpsPair = is_valid_gps_pair($body['latitude'] ?? null, $body['longitude'] ?? null);
            $mapInput = isset($body['mapInput']) && is_string($body['mapInput']) ? trim($body['mapInput']) : '';
            if (!$gpsPair && $mapInput !== '') {
                $resolvedMap = resolve_google_maps_coords($mapInput);
                if ($resolvedMap === null) {
                    json_response(422, ['error' => 'Could not extract coordinates from the Google Maps link/coordinates provided.']);
                }
                $gpsPair = [$resolvedMap['lat'], $resolvedMap['lng']];
                $locationSource = $resolvedMap['source'];
            } elseif ($gpsPair && $mapInput !== '') {
                $locationSource = 'map_link';
            } elseif (!$gpsPair) {
                $locationSource = null;
            }
            $lat = $gpsPair ? $gpsPair[0] : null;
            $lng = $gpsPair ? $gpsPair[1] : null;
        } else {
            [$lat, $lng] = assert_valid_gps(
                $body['latitude'] ?? null,
                $body['longitude'] ?? null,
                'Live GPS location is required to add a new shop. Please enable location and try again.'
            );
        }

        // Field Sales Reps cannot directly create B2B Wholesalers/Distributors — create pending approval request
        if ((string)$user['role'] === 'sales_rep' && in_array($accountType, ['wholesaler', 'distributor'], true)) {
            $appIns = $pdo->prepare(
                'INSERT INTO account_applications
                 (id, business_name, contact_person, phone, requested_tier, zone, address, gstin, potential_tier, latitude, longitude, remarks, status, requested_by)
                 VALUES (:id, :name, :contact, :phone, :tier, :zone, :address, :gstin, :potential, :lat, :lng, :remarks, "Pending", :req_by)'
            );
            $appIns->execute([
                ':id' => $id,
                ':name' => $businessName,
                ':contact' => $contact !== '' ? $contact : null,
                ':phone' => $phone,
                ':tier' => $accountType,
                ':zone' => $zone,
                ':address' => $address !== '' ? $address : null,
                ':gstin' => $gstin !== '' ? $gstin : null,
                ':potential' => $potential,
                ':lat' => $lat,
                ':lng' => $lng,
                ':remarks' => $remarks !== '' ? $remarks : null,
                ':req_by' => $user['id'],
            ]);
            $appSel = $pdo->prepare('SELECT * FROM account_applications WHERE id = :id');
            $appSel->execute([':id' => $id]);
            $appRow = $appSel->fetch();
            json_response(201, [
                'pendingApproval' => true,
                'application' => format_account_application_row($appRow, [(string)$user['id'] => $user]),
            ]);
        }

        $ins = $pdo->prepare(
            'INSERT INTO accounts (id, business_name, contact_person, phone, account_type, zone, address, gstin, potential_tier, latitude, longitude, location_source, location_updated_by, is_repeat_customer, is_active, created_by)
             VALUES (:id, :name, :contact, :phone, :type, :zone, :address, :gstin, :potential, :lat, :lng, :loc_src, :loc_by, 0, 1, :created_by)'
        );
        $ins->execute([
            ':id' => $id,
            ':name' => $businessName,
            ':contact' => $contact !== '' ? $contact : null,
            ':phone' => $phone,
            ':type' => $accountType,
            ':zone' => $zone,
            ':address' => $address !== '' ? $address : null,
            ':gstin' => $gstin !== '' ? $gstin : null,
            ':potential' => $potential,
            ':lat' => $lat,
            ':lng' => $lng,
            ':loc_src' => $locationSource,
            ':loc_by' => ($lat !== null && $lng !== null) ? $user['id'] : null,
            ':created_by' => $user['id'],
        ]);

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
            'segment' => account_segment((string)$a['account_type']),
            'zone' => (string)$a['zone'],
            'address' => $a['address'],
            'gstin' => $a['gstin'] !== null ? (string)$a['gstin'] : '',
            'potentialTier' => $a['potential_tier'],
            'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
            'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
            'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
            'isActive' => !isset($a['is_active']) || (bool)(int)$a['is_active'],
            'createdBy' => isset($a['created_by']) && $a['created_by'] !== null ? (string)$a['created_by'] : null,
            'createdAt' => iso_ist((string)$a['created_at']) ?? '',
        ]);
    }

    // PATCH /api/account-applications/:id (Approve/Reject B2B Wholesaler/Distributor request by Sales Manager, Marketing Manager or Super Admin)
    if ($method === 'PATCH' && preg_match('#^/account-applications/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'sales_manager', 'marketing_manager', 'marketing_manager_2', 'marketing_coordinator']);

        $appId = $m[1];
        if (!preg_match(UUID_RE, $appId)) {
            json_response(400, ['error' => 'Invalid B2B application ID.']);
        }
        $body = read_json_body();
        $action = (string)($body['action'] ?? '');
        if (!in_array($action, ['Approve', 'Reject'], true)) {
            json_response(400, ['error' => 'Action must be Approve or Reject.']);
        }
        $reviewNotes = isset($body['reviewNotes']) && is_string($body['reviewNotes'])
            ? substr(trim($body['reviewNotes']), 0, 500)
            : null;
        $overrideTier = isset($body['requestedTier']) && in_array((string)$body['requestedTier'], ['wholesaler', 'distributor'], true)
            ? (string)$body['requestedTier']
            : null;

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM account_applications WHERE id = :id LIMIT 1 FOR UPDATE');
            $sel->execute([':id' => $appId]);
            $app = $sel->fetch();
            if (!$app) {
                $pdo->rollBack();
                json_response(404, ['error' => 'B2B application not found.']);
            }
            if ((string)$app['status'] !== 'Pending') {
                $pdo->rollBack();
                json_response(400, ['error' => 'This B2B application has already been reviewed.']);
            }

            $createdAccId = null;
            if ($action === 'Approve') {
                $createdAccId = uuidv4();
                $finalTier = $overrideTier ?: (string)$app['requested_tier'];
                $pdo->prepare(
                    'INSERT INTO accounts
                     (id, business_name, contact_person, phone, account_type, zone, address, gstin, potential_tier, latitude, longitude, is_repeat_customer, is_active, created_by)
                     VALUES (:id, :name, :contact, :phone, :type, :zone, :address, :gstin, :potential, :lat, :lng, 0, 1, :created_by)'
                )->execute([
                    ':id' => $createdAccId,
                    ':name' => (string)$app['business_name'],
                    ':contact' => $app['contact_person'],
                    ':phone' => (string)$app['phone'],
                    ':type' => $finalTier,
                    ':zone' => (string)$app['zone'],
                    ':address' => $app['address'],
                    ':gstin' => $app['gstin'] ?? null,
                    ':potential' => $app['potential_tier'] ?? 'High',
                    ':lat' => $app['latitude'],
                    ':lng' => $app['longitude'],
                    ':created_by' => (string)$app['requested_by'],
                ]);
                if ($app['latitude'] !== null && $app['longitude'] !== null) {
                    record_rep_location_pin(
                        $pdo,
                        (string)$app['requested_by'],
                        today_ist(),
                        (float)$app['latitude'],
                        (float)$app['longitude'],
                        'shop_added',
                        "Approved B2B {$finalTier}: {$app['business_name']} ({$app['zone']})"
                    );
                }
            }

            $pdo->prepare(
                'UPDATE account_applications
                 SET status = :st,
                     reviewed_by = :rby,
                     review_notes = :rnotes,
                     created_account_id = :acc_id,
                     reviewed_at = NOW()
                 WHERE id = :id'
            )->execute([
                ':st' => $action === 'Approve' ? 'Approved' : 'Rejected',
                ':rby' => $user['id'],
                ':rnotes' => $reviewNotes !== '' ? $reviewNotes : null,
                ':acc_id' => $createdAccId,
                ':id' => $appId,
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(200, [
            'ok' => true,
            'id' => $appId,
            'status' => $action === 'Approve' ? 'Approved' : 'Rejected',
            'createdAccountId' => $createdAccId,
        ]);
    }

    // PATCH /api/accounts/:id/location (Delivery / Field Rep / Manager pin fix or Map Link resolution)
    if ($method === 'PATCH' && preg_match('#^/accounts/([^/]+)/location$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['sales_rep', 'delivery', 'sales_manager', 'marketing_manager', 'marketing_manager_2', 'marketing_coordinator', 'superadmin', 'owner']);

        $accId = $m[1];
        if (!preg_match(UUID_RE, $accId)) {
            json_response(400, ['error' => 'Invalid shop/account ID.']);
        }
        $sel = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $accId]);
        $accRow = $sel->fetch();
        if (!$accRow) {
            json_response(404, ['error' => 'Shop account not found.']);
        }

        $role = (string)$user['role'];
        // Scope guard to prevent cross-zone / unrelated IDOR pin tampering
        if ($role === 'sales_rep') {
            $today = today_ist();
            $beatStmt = $pdo->prepare('SELECT zone_name FROM daily_beats WHERE beat_date = :d AND sales_rep_id = :uid LIMIT 1');
            $beatStmt->execute([':d' => $today, ':uid' => $user['id']]);
            $beatZone = trim((string)($beatStmt->fetchColumn() ?: ''));
            $repZone = trim((string)($user['assigned_zone'] ?? ''));
            $accZone = trim((string)$accRow['zone']);
            $allowedByZone = (strcasecmp($repZone, 'All') === 0)
                || ($repZone !== '' && strcasecmp($repZone, $accZone) === 0)
                || ($beatZone !== '' && strcasecmp($beatZone, $accZone) === 0)
                || ((string)($accRow['created_by'] ?? '') === (string)$user['id']);
            if (!$allowedByZone) {
                json_response(403, ['error' => 'You can only update GPS locations for outlets in your assigned zone.']);
            }
        } elseif ($role === 'delivery') {
            $delivCheck = $pdo->prepare(
                "SELECT COUNT(*) FROM orders
                 WHERE account_id = :aid AND visit_outcome = 'Order Booked'
                   AND dispatch_status IN ('Dispatched', 'Delivered')
                   AND order_date >= DATE_SUB(:d, INTERVAL 7 DAY)"
            );
            $delivCheck->execute([':aid' => $accId, ':d' => today_ist()]);
            if ((int)$delivCheck->fetchColumn() === 0) {
                json_response(403, ['error' => 'Delivery team can only update GPS coordinates for outlets with an active Dispatched/Delivered order.']);
            }
        } elseif (is_marketing_manager_role($role) && !in_array((string)$accRow['account_type'], ['wholesaler', 'distributor'], true)) {
            json_response(403, ['error' => 'Marketing Manager can only update coordinates for Wholesaler and Distributor accounts.']);
        }

        $body = read_json_body();
        $gpsPair = is_valid_gps_pair($body['latitude'] ?? null, $body['longitude'] ?? null);
        $locSource = 'gps';
        $mapInput = isset($body['mapInput']) && is_string($body['mapInput']) ? trim($body['mapInput']) : '';
        if (!$gpsPair && $mapInput !== '' && !in_array($role, ['sales_rep', 'delivery'], true)) {
            $resolved = resolve_google_maps_coords($mapInput);
            if ($resolved === null) {
                json_response(422, ['error' => 'Could not extract valid coordinates from that Google Maps link or text.']);
            }
            $lat = $resolved['lat'];
            $lng = $resolved['lng'];
            $locSource = $resolved['source'];
        } else {
            [$lat, $lng] = assert_valid_gps(
                $body['latitude'] ?? null,
                $body['longitude'] ?? null,
                'Valid GPS coordinates are required to update shop location.'
            );
        }

        $pdo->prepare('UPDATE accounts SET latitude = :lat, longitude = :lng, location_source = :lsrc, location_updated_by = :lby WHERE id = :id')
            ->execute([':lat' => $lat, ':lng' => $lng, ':lsrc' => $locSource, ':lby' => $user['id'], ':id' => $accId]);

        json_response(200, ['ok' => true, 'id' => $accId, 'latitude' => $lat, 'longitude' => $lng, 'locationSource' => $locSource]);
    }

    // PATCH /api/accounts/:id (Data management: Super Admin, Coordinator & B2B Marketing Manager)
    if ($method === 'PATCH' && preg_match('#^/accounts/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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
        $gstin = array_key_exists('gstin', $body)
            ? (is_string($body['gstin']) ? strtoupper(substr(trim($body['gstin']), 0, 32)) : null)
            : ($existing['gstin'] ?? null);
        if ($gstin !== null && $gstin !== '' && !is_valid_gstin($gstin)) {
            json_response(400, ['error' => 'Invalid 15-character GSTIN format (e.g., 27ALLPL1666M1ZJ).']);
        }
        if (is_marketing_manager_role((string)$user['role']) && !in_array($accountType, ['wholesaler', 'distributor'], true)) {
            json_response(403, ['error' => 'Marketing Manager can only edit Wholesaler and Distributor accounts.']);
        }
        $creditLimit = array_key_exists('creditLimit', $body)
            ? ($body['creditLimit'] === null || $body['creditLimit'] === '' ? null : max(0.0, (float)$body['creditLimit']))
            : ($existing['credit_limit'] !== null ? (float)$existing['credit_limit'] : null);
        $creditDays = array_key_exists('creditDays', $body) && is_numeric($body['creditDays'])
            ? max(0, (int)$body['creditDays'])
            : (int)($existing['credit_days'] ?? 15);
        $isActive = array_key_exists('isActive', $body)
            ? ((bool)$body['isActive'] ? 1 : 0)
            : (isset($existing['is_active']) ? (int)$existing['is_active'] : 1);

        $upd = $pdo->prepare(
            'UPDATE accounts
             SET business_name = :name, contact_person = :contact, phone = :phone, account_type = :type, zone = :zone, address = :address, gstin = :gstin, potential_tier = :potential, credit_limit = :climit, credit_days = :cdays, is_active = :active
             WHERE id = :id'
        );
        $upd->execute([
            ':name' => $businessName,
            ':contact' => ($contact !== null && $contact !== '') ? $contact : null,
            ':phone' => $phone,
            ':type' => $accountType,
            ':zone' => $zone,
            ':address' => ($address !== null && $address !== '') ? $address : null,
            ':gstin' => ($gstin !== null && $gstin !== '') ? $gstin : null,
            ':potential' => $potential !== '' ? $potential : 'High',
            ':climit' => $creditLimit !== null ? number_format($creditLimit, 2, '.', '') : null,
            ':cdays' => $creditDays,
            ':active' => $isActive,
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
            'segment' => account_segment((string)$a['account_type']),
            'zone' => (string)$a['zone'],
            'address' => $a['address'],
            'gstin' => $a['gstin'] !== null ? (string)$a['gstin'] : '',
            'potentialTier' => $a['potential_tier'],
            'creditLimit' => $a['credit_limit'] !== null ? (float)$a['credit_limit'] : null,
            'creditDays' => isset($a['credit_days']) ? (int)$a['credit_days'] : 15,
            'latitude' => $a['latitude'] !== null ? (float)$a['latitude'] : null,
            'longitude' => $a['longitude'] !== null ? (float)$a['longitude'] : null,
            'isRepeatCustomer' => (bool)$a['is_repeat_customer'],
            'isActive' => !isset($a['is_active']) || (bool)(int)$a['is_active'],
            'createdBy' => isset($a['created_by']) && $a['created_by'] !== null ? (string)$a['created_by'] : null,
            'createdAt' => iso_ist((string)$a['created_at']) ?? '',
        ]);
    }

    // DELETE /api/accounts/:id (Super Admin only: permanent delete if 0 orders/invoices; archive/deactivate if history exists)
    if ($method === 'DELETE' && preg_match('#^/accounts/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);

        $accId = $m[1];
        if (!preg_match(UUID_RE, $accId)) {
            json_response(400, ['error' => 'Invalid shop/account ID.']);
        }
        $sel = $pdo->prepare('SELECT id, business_name FROM accounts WHERE id = :id LIMIT 1');
        $sel->execute([':id' => $accId]);
        $existing = $sel->fetch();
        if (!$existing) {
            json_response(404, ['error' => 'Shop account not found.']);
        }

        $ordStmt = $pdo->prepare('SELECT COUNT(*) FROM orders WHERE account_id = :id');
        $ordStmt->execute([':id' => $accId]);
        $invStmt = $pdo->prepare('SELECT COUNT(*) FROM invoices WHERE account_id = :id');
        $invStmt->execute([':id' => $accId]);
        $payStmt = $pdo->prepare('SELECT COUNT(*) FROM party_payments WHERE account_id = :id');
        $payStmt->execute([':id' => $accId]);
        $hasHistory = ((int)$ordStmt->fetchColumn() + (int)$invStmt->fetchColumn() + (int)$payStmt->fetchColumn()) > 0;

        if ($hasHistory) {
            $pdo->prepare('UPDATE accounts SET is_active = 0 WHERE id = :id')->execute([':id' => $accId]);
            json_response(200, [
                'ok' => true,
                'deleted' => false,
                'archived' => true,
                'message' => "{$existing['business_name']} has existing orders/bills, so it was archived instead of deleting history.",
            ]);
        }

        $pdo->prepare('DELETE FROM accounts WHERE id = :id')->execute([':id' => $accId]);
        json_response(200, [
            'ok' => true,
            'deleted' => true,
            'archived' => false,
            'message' => "Deleted {$existing['business_name']} permanently.",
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

    // POST /api/beats/shop-list (Super Admin ONLY — upload individual Excel/CSV target shop list for a Rep)
    if ($method === 'POST' && $route === '/beats/shop-list') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_rep_beat_shops_table($pdo);

        $body = read_json_body();
        $salesRepId = (string)($body['salesRepId'] ?? '');
        $rawDate = $body['beatDate'] ?? null;
        $beatDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $rows = is_array($body['shops'] ?? null) ? $body['shops'] : [];
        $mode = ($body['mode'] ?? 'replace') === 'append' ? 'append' : 'replace';

        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid sales representative is required.']);
        }
        $repStmt = $pdo->prepare('SELECT id, full_name FROM users WHERE id = :id AND is_active = 1 LIMIT 1');
        $repStmt->execute([':id' => $salesRepId]);
        if (!$repStmt->fetch()) {
            json_response(404, ['error' => 'Selected rep was not found or is inactive.']);
        }
        if (count($rows) === 0 || count($rows) > 300) {
            json_response(400, ['error' => 'Upload between 1 and 300 shop rows per sheet.']);
        }

        $allAccs = $pdo->query('SELECT id, business_name, phone FROM accounts WHERE is_active = 1')->fetchAll();
        $accByPhone = [];
        $accByName = [];
        foreach ($allAccs as $a) {
            $np = normalize_indian_phone((string)($a['phone'] ?? ''));
            if (strlen($np) === 10 && $np !== '0000000000') {
                $accByPhone[$np] = (string)$a['id'];
            }
            $nm = strtolower((string)preg_replace('/\s+/', ' ', trim((string)$a['business_name'])));
            if ($nm !== '') {
                $accByName[$nm] = (string)$a['id'];
            }
        }

        $pdo->beginTransaction();
        try {
            $startOrder = 1;
            if ($mode === 'replace') {
                $pdo->prepare('DELETE FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r')
                    ->execute([':d' => $beatDate, ':r' => $salesRepId]);
            } else {
                $maxStmt = $pdo->prepare('SELECT COALESCE(MAX(sort_order), 0) FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r');
                $maxStmt->execute([':d' => $beatDate, ':r' => $salesRepId]);
                $startOrder = ((int)$maxStmt->fetchColumn()) + 1;
            }

            $ins = $pdo->prepare(
                'INSERT INTO rep_beat_shops
                 (beat_date, sales_rep_id, sort_order, shop_name, phone, zone_name, account_tier, notes, matched_account_id, assigned_by)
                 VALUES (:d, :rep, :ord, :name, :phone, :zone, :tier, :notes, :aid, :uid)'
            );
            $inserted = 0;
            foreach ($rows as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $shopName = trim((string)($row['shopName'] ?? ''));
                if ($shopName === '') {
                    continue;
                }
                $rawPhone = trim((string)($row['phone'] ?? ''));
                $normPhone = normalize_indian_phone($rawPhone);
                $zoneName = trim((string)($row['zoneName'] ?? '')) ?: null;
                $tierRaw = strtolower(trim((string)($row['accountTier'] ?? '')));
                $tier = in_array($tierRaw, VALID_TIERS, true) ? $tierRaw : null;
                $notes = trim((string)($row['notes'] ?? '')) ?: null;

                $matchedId = null;
                if (strlen($normPhone) === 10 && isset($accByPhone[$normPhone])) {
                    $matchedId = $accByPhone[$normPhone];
                } else {
                    $nmKey = strtolower((string)preg_replace('/\s+/', ' ', $shopName));
                    if (isset($accByName[$nmKey])) {
                        $matchedId = $accByName[$nmKey];
                    }
                }

                $ins->execute([
                    ':d' => $beatDate,
                    ':rep' => $salesRepId,
                    ':ord' => $startOrder + $inserted,
                    ':name' => substr($shopName, 0, 191),
                    ':phone' => $rawPhone !== '' ? substr($rawPhone, 0, 64) : null,
                    ':zone' => $zoneName !== null ? substr($zoneName, 0, 120) : null,
                    ':tier' => $tier,
                    ':notes' => $notes !== null ? substr($notes, 0, 255) : null,
                    ':aid' => $matchedId,
                    ':uid' => $user['id'],
                ]);
                $inserted++;
            }
            if ($inserted === 0) {
                $pdo->rollBack();
                json_response(400, ['error' => 'No valid shop names found in uploaded Excel sheet.']);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(201, ['ok' => true, 'insertedCount' => $inserted, 'beatDate' => $beatDate, 'salesRepId' => $salesRepId]);
    }

    // DELETE /api/beats/shop-list (Super Admin ONLY — clear assigned Excel shop list for rep & date)
    if ($method === 'DELETE' && $route === '/beats/shop-list') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_rep_beat_shops_table($pdo);

        $salesRepId = (string)($_GET['salesRepId'] ?? '');
        $rawDate = (string)($_GET['beatDate'] ?? '');
        $beatDate = preg_match(DATE_RE, $rawDate) ? $rawDate : today_ist();
        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid salesRepId is required.']);
        }
        $del = $pdo->prepare('DELETE FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r');
        $del->execute([':d' => $beatDate, ':r' => $salesRepId]);
        json_response(200, ['ok' => true, 'deletedCount' => $del->rowCount()]);
    }

    // POST /api/beats/checkin
    if ($method === 'POST' && $route === '/beats/checkin') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep', 'marketing_manager', 'marketing_manager_2']);

        $body = read_json_body();
        $isSelfOnlyCheckin = in_array((string)$user['role'], ['sales_rep', 'marketing_manager', 'marketing_manager_2'], true);
        $salesRepId = $isSelfOnlyCheckin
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

        record_rep_location_pin(
            $pdo,
            $salesRepId,
            $beatDate,
            $lat,
            $lng,
            $checkinType === 'first_outlet' ? 'first_outlet' : 'checkin',
            $checkinType === 'first_outlet'
                ? "9:30 AM First Outlet ({$zoneName})"
                : "Morning Reporting Check-In ({$zoneName})"
        );

        $sel = $pdo->prepare('SELECT * FROM daily_beats WHERE id = :id');
        $sel->execute([':id' => $beatId]);
        json_response(200, $sel->fetch() ?: []);
    }

    // POST /api/beats/shop-list (Super Admin ONLY — upload individual Excel/CSV target shop list for a Rep)
    if ($method === 'POST' && $route === '/beats/shop-list') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_rep_beat_shops_table($pdo);

        $body = read_json_body();
        $salesRepId = (string)($body['salesRepId'] ?? '');
        $rawDate = $body['beatDate'] ?? null;
        $beatDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $rows = is_array($body['shops'] ?? null) ? $body['shops'] : [];
        $mode = ($body['mode'] ?? 'replace') === 'append' ? 'append' : 'replace';

        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid sales representative is required.']);
        }
        $repStmt = $pdo->prepare('SELECT id, full_name FROM users WHERE id = :id AND is_active = 1 LIMIT 1');
        $repStmt->execute([':id' => $salesRepId]);
        if (!$repStmt->fetch()) {
            json_response(404, ['error' => 'Selected rep was not found or is inactive.']);
        }
        if (count($rows) === 0 || count($rows) > 300) {
            json_response(400, ['error' => 'Upload between 1 and 300 shop rows per sheet.']);
        }

        $allAccs = $pdo->query('SELECT id, business_name, phone FROM accounts WHERE is_active = 1')->fetchAll();
        $accByPhone = [];
        $accByName = [];
        foreach ($allAccs as $a) {
            $np = normalize_indian_phone((string)($a['phone'] ?? ''));
            if (strlen($np) === 10 && $np !== '0000000000') {
                $accByPhone[$np] = (string)$a['id'];
            }
            $nm = strtolower((string)preg_replace('/\s+/', ' ', trim((string)$a['business_name'])));
            if ($nm !== '') {
                $accByName[$nm] = (string)$a['id'];
            }
        }

        $pdo->beginTransaction();
        try {
            $startOrder = 1;
            if ($mode === 'replace') {
                $pdo->prepare('DELETE FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r')
                    ->execute([':d' => $beatDate, ':r' => $salesRepId]);
            } else {
                $maxStmt = $pdo->prepare('SELECT COALESCE(MAX(sort_order), 0) FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r');
                $maxStmt->execute([':d' => $beatDate, ':r' => $salesRepId]);
                $startOrder = ((int)$maxStmt->fetchColumn()) + 1;
            }

            $ins = $pdo->prepare(
                'INSERT INTO rep_beat_shops
                 (beat_date, sales_rep_id, sort_order, shop_name, phone, zone_name, account_tier, notes, matched_account_id, assigned_by)
                 VALUES (:d, :rep, :ord, :name, :phone, :zone, :tier, :notes, :aid, :uid)'
            );
            $inserted = 0;
            foreach ($rows as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $shopName = trim((string)($row['shopName'] ?? ''));
                if ($shopName === '') {
                    continue;
                }
                $rawPhone = trim((string)($row['phone'] ?? ''));
                $normPhone = normalize_indian_phone($rawPhone);
                $zoneName = trim((string)($row['zoneName'] ?? '')) ?: null;
                $tierRaw = strtolower(trim((string)($row['accountTier'] ?? '')));
                $tier = in_array($tierRaw, VALID_TIERS, true) ? $tierRaw : null;
                $notes = trim((string)($row['notes'] ?? '')) ?: null;

                $matchedId = null;
                if (strlen($normPhone) === 10 && isset($accByPhone[$normPhone])) {
                    $matchedId = $accByPhone[$normPhone];
                } else {
                    $nmKey = strtolower((string)preg_replace('/\s+/', ' ', $shopName));
                    if (isset($accByName[$nmKey])) {
                        $matchedId = $accByName[$nmKey];
                    }
                }

                $ins->execute([
                    ':d' => $beatDate,
                    ':rep' => $salesRepId,
                    ':ord' => $startOrder + $inserted,
                    ':name' => substr($shopName, 0, 191),
                    ':phone' => $rawPhone !== '' ? substr($rawPhone, 0, 64) : null,
                    ':zone' => $zoneName !== null ? substr($zoneName, 0, 120) : null,
                    ':tier' => $tier,
                    ':notes' => $notes !== null ? substr($notes, 0, 255) : null,
                    ':aid' => $matchedId,
                    ':uid' => $user['id'],
                ]);
                $inserted++;
            }
            if ($inserted === 0) {
                $pdo->rollBack();
                json_response(400, ['error' => 'No valid shop names found in uploaded Excel sheet.']);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(201, ['ok' => true, 'insertedCount' => $inserted, 'beatDate' => $beatDate, 'salesRepId' => $salesRepId]);
    }

    // DELETE /api/beats/shop-list (Super Admin ONLY — clear assigned Excel shop list for rep & date)
    if ($method === 'DELETE' && $route === '/beats/shop-list') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);
        ensure_rep_beat_shops_table($pdo);

        $salesRepId = (string)($_GET['salesRepId'] ?? '');
        $rawDate = (string)($_GET['beatDate'] ?? '');
        $beatDate = preg_match(DATE_RE, $rawDate) ? $rawDate : today_ist();
        if (!preg_match(UUID_RE, $salesRepId)) {
            json_response(400, ['error' => 'Valid salesRepId is required.']);
        }
        $del = $pdo->prepare('DELETE FROM rep_beat_shops WHERE beat_date = :d AND sales_rep_id = :r');
        $del->execute([':d' => $beatDate, ':r' => $salesRepId]);
        json_response(200, ['ok' => true, 'deletedCount' => $del->rowCount()]);
    }

    // POST /api/tracking/ping (Lightweight rep & marketing manager live GPS breadcrumb)
    if ($method === 'POST' && $route === '/tracking/ping') {
        $user = require_auth($pdo);
        require_roles($user, ['sales_rep', 'marketing_manager', 'marketing_manager_2', 'superadmin', 'marketing_coordinator', 'sales_manager']);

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
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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
            'INSERT INTO leads (id, business_name, contact_person, phone, city_zone, lead_type, opt_in_source, source, stage, next_followup_date, competitor_notes, created_by, updated_by, updated_at)
             VALUES (:id, :name, :contact, :phone, :zone, :type, :opt_in, :source, "New Lead", :next_date, :notes, :cby, :uby, NOW())'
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
            ':cby' => $user['id'],
            ':uby' => $user['id'],
        ]);

        $sel = $pdo->prepare('SELECT * FROM leads WHERE id = :id');
        $sel->execute([':id' => $id]);
        json_response(201, $sel->fetch() ?: []);
    }

    // POST /api/leads/bulk (Bulk CSV/Excel Lead Importer)
    if ($method === 'POST' && $route === '/leads/bulk') {
        $user = require_auth($pdo);
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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
                'INSERT INTO leads (id, business_name, contact_person, phone, city_zone, lead_type, opt_in_source, source, stage, next_followup_date, competitor_notes, created_by, updated_by, updated_at)
                 VALUES (:id, :name, :contact, :phone, :zone, :type, :opt_in, :source, "New Lead", :next_date, :notes, :cby, :uby, NOW())'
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
                    ':cby' => $user['id'],
                    ':uby' => $user['id'],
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
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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
        require_roles($user, ['superadmin', 'marketing_coordinator', 'sales_rep', 'marketing_manager', 'marketing_manager_2']);

        $body = read_json_body();
        $accountId = (string)($body['accountId'] ?? '');
        $requestedRepId = (string)($body['salesRepId'] ?? '');
        $salesRepId = ($user['role'] === 'sales_rep' || is_marketing_manager_role((string)$user['role']))
            ? (string)$user['id']
            : ($requestedRepId ?: (string)$user['id']);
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
                'sample',
                'Sample provided: ' . (string)$accRow['business_name'],
                null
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
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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
            $upd = $pdo->prepare('UPDATE leads SET stage = :stage, next_followup_date = :next_date, competitor_notes = :notes, updated_by = :uby, updated_at = NOW() WHERE id = :id');
            $upd->execute([
                ':stage' => $stage,
                ':next_date' => $nextDate,
                ':notes' => $notes,
                ':uby' => $user['id'],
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
        // Covers PATCH /accounts/:id, POST /leads, POST /leads/bulk, POST /leads/:id/sample, PATCH /leads/:id, POST /competitor-surveys
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2']);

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

    // GET /api/reports/range?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD (Vitals range summary, Attendance & Detailed Excel data)
    if ($method === 'GET' && $route === '/reports/range') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin']);

        $today = today_ist();
        $rawFrom = $_GET['dateFrom'] ?? $today;
        $rawTo = $_GET['dateTo'] ?? $today;
        if (
            !is_string($rawFrom) ||
            !is_string($rawTo) ||
            preg_match(DATE_RE, $rawFrom) !== 1 ||
            preg_match(DATE_RE, $rawTo) !== 1 ||
            $rawFrom > $rawTo
        ) {
            json_response(400, ['error' => 'Valid dateFrom and dateTo (YYYY-MM-DD) are required.']);
        }
        $istTz = new DateTimeZone('Asia/Kolkata');
        $fromObj = DateTimeImmutable::createFromFormat('Y-m-d', $rawFrom, $istTz);
        $toObj = DateTimeImmutable::createFromFormat('Y-m-d', $rawTo, $istTz);
        $diffDays = ($fromObj && $toObj) ? (int)$fromObj->diff($toObj)->format('%r%a') : 0;
        if ($diffDays > 93) {
            json_response(400, ['error' => 'Please select a date range up to 93 days (3 months) at once.']);
        }

        ensure_login_logs_table($pdo);

        $allUsersRows = $pdo->query('SELECT id, full_name, role, assigned_zone, is_active FROM users ORDER BY full_name ASC')->fetchAll();
        $reps = [];
        $userMap = [];
        $userById = [];
        $staffUsers = [];
        foreach ($allUsersRows as $u) {
            $uid = (string)$u['id'];
            $userById[$uid] = $u;
            $userMap[$uid] = format_public_actor_name($u);
            if ((string)$u['role'] === 'sales_rep') {
                $reps[] = $u;
            } elseif ((string)$u['role'] !== 'admin' && (string)$u['role'] !== 'owner' && (bool)$u['is_active']) {
                $staffUsers[$uid] = $u;
            }
        }

        $accRows = $pdo->query('SELECT id, business_name, account_type, zone, created_by, created_at FROM accounts')->fetchAll();
        $accMap = [];
        $newAccByRepDate = [];
        foreach ($accRows as $a) {
            $accMap[(string)$a['id']] = $a;
            $cDate = substr((string)$a['created_at'], 0, 10);
            if ($cDate >= $rawFrom && $cDate <= $rawTo && !empty($a['created_by'])) {
                $newAccByRepDate[(string)$a['created_by'] . '|' . $cDate][] = $a;
            }
        }

        $ordStmt = $pdo->prepare(
            'SELECT * FROM orders WHERE order_date BETWEEN :dfrom AND :dto ORDER BY order_date DESC, created_at DESC'
        );
        $ordStmt->execute([':dfrom' => $rawFrom, ':dto' => $rawTo]);
        $orders = $ordStmt->fetchAll();

        $ordIds = array_map(static fn($o) => (string)$o['id'], $orders);
        $itemsByOrder = [];
        if (count($ordIds) > 0) {
            $ph = implode(',', array_fill(0, count($ordIds), '?'));
            $oiStmt = $pdo->prepare(
                "SELECT oi.order_id, oi.qty_outers, oi.fragrance, p.product_name
                 FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
                 WHERE oi.order_id IN ($ph) ORDER BY oi.id ASC"
            );
            $oiStmt->execute($ordIds);
            foreach ($oiStmt->fetchAll() as $oi) {
                $itemsByOrder[(string)$oi['order_id']][] = $oi;
            }
        }

        $beatStmt = $pdo->prepare('SELECT * FROM daily_beats WHERE beat_date BETWEEN :dfrom AND :dto');
        $beatStmt->execute([':dfrom' => $rawFrom, ':dto' => $rawTo]);
        $beatByRepDate = [];
        foreach ($beatStmt->fetchAll() as $b) {
            $beatByRepDate[(string)$b['sales_rep_id'] . '|' . (string)$b['beat_date']] = $b;
        }

        $sampStmt = $pdo->prepare('SELECT * FROM shop_samples WHERE sample_date BETWEEN :dfrom AND :dto');
        $sampStmt->execute([':dfrom' => $rawFrom, ':dto' => $rawTo]);
        $samplesByRepDate = [];
        foreach ($sampStmt->fetchAll() as $s) {
            $samplesByRepDate[(string)$s['sales_rep_id'] . '|' . (string)$s['sample_date']][] = $s;
        }

        $locStmt = $pdo->prepare(
            'SELECT user_id, ping_date, lat, lng, source, created_at FROM rep_location_logs WHERE ping_date BETWEEN :dfrom AND :dto ORDER BY created_at ASC, id ASC'
        );
        $locStmt->execute([':dfrom' => $rawFrom, ':dto' => $rawTo]);
        $locsByRepDate = [];
        foreach ($locStmt->fetchAll() as $loc) {
            $locsByRepDate[(string)$loc['user_id'] . '|' . (string)$loc['ping_date']][] = $loc;
        }

        $loginByRepDate = [];
        $loginStmt = $pdo->prepare('SELECT user_id, login_date, first_login_at, last_login_at FROM auth_login_logs WHERE login_date BETWEEN :dfrom AND :dto');
        $loginStmt->execute([':dfrom' => $rawFrom, ':dto' => $rawTo]);
        foreach ($loginStmt->fetchAll() as $lg) {
            $loginByRepDate[(string)$lg['user_id'] . '|' . (string)$lg['login_date']] = [
                'firstLoginAt' => iso_ist((string)$lg['first_login_at']),
                'lastLoginAt' => iso_ist((string)$lg['last_login_at']),
            ];
        }

        $ordersByRepDate = [];
        $orderRows = [];
        $zoneTotals = [];
        $totalVisits = 0;
        $totalOrders = 0;
        $totalRevenue = 0.0;

        foreach ($orders as $o) {
            $oid = (string)$o['id'];
            $rid = (string)$o['sales_rep_id'];
            $odate = (string)$o['order_date'];
            $ordersByRepDate[$rid . '|' . $odate][] = $o;

            $acc = $accMap[(string)$o['account_id']] ?? null;
            $zone = $acc ? (string)$acc['zone'] : 'Unknown';
            $isBooked = $o['visit_outcome'] === 'Order Booked' && $o['dispatch_status'] !== 'Cancelled';
            $amt = (float)$o['total_amount'];

            $totalVisits++;
            if (!isset($zoneTotals[$zone])) {
                $zoneTotals[$zone] = ['zone' => $zone, 'visits' => 0, 'orders' => 0, 'newShops' => 0, 'revenue' => 0.0];
            }
            $zoneTotals[$zone]['visits']++;
            if ($isBooked) {
                $totalOrders++;
                $totalRevenue += $amt;
                $zoneTotals[$zone]['orders']++;
                $zoneTotals[$zone]['revenue'] += $amt;
            }

            $its = $itemsByOrder[$oid] ?? [];
            $outers = 0;
            $itemParts = [];
            foreach ($its as $it) {
                $outers += (int)$it['qty_outers'];
                $itemParts[] = ($it['product_name'] ?: 'SKU') . " ({$it['fragrance']}) x{$it['qty_outers']}";
            }

            $orderRows[] = [
                'orderId' => $oid,
                'orderDate' => $odate,
                'createdAt' => iso_ist((string)$o['created_at']) ?? '',
                'repId' => $rid,
                'repName' => $userMap[$rid] ?? 'Field Rep',
                'accountName' => $acc ? (string)$acc['business_name'] : 'Outlet',
                'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
                'zone' => $zone,
                'visitOutcome' => (string)$o['visit_outcome'],
                'isRepeatOrder' => (bool)$o['is_repeat_order'],
                'outers' => $outers,
                'itemsSummary' => implode('; ', $itemParts),
                'totalAmount' => round($amt, 2),
                'dispatchStatus' => (string)$o['dispatch_status'],
                'remarks' => $o['remarks'] !== null ? (string)$o['remarks'] : null,
            ];
        }

        foreach ($accRows as $a) {
            $cDate = substr((string)$a['created_at'], 0, 10);
            if ($cDate >= $rawFrom && $cDate <= $rawTo) {
                $z = (string)$a['zone'];
                if (!isset($zoneTotals[$z])) {
                    $zoneTotals[$z] = ['zone' => $z, 'visits' => 0, 'orders' => 0, 'newShops' => 0, 'revenue' => 0.0];
                }
                $zoneTotals[$z]['newShops']++;
            }
        }

        $activeDates = [];
        $allKeys = array_unique(array_merge(
            array_keys($ordersByRepDate),
            array_keys($newAccByRepDate),
            array_keys($beatByRepDate),
            array_keys($samplesByRepDate),
            array_keys($locsByRepDate),
            array_keys($loginByRepDate)
        ));

        $repAgg = [];
        foreach ($reps as $r) {
            $rid = (string)$r['id'];
            if (!(bool)$r['is_active']) {
                continue;
            }
            $repAgg[$rid] = [
                'repId' => $rid,
                'repName' => (string)$r['full_name'],
                'zone' => $r['assigned_zone'] !== null ? (string)$r['assigned_zone'] : '',
                'daysPresent' => 0,
                'visits' => 0,
                'bookedOrders' => 0,
                'newCounterOrders' => 0,
                'oldCounterOrders' => 0,
                'newShopsAdded' => 0,
                'retailersAdded' => 0,
                'wholesalersAdded' => 0,
                'samplesCount' => 0,
                'samplePieces' => 0,
                'clicksAfterFirstPhoto' => 0,
                'totalKm' => 0.0,
                'targetRevenue' => 0.0,
                'achievedRevenue' => 0.0,
            ];
        }

        $dailyRows = [];
        foreach ($allKeys as $key) {
            [$rid, $d] = explode('|', $key, 2);
            if (!isset($repAgg[$rid])) {
                continue;
            }
            $beat = $beatByRepDate[$key] ?? null;
            $rOrders = $ordersByRepDate[$key] ?? [];
            $rShops = $newAccByRepDate[$key] ?? [];
            $rSamples = $samplesByRepDate[$key] ?? [];
            $rLocs = $locsByRepDate[$key] ?? [];
            $rLogin = $loginByRepDate[$key] ?? null;

            $visits = count($rOrders);
            $booked = 0;
            $newC = 0;
            $oldC = 0;
            $rev = 0.0;
            foreach ($rOrders as $o) {
                if ($o['visit_outcome'] === 'Order Booked' && $o['dispatch_status'] !== 'Cancelled') {
                    $booked++;
                    if (!empty($o['is_repeat_order'])) {
                        $oldC++;
                    } else {
                        $newC++;
                    }
                    $rev += (float)$o['total_amount'];
                }
            }
            $newShops = count($rShops);
            $retAdded = 0;
            $whlAdded = 0;
            foreach ($rShops as $sa) {
                if ($sa['account_type'] === 'retailer') {
                    $retAdded++;
                } else {
                    $whlAdded++;
                }
            }
            $sampCount = count($rSamples);
            $sampPcs = 0;
            foreach ($rSamples as $sp) {
                $sampPcs += (int)$sp['qty_pieces'];
            }

            $repCheckinAt = ($beat && !empty($beat['reporting_checkin_at'])) ? iso_ist((string)$beat['reporting_checkin_at']) : null;
            $firstPhotoAt = ($beat && !empty($beat['first_outlet_checkin_at'])) ? iso_ist((string)$beat['first_outlet_checkin_at']) : null;
            $firstLoginAt = $rLogin ? $rLogin['firstLoginAt'] : null;
            $lastActiveAt = $rLogin ? $rLogin['lastLoginAt'] : null;

            // Count all outlet visits/orders, new shops, and samples done AFTER the first storefront photo click
            $clicksAfterFirst = 0;
            if ($firstPhotoAt !== null) {
                $firstMs = strtotime($firstPhotoAt);
                foreach ($rOrders as $o) {
                    if (strtotime((string)$o['created_at']) >= $firstMs) {
                        $clicksAfterFirst++;
                    }
                }
                foreach ($rShops as $sa) {
                    if (strtotime((string)$sa['created_at']) >= $firstMs) {
                        $clicksAfterFirst++;
                    }
                }
                foreach ($rSamples as $sp) {
                    if (strtotime((string)$sp['created_at']) >= $firstMs) {
                        $clicksAfterFirst++;
                    }
                }
            }

            // Compute route KM & Working Duration (from 1st storefront photo to last ping/order)
            $routePts = [];
            if ($beat && is_valid_gps_pair($beat['reporting_lat'], $beat['reporting_lng'])) {
                $routePts[] = ['lat' => (float)$beat['reporting_lat'], 'lng' => (float)$beat['reporting_lng'], 'source' => 'checkin', 'ts' => strtotime((string)($beat['reporting_checkin_at'] ?? "$d 07:45:00"))];
            }
            foreach ($rLocs as $lp) {
                $routePts[] = ['lat' => (float)$lp['lat'], 'lng' => (float)$lp['lng'], 'source' => (string)$lp['source'], 'ts' => strtotime((string)$lp['created_at'])];
            }
            foreach ($rOrders as $o) {
                if (is_valid_gps_pair($o['checkin_lat'], $o['checkin_lng'])) {
                    $routePts[] = ['lat' => (float)$o['checkin_lat'], 'lng' => (float)$o['checkin_lng'], 'source' => 'order', 'ts' => strtotime((string)$o['created_at'])];
                }
            }
            usort($routePts, static fn($a, $b) => $a['ts'] <=> $b['ts']);
            $dayKm = compute_route_km($routePts);

            $latestActionTs = $lastActiveAt ? strtotime($lastActiveAt) : 0;
            foreach ($routePts as $rp) {
                if ($rp['ts'] > $latestActionTs) {
                    $latestActionTs = $rp['ts'];
                }
            }
            foreach ($rOrders as $o) {
                $ots = strtotime((string)$o['created_at']);
                if ($ots > $latestActionTs) {
                    $latestActionTs = $ots;
                }
            }
            if ($latestActionTs > 0) {
                $lastActiveAt = (new DateTimeImmutable('@' . $latestActionTs))->setTimezone($istTz)->format('c');
            }

            $closeIso = null;
            $workMins = 0;
            if ($firstPhotoAt !== null) {
                $startTs = strtotime($firstPhotoAt);
                $endTs = $startTs;
                foreach ($routePts as $rp) {
                    if ($rp['ts'] > $endTs) {
                        $endTs = $rp['ts'];
                    }
                }
                foreach ($rOrders as $o) {
                    $ots = strtotime((string)$o['created_at']);
                    if ($ots > $endTs) {
                        $endTs = $ots;
                    }
                }
                $closeIso = (new DateTimeImmutable('@' . $endTs))->setTimezone($istTz)->format('c');
                $workMins = max(0, (int)round(($endTs - $startTs) / 60));
            }
            $activeMins = ($firstLoginAt !== null && $lastActiveAt !== null)
                ? max(0, (int)round((strtotime($lastActiveAt) - strtotime($firstLoginAt)) / 60))
                : 0;

            // Strict Sales Rep Attendance: Must upload 1st Storefront Photo to be Present.
            // Phone-only orders / logins without a 1st photo are marked Absent.
            $isPresent = $firstPhotoAt !== null;
            $attendanceNote = $isPresent
                ? 'Present'
                : ($visits > 0
                    ? 'Absent (Phone/No 1st Photo)'
                    : ($repCheckinAt !== null
                        ? 'Absent (Check-in Only)'
                        : ($firstLoginAt !== null ? 'Absent (Login Only)' : 'Absent')));

            // Count Daily Target ONLY on days the rep actually worked (Present) or had an assigned Beat.
            $countsForTarget = $isPresent || $beat !== null;
            $targetRev = $countsForTarget ? ($beat ? (float)$beat['target_revenue'] : 18450.0) : 0.0;

            if ($isPresent) {
                $repAgg[$rid]['daysPresent']++;
            }
            $repAgg[$rid]['visits'] += $visits;
            $repAgg[$rid]['bookedOrders'] += $booked;
            $repAgg[$rid]['newCounterOrders'] += $newC;
            $repAgg[$rid]['oldCounterOrders'] += $oldC;
            $repAgg[$rid]['newShopsAdded'] += $newShops;
            $repAgg[$rid]['retailersAdded'] += $retAdded;
            $repAgg[$rid]['wholesalersAdded'] += $whlAdded;
            $repAgg[$rid]['samplesCount'] += $sampCount;
            $repAgg[$rid]['samplePieces'] += $sampPcs;
            $repAgg[$rid]['clicksAfterFirstPhoto'] += $clicksAfterFirst;
            $repAgg[$rid]['totalKm'] = round($repAgg[$rid]['totalKm'] + $dayKm, 1);
            $repAgg[$rid]['targetRevenue'] += $targetRev;
            $repAgg[$rid]['achievedRevenue'] = round($repAgg[$rid]['achievedRevenue'] + $rev, 2);

            $dailyRows[] = [
                'date' => $d,
                'repId' => $rid,
                'repName' => $repAgg[$rid]['repName'],
                'zoneName' => $beat ? (string)$beat['zone_name'] : $repAgg[$rid]['zone'],
                'isPresent' => $isPresent,
                'attendanceNote' => $attendanceNote,
                'firstLoginAt' => $firstLoginAt,
                'lastActiveAt' => $lastActiveAt,
                'activeMinutes' => $activeMins,
                'reportingCheckinAt' => $repCheckinAt,
                'firstOutletCheckinAt' => $firstPhotoAt,
                'firstOutletPhotoUrl' => ($beat && !empty($beat['first_outlet_photo_url'])) ? (string)$beat['first_outlet_photo_url'] : null,
                'closingAt' => $closeIso,
                'workingMinutes' => $workMins,
                'clicksAfterFirstPhoto' => $clicksAfterFirst,
                'visits' => $visits,
                'bookedOrders' => $booked,
                'newCounterOrders' => $newC,
                'oldCounterOrders' => $oldC,
                'newShopsAdded' => $newShops,
                'retailersAdded' => $retAdded,
                'wholesalersAdded' => $whlAdded,
                'samplesCount' => $sampCount,
                'samplePieces' => $sampPcs,
                'distanceKm' => $dayKm,
                'targetRevenue' => round($targetRev, 2),
                'achievedRevenue' => round($rev, 2),
            ];
        }

        usort($dailyRows, static fn($a, $b) => strcmp($b['date'], $a['date']) ?: strcmp($a['repName'], $b['repName']));
        $repSummary = array_values($repAgg);
        usort($repSummary, static fn($a, $b) => $b['achievedRevenue'] <=> $a['achievedRevenue'] ?: $b['visits'] <=> $a['visits']);
        $zoneSummary = array_values($zoneTotals);
        usort($zoneSummary, static fn($a, $b) => $b['revenue'] <=> $a['revenue'] ?: $b['visits'] <=> $a['visits']);

        // Separate Office / Digital Desk orders summary (booked under non-sales_rep users, e.g. Marketing Coordinator / Marketing Manager)
        $officeDeskMap = [];
        foreach ($orders as $o) {
            $rid = (string)$o['sales_rep_id'];
            $uRow = $userById[$rid] ?? null;
            if ($uRow && (string)$uRow['role'] === 'sales_rep') {
                continue;
            }
            if (!isset($officeDeskMap[$rid])) {
                $officeDeskMap[$rid] = [
                    'userId' => $rid,
                    'staffName' => $userMap[$rid] ?? 'Office Desk',
                    'roleLabel' => ($uRow && $uRow['role'] === 'superadmin') ? 'Marketing Coordinator' : ($uRow ? ucwords(str_replace('_', ' ', (string)$uRow['role'])) : 'Office'),
                    'visits' => 0,
                    'bookedOrders' => 0,
                    'achievedRevenue' => 0.0,
                ];
            }
            $officeDeskMap[$rid]['visits']++;
            if ($o['visit_outcome'] === 'Order Booked' && $o['dispatch_status'] !== 'Cancelled') {
                $officeDeskMap[$rid]['bookedOrders']++;
                $officeDeskMap[$rid]['achievedRevenue'] = round($officeDeskMap[$rid]['achievedRevenue'] + (float)$o['total_amount'], 2);
            }
        }
        $officeDeskSummary = array_values($officeDeskMap);

        // Management & Operations Staff Attendance + Login/Active Duration + Action Counts
        // Roles: sales_manager, marketing_manager, marketing_coordinator/superadmin, dispatch, delivery, production, accountant
        $staffActions = [];
        $crmOperationalDates = [];
        $addStaffAction = static function (string $uid, ?string $tsRaw, string $category) use (&$staffActions, &$crmOperationalDates, $staffUsers): void {
            if (!$tsRaw) {
                return;
            }
            $d = substr($tsRaw, 0, 10);
            if (preg_match(DATE_RE, $d)) {
                $crmOperationalDates[$d] = true;
            }
            if (!isset($staffUsers[$uid]) || !preg_match(DATE_RE, $d)) {
                return;
            }
            $k = $uid . '|' . $d;
            if (!isset($staffActions[$k])) {
                $staffActions[$k] = ['cats' => [], 'count' => 0, 'minTs' => null, 'maxTs' => null];
            }
            $staffActions[$k]['count']++;
            $staffActions[$k]['cats'][$category] = ($staffActions[$k]['cats'][$category] ?? 0) + 1;
            $ts = strtotime($tsRaw);
            if ($ts !== false && $ts > 0) {
                if ($staffActions[$k]['minTs'] === null || $ts < $staffActions[$k]['minTs']) {
                    $staffActions[$k]['minTs'] = $ts;
                }
                if ($staffActions[$k]['maxTs'] === null || $ts > $staffActions[$k]['maxTs']) {
                    $staffActions[$k]['maxTs'] = $ts;
                }
            }
        };

        foreach ($orders as $o) {
            $crmOperationalDates[(string)$o['order_date']] = true;
            $addStaffAction((string)$o['sales_rep_id'], (string)$o['created_at'], 'Desk Orders');
            if (!empty($o['approved_by']) && !empty($o['approved_at'])) {
                $addStaffAction((string)$o['approved_by'], (string)$o['approved_at'], 'Order Approvals');
            }
        }
        $beatActStmt = $pdo->prepare('SELECT assigned_by, assigned_at, beat_date FROM daily_beats WHERE beat_date BETWEEN :df AND :dt AND assigned_by IS NOT NULL');
        $beatActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($beatActStmt->fetchAll() as $ba) {
            $addStaffAction((string)$ba['assigned_by'], (string)($ba['assigned_at'] ?: ($ba['beat_date'] . ' 09:00:00')), 'Beats Assigned');
        }
        $audStmt = $pdo->prepare('SELECT acted_by, action_type, created_at FROM order_audit_logs WHERE DATE(created_at) BETWEEN :df AND :dt');
        $audStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($audStmt->fetchAll() as $au) {
            $act = (string)$au['action_type'];
            $cat = match (true) {
                $act === 'DISPATCHED' => 'Dispatched',
                $act === 'DELIVERED' => 'Delivered',
                $act === 'RESCHEDULED' || $act === 'CANCELLED' => 'Resched/Cancel',
                str_contains($act, 'RATE') || $act === 'APPROVED' => 'Rate Approvals',
                default => 'Order Updates',
            };
            $addStaffAction((string)$au['acted_by'], (string)$au['created_at'], $cat);
        }
        $appActStmt = $pdo->prepare('SELECT reviewed_by, reviewed_at FROM account_applications WHERE reviewed_by IS NOT NULL AND DATE(reviewed_at) BETWEEN :df AND :dt');
        $appActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($appActStmt->fetchAll() as $aa) {
            $addStaffAction((string)$aa['reviewed_by'], (string)$aa['reviewed_at'], 'B2B Reviews');
        }
        $accActStmt = $pdo->prepare('SELECT created_by, created_at FROM accounts WHERE created_by IS NOT NULL AND DATE(created_at) BETWEEN :df AND :dt');
        $accActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($accActStmt->fetchAll() as $ac) {
            $addStaffAction((string)$ac['created_by'], (string)$ac['created_at'], 'Parties Added');
        }
        $leadActStmt = $pdo->prepare('SELECT created_by, updated_by, created_at, updated_at FROM leads WHERE DATE(created_at) BETWEEN :df1 AND :dt1 OR DATE(updated_at) BETWEEN :df2 AND :dt2');
        $leadActStmt->execute([':df1' => $rawFrom, ':dt1' => $rawTo, ':df2' => $rawFrom, ':dt2' => $rawTo]);
        foreach ($leadActStmt->fetchAll() as $la) {
            if (!empty($la['created_by'])) {
                $addStaffAction((string)$la['created_by'], (string)$la['created_at'], 'Leads Added');
            }
            if (!empty($la['updated_by']) && !empty($la['updated_at'])) {
                $addStaffAction((string)$la['updated_by'], (string)$la['updated_at'], 'Lead Follow-ups');
            }
        }
        $payActStmt = $pdo->prepare('SELECT collected_by, verified_by, created_at FROM party_payments WHERE payment_date BETWEEN :df AND :dt');
        $payActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($payActStmt->fetchAll() as $pa) {
            if (!empty($pa['collected_by'])) {
                $addStaffAction((string)$pa['collected_by'], (string)$pa['created_at'], 'Collections');
            }
            if (!empty($pa['verified_by'])) {
                $addStaffAction((string)$pa['verified_by'], (string)$pa['created_at'], 'Payments Verified');
            }
        }
        $invActStmt = $pdo->prepare('SELECT created_by, created_at FROM invoices WHERE doc_date BETWEEN :df AND :dt AND created_by IS NOT NULL');
        $invActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
        foreach ($invActStmt->fetchAll() as $ia) {
            $addStaffAction((string)$ia['created_by'], (string)$ia['created_at'], 'Bills Issued');
        }
        try {
            $tripActStmt = $pdo->prepare('SELECT dispatched_by, verified_by, created_at, verified_at FROM delivery_trips WHERE trip_date BETWEEN :df AND :dt');
            $tripActStmt->execute([':df' => $rawFrom, ':dt' => $rawTo]);
            foreach ($tripActStmt->fetchAll() as $ta) {
                if (!empty($ta['dispatched_by'])) {
                    $addStaffAction((string)$ta['dispatched_by'], (string)$ta['created_at'], 'Trips Batched');
                }
                if (!empty($ta['verified_by']) && !empty($ta['verified_at'])) {
                    $addStaffAction((string)$ta['verified_by'], (string)$ta['verified_at'], 'Trip Handovers');
                }
            }
        } catch (Throwable $e) {
            // ignore if table empty
        }
        foreach ($loginByRepDate as $lk => $unused) {
            [, $ld] = explode('|', $lk, 2);
            $crmOperationalDates[$ld] = true;
        }
        $crmOperationalDates[today_ist()] = true;

        $staffSummaryMap = [];
        foreach ($staffUsers as $uid => $su) {
            $rCode = (string)$su['role'];
            $roleTitle = ($rCode === 'superadmin' || $rCode === 'marketing_coordinator')
                ? 'Marketing Coordinator'
                : ($rCode === 'marketing_manager_2'
                    ? 'Area / Field Marketing Manager'
                    : ucwords(str_replace('_', ' ', $rCode)));
            $staffSummaryMap[$uid] = [
                'userId' => $uid,
                'staffName' => format_public_actor_name($su),
                'role' => $rCode === 'superadmin' ? 'marketing_coordinator' : $rCode,
                'roleLabel' => $roleTitle,
                'daysPresent' => 0,
                'daysLoggedInOnly' => 0,
                'totalActiveMinutes' => 0,
                'totalActions' => 0,
            ];
        }

        $staffAttendance = [];
        foreach ($staffUsers as $uid => $su) {
            $rCode = (string)$su['role'];
            $isCoord = ($rCode === 'superadmin' || $rCode === 'marketing_coordinator');
            $userDates = [];
            if ($isCoord) {
                foreach ($crmOperationalDates as $od => $_) {
                    if ($od >= $rawFrom && $od <= $rawTo) {
                        $userDates[$od] = true;
                    }
                }
            }
            foreach ($loginByRepDate as $lk => $_) {
                [$lu, $ld] = explode('|', $lk, 2);
                if ($lu === $uid) {
                    $userDates[$ld] = true;
                }
            }
            foreach ($staffActions as $ak => $_) {
                [$au, $ad] = explode('|', $ak, 2);
                if ($au === $uid) {
                    $userDates[$ad] = true;
                }
            }

            foreach (array_keys($userDates) as $d) {
                $lk = $uid . '|' . $d;
                $loginInfo = $loginByRepDate[$lk] ?? null;
                $actInfo = $staffActions[$lk] ?? ['cats' => [], 'count' => 0, 'minTs' => null, 'maxTs' => null];
                $mBeat = is_marketing_manager_role($rCode) ? ($beatByRepDate[$lk] ?? null) : null;
                $mRepChk = ($mBeat && !empty($mBeat['reporting_checkin_at'])) ? iso_ist((string)$mBeat['reporting_checkin_at']) : null;
                $mFirstPh = ($mBeat && !empty($mBeat['first_outlet_checkin_at']) && !empty($mBeat['first_outlet_photo_url']))
                    ? iso_ist((string)$mBeat['first_outlet_checkin_at'])
                    : null;

                $firstLoginIso = $loginInfo ? $loginInfo['firstLoginAt'] : ($actInfo['minTs'] ? (new DateTimeImmutable('@' . $actInfo['minTs']))->setTimezone($istTz)->format('c') : null);
                $lastActiveTs = $loginInfo && $loginInfo['lastLoginAt'] ? strtotime($loginInfo['lastLoginAt']) : 0;
                if ($actInfo['maxTs'] !== null && $actInfo['maxTs'] > $lastActiveTs) {
                    $lastActiveTs = $actInfo['maxTs'];
                }
                if ($mRepChk !== null && strtotime($mRepChk) > $lastActiveTs) {
                    $lastActiveTs = strtotime($mRepChk);
                }
                if ($mFirstPh !== null && strtotime($mFirstPh) > $lastActiveTs) {
                    $lastActiveTs = strtotime($mFirstPh);
                }
                $lastActiveIso = $lastActiveTs > 0 ? (new DateTimeImmutable('@' . $lastActiveTs))->setTimezone($istTz)->format('c') : null;
                $actMins = ($firstLoginIso !== null && $lastActiveIso !== null)
                    ? max(0, (int)round((strtotime($lastActiveIso) - strtotime($firstLoginIso)) / 60))
                    : 0;

                if ($isCoord) {
                    $stLabel = 'Present (Office / CRM Active)';
                    $presentFlag = true;
                } elseif (is_marketing_manager_role($rCode)) {
                    $presentFlag = ($mRepChk !== null && $mFirstPh !== null);
                    $stLabel = $presentFlag
                        ? 'Present (Check-In + 1st Photo)'
                        : ($mRepChk !== null ? 'Absent (Missing 1st Photo)' : 'Absent (No Check-In / 1st Photo)');
                } elseif ($actInfo['count'] > 0) {
                    $stLabel = 'Present';
                    $presentFlag = true;
                } else {
                    $stLabel = 'Logged In Only';
                    $presentFlag = false;
                }

                if ($presentFlag) {
                    $staffSummaryMap[$uid]['daysPresent']++;
                } elseif ($loginInfo !== null || $mRepChk !== null || $actInfo['count'] > 0) {
                    $staffSummaryMap[$uid]['daysLoggedInOnly']++;
                }
                $staffSummaryMap[$uid]['totalActiveMinutes'] += $actMins;
                $staffSummaryMap[$uid]['totalActions'] += $actInfo['count'];

                $summaryParts = [];
                if (is_marketing_manager_role($rCode)) {
                    if ($mRepChk !== null) {
                        $summaryParts[] = 'Check-In: ' . date('H:i', strtotime($mRepChk));
                    }
                    if ($mFirstPh !== null) {
                        $summaryParts[] = '1st Photo: ' . date('H:i', strtotime($mFirstPh));
                    }
                }
                foreach ($actInfo['cats'] as $cName => $cVal) {
                    $summaryParts[] = "{$cName}: {$cVal}";
                }
                if ($isCoord && count($summaryParts) === 0) {
                    $summaryParts[] = 'CRM Desk & System Operations';
                }

                $staffAttendance[] = [
                    'date' => $d,
                    'userId' => $uid,
                    'staffName' => $staffSummaryMap[$uid]['staffName'],
                    'roleLabel' => $staffSummaryMap[$uid]['roleLabel'],
                    'isPresent' => $presentFlag,
                    'statusLabel' => $stLabel,
                    'firstLoginAt' => $firstLoginIso,
                    'lastActiveAt' => $lastActiveIso,
                    'activeMinutes' => $actMins,
                    'actionsCount' => $actInfo['count'],
                    'actionSummary' => count($summaryParts) > 0 ? implode(' · ', $summaryParts) : 'No CRM actions logged',
                ];
            }
        }
        usort($staffAttendance, static fn($a, $b) => strcmp($b['date'], $a['date']) ?: strcmp($a['staffName'], $b['staffName']));
        $staffSummary = array_values($staffSummaryMap);
        usort($staffSummary, static fn($a, $b) => $b['daysPresent'] <=> $a['daysPresent'] ?: $b['totalActions'] <=> $a['totalActions']);

        $newShopsTotal = 0;
        foreach ($newAccByRepDate as $list) {
            $newShopsTotal += count($list);
        }

        json_response(200, [
            'dateFrom' => $rawFrom,
            'dateTo' => $rawTo,
            'totals' => [
                'visits' => $totalVisits,
                'bookedOrders' => $totalOrders,
                'newShopsAdded' => $newShopsTotal,
                'revenue' => round($totalRevenue, 2),
                'samplesCount' => array_sum(array_column($repSummary, 'samplesCount')),
                'samplePieces' => array_sum(array_column($repSummary, 'samplePieces')),
                'totalKm' => round(array_sum(array_column($repSummary, 'totalKm')), 1),
            ],
            'repSummary' => $repSummary,
            'officeDeskSummary' => $officeDeskSummary,
            'dailyRows' => $dailyRows,
            'staffSummary' => $staffSummary,
            'staffAttendance' => $staffAttendance,
            'zoneSummary' => $zoneSummary,
            'orderRows' => $orderRows,
        ]);
    }

    // POST /api/field-feedbacks (Sales Rep, Marketing Mgr 1 & 2 submit private daily market feedback to Chairman & Super Admin)
    if ($method === 'POST' && $route === '/field-feedbacks') {
        $user = require_auth($pdo);
        require_roles($user, ['sales_rep', 'marketing_manager', 'marketing_manager_2', 'superadmin', 'marketing_coordinator']);
        ensure_field_feedbacks_table($pdo);

        $body = read_json_body();
        $allowedCategories = [
            'Packing Related',
            'Product Related',
            'Competitor Related',
            'Dispatch Related',
            'Delivery Related',
            'Scheme Related',
            'Pricing / Margin / Counter Rate',
            'Payment / Credit / Udhar',
            'Stock Shortage / Fast-Moving SKU',
            'Fragrance / Quality Complaint',
            'Other',
        ];
        $category = trim((string)($body['category'] ?? ''));
        if (!in_array($category, $allowedCategories, true)) {
            json_response(400, ['error' => 'Please select a valid feedback category.']);
        }
        $otherSpecify = trim((string)($body['otherSpecify'] ?? ''));
        if ($category === 'Other' && strlen($otherSpecify) < 3) {
            json_response(400, ['error' => 'Please specify the "Other" topic in remarks/details.']);
        }
        $reviewText = trim((string)($body['reviewText'] ?? ''));
        if (strlen($reviewText) < 5) {
            json_response(400, ['error' => 'Please write a brief feedback review (at least 5 characters).']);
        }

        $rawDate = $body['feedbackDate'] ?? null;
        $feedbackDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $accountId = isset($body['accountId']) && is_string($body['accountId']) && preg_match(UUID_RE, $body['accountId'])
            ? $body['accountId']
            : null;
        $zoneName = isset($body['zoneName']) && is_string($body['zoneName']) ? trim($body['zoneName']) : null;

        $rawPhotos = is_array($body['photos'] ?? null) ? $body['photos'] : [];
        if (count($rawPhotos) > 5) {
            json_response(400, ['error' => 'Maximum 5 photos can be attached per market feedback.']);
        }
        $savedPhotos = [];
        foreach ($rawPhotos as $pData) {
            if (!is_string($pData) || trim($pData) === '') {
                continue;
            }
            $saved = validate_photo_url($pData, 'feedback');
            if ($saved !== null) {
                $savedPhotos[] = $saved;
            }
        }

        $fid = uuidv4();
        $ins = $pdo->prepare(
            'INSERT INTO field_feedbacks
             (id, feedback_date, submitted_by, account_id, zone_name, category, other_specify, review_text, photo_urls)
             VALUES (:id, :fdate, :uid, :aid, :zone, :cat, :other, :rev, :photos)'
        );
        $ins->execute([
            ':id' => $fid,
            ':fdate' => $feedbackDate,
            ':uid' => $user['id'],
            ':aid' => $accountId,
            ':zone' => ($zoneName !== null && $zoneName !== '') ? substr($zoneName, 0, 120) : null,
            ':cat' => $category,
            ':other' => ($category === 'Other' && $otherSpecify !== '') ? substr($otherSpecify, 0, 191) : null,
            ':rev' => substr($reviewText, 0, 2000),
            ':photos' => count($savedPhotos) > 0 ? json_encode($savedPhotos, JSON_UNESCAPED_SLASHES) : null,
        ]);

        json_response(201, [
            'ok' => true,
            'id' => $fid,
            'feedbackDate' => $feedbackDate,
            'category' => $category,
            'photoCount' => count($savedPhotos),
        ]);
    }

    // GET /api/field-feedbacks (Strictly Super Admin & Owner/Chairman ONLY — hidden from Sales Manager)
    if ($method === 'GET' && $route === '/field-feedbacks') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner']);
        ensure_field_feedbacks_table($pdo);

        $rows = $pdo->query(
            'SELECT ff.*, u.full_name AS author_name, u.role AS author_role, u.avatar_url AS author_avatar, a.business_name AS account_name
             FROM field_feedbacks ff
             INNER JOIN users u ON u.id = ff.submitted_by
             LEFT JOIN accounts a ON a.id = ff.account_id
             ORDER BY ff.created_at DESC
             LIMIT 200'
        )->fetchAll();

        $formatted = array_map(static function (array $r): array {
            $photos = json_decode((string)($r['photo_urls'] ?? '[]'), true);
            return [
                'id' => (string)$r['id'],
                'feedbackDate' => (string)$r['feedback_date'],
                'submittedBy' => (string)$r['submitted_by'],
                'submittedByName' => (string)$r['author_name'],
                'submittedByRole' => (string)$r['author_role'],
                'submittedByAvatarUrl' => !empty($r['author_avatar']) ? (string)$r['author_avatar'] : null,
                'accountId' => !empty($r['account_id']) ? (string)$r['account_id'] : null,
                'accountName' => !empty($r['account_name']) ? (string)$r['account_name'] : null,
                'zoneName' => !empty($r['zone_name']) ? (string)$r['zone_name'] : null,
                'category' => (string)$r['category'],
                'otherSpecify' => !empty($r['other_specify']) ? (string)$r['other_specify'] : null,
                'reviewText' => (string)$r['review_text'],
                'photoUrls' => is_array($photos) ? array_values($photos) : [],
                'createdAt' => iso_ist((string)$r['created_at']) ?? '',
            ];
        }, $rows);

        json_response(200, ['fieldFeedbacks' => $formatted]);
    }

    return false;
}
