<?php
/**
 * Bliss CRM - Order Booking, Rate Override, Approval & Dispatch Routes
 */
declare(strict_types=1);

function handle_order_routes(PDO $pdo, string $method, string $route): bool
{
    // POST /api/orders
    if ($method === 'POST' && $route === '/orders') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_rep']);

        $body = read_json_body();
        $idempotencyKey = isset($body['idempotencyKey']) && is_string($body['idempotencyKey'])
            ? substr(trim($body['idempotencyKey']), 0, 100)
            : null;
        if ($idempotencyKey === '') {
            $idempotencyKey = null;
        }
        $isMmActor = is_marketing_manager_role((string)$user['role']);
        $salesRepId = in_array($user['role'], ['sales_rep', 'marketing_manager', 'marketing_manager_2'], true)
            ? (trim((string)($body['salesRepId'] ?? '')) !== '' && $isMmActor
                ? (string)$body['salesRepId']
                : (string)$user['id'])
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
        if ($isMmActor && !in_array($tier, ['wholesaler', 'distributor'], true)) {
            json_response(403, ['error' => 'Marketing Manager can only create orders for Wholesaler and Distributor accounts.']);
        }
        if ($isMmActor && $orderDate === today_ist()) {
            $mmBeatStmt = $pdo->prepare(
                'SELECT reporting_checkin_at, first_outlet_checkin_at, first_outlet_photo_url
                 FROM daily_beats WHERE beat_date = :d AND sales_rep_id = :uid LIMIT 1'
            );
            $mmBeatStmt->execute([':d' => $orderDate, ':uid' => (string)$user['id']]);
            $mmBeatRow = $mmBeatStmt->fetch();
            if (
                !$mmBeatRow ||
                empty($mmBeatRow['reporting_checkin_at']) ||
                empty($mmBeatRow['first_outlet_checkin_at']) ||
                empty($mmBeatRow['first_outlet_photo_url'])
            ) {
                json_response(400, [
                    'error' => 'Morning Check-In and 1st Outlet Storefront Photo are mandatory for Marketing Manager attendance before logging shop visits or orders.',
                ]);
            }
        }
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
                        ? "Wholesaler MOQ: Below â‚¹{$moqReqFmt} Trial Min â€” Retailer Rate Applied"
                        : "Wholesaler MOQ: Below â‚¹{$moqReqFmt} Regular Min â€” Retailer Rate Applied";
                } elseif ($moqStatus['isTrialOrder']) {
                    $moqTag = 'Wholesaler MOQ: 1-Time Trial Qualified (â‚¹5,000+)';
                }
            }
            [$validatedItems, $computedTotal] = compute_validated_order_items($pdo, $items, $effectiveTier);
            $sankrantiGlobalEnabled = is_sankranti_offer_enabled_globally($pdo);
            $requestedOffer = array_key_exists('applySankrantiOffer', $body) ? $body['applySankrantiOffer'] : null;
            $orderOfferOverride = ($user['role'] === 'superadmin' && is_bool($requestedOffer))
                ? ($requestedOffer ? 1 : 0)
                : null;
            $sankrantiEnabled = resolve_order_sankranti_enabled($orderOfferOverride, $sankrantiGlobalEnabled);
            $sankranti = calculate_sankranti_same_day_offer($pdo, $accountId, $tier, $orderDate, $validatedItems, $sankrantiEnabled);
            if ($sankranti['totalFreeLatkanPcs'] > 0) {
                $sankrantiTag = $sankranti['summaryLabel'];
            } elseif (!empty($sankranti['splitCapApplied'])) {
                $sankrantiTag = 'Sankranti Offer: Same-day shop slab cap reached (0 extra Free Pcs)';
            }
        } else {
            $orderOfferOverride = null;
        }

        $orderId = uuidv4();
        $isRepeat = !empty($body['isRepeatOrder']) ? 1 : 0;
        $paymentMode = is_string($body['paymentMode'] ?? null) ? substr($body['paymentMode'], 0, 40) : 'Cash';
        $dispatchStatus = $visitOutcome === 'Order Booked' ? 'Pending' : 'Cancelled';
        $approvalStatus = $visitOutcome === 'Order Booked' ? 'Pending Approval' : 'Approved';
        $canRemoteAnyLocation = in_array((string)$user['role'], ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2'], true);
        $orderChannel = isset($body['orderChannel']) && is_string($body['orderChannel'])
            ? trim($body['orderChannel'])
            : ($isMmActor ? 'Digital / Office' : 'Field Visit');
        $isDigitalOrPhoneRemote = $isMmActor
            || ($canRemoteAnyLocation && in_array($orderChannel, ['Phone Call', 'Digital / Office'], true));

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

        ensure_orders_offer_column($pdo);
        $pdo->beginTransaction();
        try {
            $insOrder = $pdo->prepare(
                'INSERT INTO orders (id, idempotency_key, order_date, sales_rep_id, account_id, visit_outcome, is_repeat_order, total_amount, original_total_amount, payment_mode, dispatch_status, approval_status, checkin_lat, checkin_lng, photo_url, remarks, apply_sankranti_offer)
                 VALUES (:id, :idem, :odate, :rep, :acc, :outcome, :repeat_ord, :total, :orig_total, :pay, :disp, :appr, :lat, :lng, :photo, :remarks, :offer_ovr)'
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
                ':offer_ovr' => $orderOfferOverride,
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
            if ($isMmActor && $checkinLat !== null && $checkinLng !== null) {
                record_rep_location_pin(
                    $pdo,
                    (string)$user['id'],
                    $orderDate,
                    $checkinLat,
                    $checkinLng,
                    'order',
                    "{$visitOutcome}: {$account['business_name']}",
                    $gpsAccuracy !== null ? (int)round($gpsAccuracy) : null
                );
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

    // PATCH /api/orders/:id (Order rate/item edit & optional approval for Super Admin / Coordinator / Sales Manager / Marketing Manager / Accountant / Chairman)
    if ($method === 'PATCH' && preg_match('#^/orders/([^/]+)$#', $route, $m)) {
        // Safe multi-match replacement covers both PATCH /orders/:id and PATCH /orders/:id/approve
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'accountant', 'owner']);

        $orderId = $m[1];
        $body = read_json_body();
        $items = is_array($body['items'] ?? null) ? $body['items'] : [];
        if (!preg_match(UUID_RE, $orderId) || count($items) === 0) {
            json_response(400, ['error' => 'Valid order ID and at least one line item are required.']);
        }
        $markApproved = !empty($body['approve']) || (($body['approvalStatus'] ?? '') === 'Approved');

        ensure_orders_offer_column($pdo);
        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1 FOR UPDATE');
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
            if (is_marketing_manager_role((string)$user['role']) && !in_array($tier, ['wholesaler', 'distributor'], true)) {
                $pdo->rollBack();
                json_response(403, ['error' => 'Marketing Manager can only edit or approve Wholesaler and Distributor orders.']);
            }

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
            $syncInvoiceAction = ($isSuperOverrideRole && isset($body['syncInvoiceAction']) && is_string($body['syncInvoiceAction']))
                ? trim($body['syncInvoiceAction'])
                : 'block';
            if (!in_array($syncInvoiceAction, ['sync', 'cancel_old', 'block'], true)) {
                $syncInvoiceAction = 'block';
            }
            $issuedInv = null;
            $invoiceSyncNote = '';
            if ($ratesOrItemsChanged) {
                $invCheck = $pdo->prepare("SELECT * FROM invoices WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled' ORDER BY created_at DESC LIMIT 1 FOR UPDATE");
                $invCheck->execute([':oid' => $orderId]);
                $issuedInv = $invCheck->fetch() ?: null;
                if ($issuedInv && $syncInvoiceAction === 'block') {
                    $pdo->rollBack();
                    json_response(400, ['error' => "Tax Invoice {$issuedInv['doc_number']} is already issued for this order. Choose 'Sync & Update Invoice {$issuedInv['doc_number']}' in the override modal, or cancel that invoice first."]);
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
            $sankrantiGlobalEnabled = is_sankranti_offer_enabled_globally($pdo);
            $orderOfferVal = $existing['apply_sankranti_offer'] ?? null;
            if ($user['role'] === 'superadmin' && array_key_exists('applySankrantiOffer', $body)) {
                $orderOfferVal = is_bool($body['applySankrantiOffer']) ? ($body['applySankrantiOffer'] ? 1 : 0) : null;
            }
            $sankrantiEnabled = resolve_order_sankranti_enabled($orderOfferVal, $sankrantiGlobalEnabled);
            $hasRateCutBelowCatalog = ($tier === 'retailer') && order_has_discounted_sankranti_items($pdo, $validatedItems);
            $effectiveOfferForOrder = $sankrantiEnabled && (!$hasRateCutBelowCatalog || $orderOfferVal === 1);
            $sankranti = calculate_sankranti_same_day_offer(
                $pdo,
                (string)$existing['account_id'],
                $tier,
                (string)$existing['order_date'],
                $validatedItems,
                $effectiveOfferForOrder,
                $orderId
            );
            if ($sankranti['totalFreeLatkanPcs'] > 0) {
                $remarks = append_unique_remark_tag($remarks, 'Sankranti Offer:', $sankranti['summaryLabel']);
            } elseif ($hasRateCutBelowCatalog && $orderOfferVal !== 1) {
                $remarks = append_unique_remark_tag(
                    $remarks,
                    'Sankranti Offer:',
                    'Sankranti Offer: Removed (Rate reduced below standard scheme rate)'
                );
            } else {
                $remarks = trim((string)preg_replace('/\[Sankranti Offer:[^\]]*\]/i', '', $remarks));
                $remarks = trim((string)preg_replace('/\s*\|\s*Sankranti Offer:[^|]*|^Sankranti Offer:[^|]*(?:\|\s*)?/i', '', $remarks));
            }
            $remarks = substr($remarks, 0, 500);
            $reasonToSave = $rateChangeReason !== '' ? $rateChangeReason : ($existing['rate_change_reason'] ?? null);
            if ($markApproved) {
                $updOrder = $pdo->prepare(
                    'UPDATE orders
                     SET total_amount = :total, remarks = :remarks, rate_change_reason = :rreason, apply_sankranti_offer = :offer_ovr, approval_status = "Approved", approved_by = :uid, approved_at = NOW()
                     WHERE id = :id'
                );
                $updOrder->execute([
                    ':total' => number_format($computedTotal, 2, '.', ''),
                    ':remarks' => ($remarks !== null && $remarks !== '') ? $remarks : null,
                    ':rreason' => ($reasonToSave !== null && $reasonToSave !== '') ? $reasonToSave : null,
                    ':offer_ovr' => $orderOfferVal !== null ? (int)$orderOfferVal : null,
                    ':uid' => $user['id'],
                    ':id' => $orderId,
                ]);
            } else {
                $updOrder = $pdo->prepare(
                    'UPDATE orders SET total_amount = :total, remarks = :remarks, rate_change_reason = :rreason, apply_sankranti_offer = :offer_ovr WHERE id = :id'
                );
                $updOrder->execute([
                    ':total' => number_format($computedTotal, 2, '.', ''),
                    ':remarks' => ($remarks !== null && $remarks !== '') ? $remarks : null,
                    ':rreason' => ($reasonToSave !== null && $reasonToSave !== '') ? $reasonToSave : null,
                    ':offer_ovr' => $orderOfferVal !== null ? (int)$orderOfferVal : null,
                    ':id' => $orderId,
                ]);
            }

            if ($issuedInv && $ratesOrItemsChanged) {
                if ($syncInvoiceAction === 'sync') {
                    $syncedDocNo = sync_active_tax_invoice_for_order($pdo, $issuedInv, $validatedItems, $pNames);
                    $invoiceSyncNote = " [Synced Invoice {$syncedDocNo}]";
                } elseif ($syncInvoiceAction === 'cancel_old') {
                    $pdo->prepare("UPDATE invoices SET status = 'Cancelled' WHERE id = :iid")
                        ->execute([':iid' => (string)$issuedInv['id']]);
                    $invoiceSyncNote = " [Cancelled Old Invoice {$issuedInv['doc_number']}]";
                }
            }

            $actionType = $isDeliveredEdit
                ? 'POST_DELIVERY_ADJUSTED'
                : ($markApproved
                    ? ($ratesOrItemsChanged ? 'RATES_EDITED_AND_APPROVED' : 'APPROVED')
                    : 'RATES_EDITED');
            $auditReason = trim($rateChangeReason . $invoiceSyncNote);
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
        // Safe multi-match replacement covers both PATCH /orders/:id and PATCH /orders/:id/approve
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'accountant', 'owner']);
        $orderId = $m[1];
        if (!preg_match(UUID_RE, $orderId)) {
            json_response(400, ['error' => 'Invalid order ID.']);
        }
        $body = read_json_body();
        $reason = isset($body['reason']) && is_string($body['reason']) ? substr(trim($body['reason']), 0, 500) : '';

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1 FOR UPDATE');
            $sel->execute([':id' => $orderId]);
            $existing = $sel->fetch();
            if (!$existing) {
                $pdo->rollBack();
                json_response(404, ['error' => 'Order not found.']);
            }
            if (is_marketing_manager_role((string)$user['role'])) {
                $tierStmt = $pdo->prepare('SELECT account_type FROM accounts WHERE id = :aid LIMIT 1');
                $tierStmt->execute([':aid' => $existing['account_id']]);
                $accTier = (string)$tierStmt->fetchColumn();
                if (!in_array($accTier, ['wholesaler', 'distributor'], true)) {
                    $pdo->rollBack();
                    json_response(403, ['error' => 'Marketing Manager can only approve Wholesaler and Distributor orders.']);
                }
            }
            if ((string)($existing['approval_status'] ?? '') === 'Approved') {
                $pdo->commit();
                json_response(200, ['ok' => true, 'id' => $orderId, 'approvalStatus' => 'Approved', 'alreadyApproved' => true]);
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

        $collectedAmount = isset($body['collectedAmount']) ? round(max(0.0, (float)$body['collectedAmount']), 2) : 0.0;
        $colModeRaw = (string)($body['collectedMode'] ?? 'Cash');
        $colMode = in_array($colModeRaw, VALID_PAYMENT_MODES, true) ? $colModeRaw : 'Cash';
        $proofUrl = validate_photo_url($body['proofDataUrl'] ?? null, 'upi_proof');
        if ($dispatchStatus === 'Delivered' && $collectedAmount > 0.0 && $colMode === 'UPI' && $proofUrl === null) {
            json_response(400, ['error' => 'UPI payment receipt screenshot is mandatory when recording a UPI collection.']);
        }

        $returnedItemsInput = ($dispatchStatus === 'Delivered' && is_array($body['returnedItems'] ?? null))
            ? $body['returnedItems']
            : [];
        $deliveryReturnReason = ($dispatchStatus === 'Delivered' && isset($body['returnReason']) && is_string($body['returnReason']))
            ? substr(trim($body['returnReason']), 0, 255)
            : '';

        $pdo->beginTransaction();
        try {
            $sel = $pdo->prepare('SELECT * FROM orders WHERE id = :id LIMIT 1 FOR UPDATE');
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
            // Optional doorstep partial return processing before collection validation
            $itemsStmtPre = $pdo->prepare('SELECT * FROM order_items WHERE order_id = :oid ORDER BY id ASC');
            $itemsStmtPre->execute([':oid' => $orderId]);
            $items = $itemsStmtPre->fetchAll();
            $shortId = substr($orderId, 0, 8);
            $insLedger = $pdo->prepare(
                'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
                 VALUES (:pid, :frag, :mtype, :qty, :note)'
            );

            $totalReturnedOuters = (int)($existing['returned_qty_outers'] ?? 0);
            $effectiveOrderTotal = (float)$existing['total_amount'];
            $finalReturnReason = $existing['delivery_return_reason'] ?? null;

            if ($dispatchStatus === 'Delivered' && count($returnedItemsInput) > 0) {
                $retMap = [];
                foreach ($returnedItemsInput as $ri) {
                    if (!is_array($ri)) {
                        continue;
                    }
                    $rk = (int)($ri['productId'] ?? 0) . '::' . trim((string)($ri['fragrance'] ?? ''));
                    $rq = max(0, (int)($ri['returnedQty'] ?? 0));
                    if ($rq > 0) {
                        $retMap[$rk] = ($retMap[$rk] ?? 0) + $rq;
                    }
                }
                if (count($retMap) > 0) {
                    if (strlen($deliveryReturnReason) < 3) {
                        $deliveryReturnReason = 'Doorstep partial delivery return';
                    }
                    $newOrderTotal = 0.0;
                    $batchRetCount = 0;
                    $beforeTotalRet = (float)$existing['total_amount'];
                    $updItemStmt = $pdo->prepare('UPDATE order_items SET qty_outers = :qty, line_total = :ltot WHERE id = :id');
                    foreach ($items as $idx => $itRow) {
                        $rk = (int)$itRow['product_id'] . '::' . trim((string)$itRow['fragrance']);
                        $origQty = (int)$itRow['qty_outers'];
                        $retQty = min($origQty, $retMap[$rk] ?? 0);
                        $delivQty = $origQty - $retQty;
                        if ($delivQty < 0) {
                            $delivQty = 0;
                        }
                        if ($retQty > 0) {
                            $batchRetCount += $retQty;
                            $newLine = round($delivQty * (float)$itRow['applied_rate'], 2);
                            $updItemStmt->execute([
                                ':qty' => $delivQty,
                                ':ltot' => number_format($newLine, 2, '.', ''),
                                ':id' => $itRow['id'],
                            ]);
                            $insLedger->execute([
                                ':pid' => $itRow['product_id'],
                                ':frag' => $itRow['fragrance'],
                                ':mtype' => 'OUT_DISPATCH',
                                ':qty' => -$retQty,
                                ':note' => "Delivery Return (Partial) x{$retQty} (Order {$shortId}) — {$deliveryReturnReason}",
                            ]);
                            $items[$idx]['qty_outers'] = $delivQty;
                            $items[$idx]['line_total'] = number_format($newLine, 2, '.', '');
                            $newOrderTotal += $newLine;
                        } else {
                            $newOrderTotal += (float)$itRow['line_total'];
                        }
                    }
                    if ($batchRetCount > 0) {
                        $totalReturnedOuters += $batchRetCount;
                        $effectiveOrderTotal = round($newOrderTotal, 2);
                        $finalReturnReason = $deliveryReturnReason;
                        $pdo->prepare('UPDATE orders SET total_amount = :tot, returned_qty_outers = :rq, delivery_return_reason = :rtxt WHERE id = :id')
                            ->execute([
                                ':tot' => number_format($effectiveOrderTotal, 2, '.', ''),
                                ':rq' => $totalReturnedOuters,
                                ':rtxt' => $finalReturnReason,
                                ':id' => $orderId,
                            ]);
                        $pdo->prepare(
                            'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                             VALUES (:oid, "PARTIAL_DELIVERY_RETURN", :btot, :atot, :reason, :uid)'
                        )->execute([
                            ':oid' => $orderId,
                            ':btot' => number_format($beforeTotalRet, 2, '.', ''),
                            ':atot' => number_format($effectiveOrderTotal, 2, '.', ''),
                            ':reason' => "Returned {$batchRetCount} outer(s) at doorstep: {$deliveryReturnReason}",
                            ':uid' => $user['id'],
                        ]);
                    }
                }
            }

            if ($dispatchStatus === 'Delivered' && $collectedAmount > 0.0) {
                $paidStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM party_payments WHERE order_id = :oid AND entry_type = 'PAYMENT' AND verification_status != 'Rejected'");
                $paidStmt->execute([':oid' => $orderId]);
                $alreadyPaid = (float)$paidStmt->fetchColumn();
                if ($alreadyPaid + $collectedAmount > $effectiveOrderTotal + 1.0) {
                    $pdo->rollBack();
                    json_response(400, ['error' => 'Collected amount exceeds the final approved order total (Rs.' . number_format($effectiveOrderTotal, 2) . ').']);
                }
            }
            if ($dispatchStatus === 'Cancelled' && $prevStatus !== 'Cancelled') {
                $invCheck = $pdo->prepare("SELECT doc_number FROM invoices WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled' LIMIT 1");
                $invCheck->execute([':oid' => $orderId]);
                $invRow = $invCheck->fetch();
                $cancelLinkedInv = ($role === 'superadmin') && !empty($body['cancelLinkedInvoice']);
                if ($invRow) {
                    if ($cancelLinkedInv) {
                        $pdo->prepare("UPDATE invoices SET status = 'Cancelled' WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled'")
                            ->execute([':oid' => $orderId]);
                        $reason = trim($reason . " [Cancelled Invoice {$invRow['doc_number']}]");
                    } else {
                        $pdo->rollBack();
                        json_response(400, ['error' => "Order has active Tax Invoice {$invRow['doc_number']}. Tick 'Also cancel linked Tax Invoice {$invRow['doc_number']}' or cancel it in Billing & Accounts first."]);
                    }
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

            $askedGstBill = $existing['customer_asked_gst_bill'] ?? null;
            $billGivenDelivery = $existing['bill_given_at_delivery'] ?? null;
            if ($dispatchStatus === 'Delivered') {
                if (array_key_exists('customerAskedGstBill', $body)) {
                    $askedGstBill = $body['customerAskedGstBill'] === null ? null : (!empty($body['customerAskedGstBill']) ? 1 : 0);
                }
                if (array_key_exists('billGivenAtDelivery', $body)) {
                    $billGivenDelivery = $body['billGivenAtDelivery'] === null ? null : (!empty($body['billGivenAtDelivery']) ? 1 : 0);
                }
            }

            $upd = $pdo->prepare(
                'UPDATE orders
                 SET dispatch_status = :status,
                     dispatch_reason = :dreason,
                     rescheduled_date = :rdate,
                     customer_asked_gst_bill = :asked_gst,
                     bill_given_at_delivery = :bill_given
                 WHERE id = :id'
            );
            $upd->execute([
                ':status' => $dispatchStatus,
                ':dreason' => in_array($dispatchStatus, ['Cancelled', 'Rescheduled'], true)
                    ? $reason
                    : ($dispatchStatus === 'Dispatched' && $reason !== '' ? $reason : $existing['dispatch_reason'] ?? null),
                ':rdate' => $dispatchStatus === 'Rescheduled' ? $rescheduleDate : null,
                ':asked_gst' => $askedGstBill,
                ':bill_given' => $billGivenDelivery,
                ':id' => $orderId,
            ]);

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
            } elseif ($dispatchStatus === 'Delivered') {
                if ($prevStatus !== 'Delivered') {
                    $pdo->prepare(
                        'INSERT INTO order_audit_logs (order_id, action_type, before_total, after_total, reason, acted_by)
                         VALUES (:oid, "DELIVERED", :btot, :atot, :reason, :uid)'
                    )->execute([
                        ':oid' => $orderId,
                        ':btot' => number_format((float)$existing['total_amount'], 2, '.', ''),
                        ':atot' => number_format($effectiveOrderTotal, 2, '.', ''),
                        ':reason' => $collectedAmount > 0.0
                            ? "Delivered ({$colMode} Rs." . number_format($collectedAmount, 2) . ')'
                            : 'Delivered on Credit / Udhar',
                        ':uid' => $user['id'],
                    ]);
                }
                if ($collectedAmount > 0.0) {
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

    // POST /api/delivery/trips (Dispatch / Coordinator creates a driver route batch manifest)
    if ($method === 'POST' && $route === '/delivery/trips') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'dispatch']);

        $body = read_json_body();
        $rawDate = $body['tripDate'] ?? null;
        $tripDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $zoneName = trim((string)($body['zoneName'] ?? 'All')) ?: 'All';
        $driverId = isset($body['driverId']) && is_string($body['driverId']) && preg_match(UUID_RE, $body['driverId'])
            ? $body['driverId']
            : null;
        $vehicleNo = isset($body['vehicleNo']) && is_string($body['vehicleNo']) ? substr(trim($body['vehicleNo']), 0, 64) : null;
        $orderIds = is_array($body['orderIds'] ?? null)
            ? array_values(array_unique(array_filter($body['orderIds'], static fn($v) => is_string($v) && preg_match(UUID_RE, $v))))
            : [];
        if (count($orderIds) === 0) {
            json_response(400, ['error' => 'Select at least one approved order to create a delivery trip batch.']);
        }

        $tripId = uuidv4();
        $tripCode = 'TRP-' . date('dmy', strtotime($tripDate)) . '-' . strtoupper(bin2hex(random_bytes(2)));

        $pdo->beginTransaction();
        try {
            $ph = implode(',', array_fill(0, count($orderIds), '?'));
            $sumStmt = $pdo->prepare("SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE id IN ($ph) AND dispatch_status != 'Cancelled'");
            $sumStmt->execute($orderIds);
            $expectedCash = round((float)$sumStmt->fetchColumn(), 2);

            $pdo->prepare(
                'INSERT INTO delivery_trips (id, trip_date, trip_code, zone_name, driver_id, vehicle_no, status, expected_cash, dispatched_by)
                 VALUES (:id, :tdate, :tcode, :zone, :drv, :veh, "Dispatched", :exp, :disp)'
            )->execute([
                ':id' => $tripId,
                ':tdate' => $tripDate,
                ':tcode' => $tripCode,
                ':zone' => substr($zoneName, 0, 120),
                ':drv' => $driverId,
                ':veh' => $vehicleNo !== '' ? $vehicleNo : null,
                ':exp' => number_format($expectedCash, 2, '.', ''),
                ':disp' => $user['id'],
            ]);

            $updOrd = $pdo->prepare("UPDATE orders SET delivery_trip_id = ? WHERE id IN ($ph)");
            $updOrd->execute(array_merge([$tripId], $orderIds));
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(201, [
            'id' => $tripId,
            'tripCode' => $tripCode,
            'orderCount' => count($orderIds),
        ]);
    }

    // PATCH /api/delivery/trips/:id/handover (Delivery hands over cash / Accountant or Chairman signs off EOD tally)
    if ($method === 'PATCH' && preg_match('#^/delivery/trips/([^/]+)/handover$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'marketing_coordinator', 'accountant', 'owner', 'delivery', 'dispatch']);

        $tripId = $m[1];
        if (!preg_match(UUID_RE, $tripId)) {
            json_response(400, ['error' => 'Invalid trip ID.']);
        }
        $body = read_json_body();
        $actualCash = isset($body['actualCashHanded']) && is_numeric($body['actualCashHanded'])
            ? round(max(0.0, (float)$body['actualCashHanded']), 2)
            : null;
        $notes = isset($body['handoverNotes']) && is_string($body['handoverNotes'])
            ? substr(trim($body['handoverNotes']), 0, 500)
            : null;
        $verify = !empty($body['verify']) && in_array((string)$user['role'], ['superadmin', 'marketing_coordinator', 'accountant', 'owner'], true);

        $upd = $pdo->prepare(
            'UPDATE delivery_trips
             SET actual_cash_handed = COALESCE(:cash, actual_cash_handed),
                 handover_notes = COALESCE(:notes, handover_notes),
                 status = :st,
                 verified_by = :vid,
                 verified_at = :vat
             WHERE id = :id'
        );
        $upd->execute([
            ':cash' => $actualCash !== null ? number_format($actualCash, 2, '.', '') : null,
            ':notes' => $notes !== '' ? $notes : null,
            ':st' => $verify ? 'Handed Over' : 'Submitted',
            ':vid' => $verify ? $user['id'] : null,
            ':vat' => $verify ? now_ist_sql() : null,
            ':id' => $tripId,
        ]);
        if ($upd->rowCount() === 0) {
            json_response(404, ['error' => 'Delivery trip not found.']);
        }
        json_response(200, ['ok' => true, 'id' => $tripId, 'status' => $verify ? 'Handed Over' : 'Submitted']);
    }

    return false;
}
