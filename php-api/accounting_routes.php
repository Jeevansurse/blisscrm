<?php
/**
 * Accounting & Billing routes for Bliss Premium Agarbatti CRM.
 * Role access: superadmin, owner, accountant, marketing_coordinator (full write) | admin (read-only).
 * Blocked for sales_manager, marketing_manager, sales_rep, production, dispatch, and delivery.
 */
declare(strict_types=1);

function ensure_billing_settings(PDO $pdo): array
{
    static $columnsChecked = false;
    $pdo->exec("INSERT IGNORE INTO billing_settings (id, company_name) VALUES (1, 'AI Enterprises — Bliss Premium Agarbatti')");
    if (!$columnsChecked) {
        $columnsChecked = true;
        try {
            $cols = [];
            foreach ($pdo->query('SHOW COLUMNS FROM billing_settings')->fetchAll() as $c) {
                $cols[(string)$c['Field']] = true;
            }
            if (!isset($cols['b2c_invoice_prefix'])) {
                $pdo->exec("ALTER TABLE billing_settings ADD COLUMN b2c_invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'AIEB2C' AFTER invoice_prefix");
            }
            if (!isset($cols['b2b_invoice_prefix'])) {
                $pdo->exec("ALTER TABLE billing_settings ADD COLUMN b2b_invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'AIEB2B' AFTER b2c_invoice_prefix");
            }
            if (!isset($cols['next_b2c_invoice_seq'])) {
                $pdo->exec('ALTER TABLE billing_settings ADD COLUMN next_b2c_invoice_seq INT NOT NULL DEFAULT 1 AFTER next_invoice_seq');
            }
            if (!isset($cols['next_b2b_invoice_seq'])) {
                $pdo->exec('ALTER TABLE billing_settings ADD COLUMN next_b2b_invoice_seq INT NOT NULL DEFAULT 1 AFTER next_b2c_invoice_seq');
            }
            if (!isset($cols['b2c_b2b_series_start_date'])) {
                $pdo->exec("ALTER TABLE billing_settings ADD COLUMN b2c_b2b_series_start_date DATE NOT NULL DEFAULT '2027-01-01' AFTER next_b2b_invoice_seq");
            }
        } catch (Throwable $e) {
            // Safe no-op if DB lacks DDL or columns already exist
        }
    }
    $row = $pdo->query('SELECT * FROM billing_settings WHERE id = 1 LIMIT 1')->fetch();
    return $row ?: [];
}

function format_billing_settings(array $s): array
{
    $b2cPrefix = trim((string)($s['b2c_invoice_prefix'] ?? 'AIEB2C'));
    $b2bPrefix = trim((string)($s['b2b_invoice_prefix'] ?? 'AIEB2B'));
    $seriesStart = trim((string)($s['b2c_b2b_series_start_date'] ?? NEW_INVOICE_SERIES_START_DATE));
    return [
        'companyName' => (string)($s['company_name'] ?? 'AI Enterprises — Bliss Premium Agarbatti'),
        'gstin' => $s['gstin'] !== null ? (string)$s['gstin'] : '',
        'address' => $s['address'] !== null ? (string)$s['address'] : '',
        'phone' => $s['phone'] !== null ? (string)$s['phone'] : '',
        'stateName' => (string)($s['state_name'] ?? 'Maharashtra'),
        'bankName' => $s['bank_name'] !== null ? (string)$s['bank_name'] : '',
        'accountNumber' => $s['account_number'] !== null ? (string)$s['account_number'] : '',
        'ifscCode' => $s['ifsc_code'] !== null ? (string)$s['ifsc_code'] : '',
        'upiId' => $s['upi_id'] !== null ? (string)$s['upi_id'] : '',
        'invoicePrefix' => (string)($s['invoice_prefix'] ?? 'INV-'),
        'b2cInvoicePrefix' => $b2cPrefix !== '' ? $b2cPrefix : 'AIEB2C',
        'b2bInvoicePrefix' => $b2bPrefix !== '' ? $b2bPrefix : 'AIEB2B',
        'estimatePrefix' => (string)($s['estimate_prefix'] ?? 'EST-'),
        'challanPrefix' => (string)($s['challan_prefix'] ?? 'DC-'),
        'creditNotePrefix' => (string)($s['credit_note_prefix'] ?? 'CN-'),
        'defaultHsn' => (string)($s['default_hsn'] ?? '33074100'),
        'defaultGstPct' => (float)($s['default_gst_pct'] ?? 5.0),
        'nextInvoiceSeq' => (int)($s['next_invoice_seq'] ?? 1),
        'nextB2cInvoiceSeq' => (int)($s['next_b2c_invoice_seq'] ?? 1),
        'nextB2bInvoiceSeq' => (int)($s['next_b2b_invoice_seq'] ?? 1),
        'b2cB2bSeriesStartDate' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $seriesStart) === 1 ? $seriesStart : NEW_INVOICE_SERIES_START_DATE,
        'nextEstimateSeq' => (int)($s['next_estimate_seq'] ?? 1),
        'nextChallanSeq' => (int)($s['next_challan_seq'] ?? 1),
        'nextCreditNoteSeq' => (int)($s['next_credit_note_seq'] ?? 1),
        'sankrantiOfferEnabled' => !isset($s['sankranti_offer_enabled']) || (bool)(int)$s['sankranti_offer_enabled'],
    ];
}

function handle_accounting_routes(PDO $pdo, string $method, string $route): bool
{
    if (!str_starts_with($route, '/accounting')) {
        return false;
    }

    // GET /api/accounting/overview (lazy-loaded only when Management/Accountant opens Billing tab)
    if ($method === 'GET' && $route === '/accounting/overview') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'owner', 'admin', 'marketing_coordinator']);

        $today = today_ist();
        $settings = format_billing_settings(ensure_billing_settings($pdo));

        $rawFrom = $_GET['dateFrom'] ?? null;
        $rawTo = $_GET['dateTo'] ?? null;
        $hasRange = is_string($rawFrom) && is_string($rawTo)
            && preg_match(DATE_RE, $rawFrom) === 1
            && preg_match(DATE_RE, $rawTo) === 1
            && $rawFrom <= $rawTo;
        $dateFrom = $hasRange ? $rawFrom : null;
        $dateTo = $hasRange ? $rawTo : null;

        $userMap = [];
        foreach ($pdo->query('SELECT id, full_name, role FROM users')->fetchAll() as $u) {
            $userMap[(string)$u['id']] = format_public_actor_name($u);
        }

        $accRows = $pdo->query('SELECT * FROM accounts ORDER BY business_name ASC')->fetchAll();
        $accMap = [];
        foreach ($accRows as $a) {
            $accMap[(string)$a['id']] = $a;
        }

        if ($dateFrom !== null && $dateTo !== null) {
            $invStmt = $pdo->prepare(
                'SELECT * FROM invoices
                 WHERE doc_date BETWEEN :dfrom AND :dto
                 ORDER BY doc_date DESC, created_at DESC, id DESC
                 LIMIT 1000'
            );
            $invStmt->execute([':dfrom' => $dateFrom, ':dto' => $dateTo]);
            $invRows = $invStmt->fetchAll();
        } else {
            $invRows = $pdo->query('SELECT * FROM invoices ORDER BY doc_date DESC, created_at DESC, id DESC LIMIT 300')->fetchAll();
        }
        $invIds = array_map(static fn($r) => (string)$r['id'], $invRows);
        $itemsByInv = [];
        if (count($invIds) > 0) {
            $ph = implode(',', array_fill(0, count($invIds), '?'));
            $itStmt = $pdo->prepare("SELECT * FROM invoice_items WHERE invoice_id IN ($ph) ORDER BY id ASC");
            $itStmt->execute($invIds);
            foreach ($itStmt->fetchAll() as $it) {
                $itemsByInv[(string)$it['invoice_id']][] = [
                    'id' => (int)$it['id'],
                    'invoiceId' => (string)$it['invoice_id'],
                    'productId' => $it['product_id'] !== null ? (int)$it['product_id'] : null,
                    'itemName' => (string)$it['item_name'],
                    'hsnCode' => (string)$it['hsn_code'],
                    'fragrance' => (string)$it['fragrance'],
                    'qty' => (int)$it['qty'],
                    'unitLabel' => (string)$it['unit_label'],
                    'rate' => (float)$it['rate'],
                    'schemeApplied' => $it['scheme_applied'] !== null ? (string)$it['scheme_applied'] : null,
                    'gstPct' => (float)$it['gst_pct'],
                    'taxableValue' => (float)$it['taxable_value'],
                    'taxAmount' => (float)$it['tax_amount'],
                    'lineTotal' => (float)$it['line_total'],
                ];
            }
        }

        $linkedOrderIds = [];
        foreach (
            $pdo->query(
                "SELECT DISTINCT order_id FROM invoices
                 WHERE order_id IS NOT NULL AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled'"
            )->fetchAll() as $lRow
        ) {
            $linkedOrderIds[(string)$lRow['order_id']] = true;
        }
        $invOrderIds = array_values(array_unique(array_filter(array_map(
            static fn($r) => (string)($r['order_id'] ?? ''),
            $invRows
        ))));
        $invOrdFlags = [];
        if (count($invOrderIds) > 0) {
            $ophInv = implode(',', array_fill(0, count($invOrderIds), '?'));
            $fStmt = $pdo->prepare("SELECT id, customer_asked_gst_bill, bill_given_at_delivery FROM orders WHERE id IN ($ophInv)");
            $fStmt->execute($invOrderIds);
            foreach ($fStmt->fetchAll() as $fr) {
                $invOrdFlags[(string)$fr['id']] = [
                    'asked' => $fr['customer_asked_gst_bill'] !== null ? (bool)(int)$fr['customer_asked_gst_bill'] : null,
                    'given' => $fr['bill_given_at_delivery'] !== null ? (bool)(int)$fr['bill_given_at_delivery'] : null,
                ];
            }
        }
        $invPayModes = [];
        $invPayMap = [];
        $ordPayMap = [];
        if (count($invIds) > 0 || count($invOrderIds) > 0) {
            $conds = [];
            $bindVals = [];
            if (count($invIds) > 0) {
                $phI = implode(',', array_fill(0, count($invIds), '?'));
                $conds[] = "invoice_id IN ($phI)";
                array_push($bindVals, ...$invIds);
            }
            if (count($invOrderIds) > 0) {
                $phO = implode(',', array_fill(0, count($invOrderIds), '?'));
                $conds[] = "order_id IN ($phO)";
                array_push($bindVals, ...$invOrderIds);
            }
            $vpStmt = $pdo->prepare(
                "SELECT id, invoice_id, order_id, payment_mode, amount
                 FROM party_payments
                 WHERE entry_type = 'PAYMENT' AND verification_status = 'Verified' AND (" . implode(' OR ', $conds) . ')'
            );
            $vpStmt->execute($bindVals);
            foreach ($vpStmt->fetchAll() as $vp) {
                $payId = (int)$vp['id'];
                $modeRaw = (string)$vp['payment_mode'];
                $ch = $modeRaw === 'Cash'
                    ? 'Cash'
                    : (in_array($modeRaw, ['UPI', 'NEFT/IMPS'], true) ? 'Online' : ($modeRaw === 'Cheque' ? 'Cheque' : 'Other'));
                $amt = (float)$vp['amount'];
                if (!empty($vp['invoice_id'])) {
                    $k = (string)$vp['invoice_id'];
                    $invPayModes['inv:' . $k][$ch] = true;
                    $invPayMap[$k][$payId] = $amt;
                }
                if (!empty($vp['order_id'])) {
                    $k = (string)$vp['order_id'];
                    $invPayModes['ord:' . $k][$ch] = true;
                    $ordPayMap[$k][$payId] = $amt;
                }
            }
        }

        $formattedInvoices = [];
        foreach ($invRows as $inv) {
            $id = (string)$inv['id'];
            $oidStr = $inv['order_id'] !== null ? (string)$inv['order_id'] : null;
            $chMap = ($invPayModes['inv:' . $id] ?? []) + ($oidStr ? ($invPayModes['ord:' . $oidStr] ?? []) : []);
            $chKeys = array_keys($chMap);
            $payChannel = count($chKeys) === 0 ? 'Unpaid' : (count($chKeys) === 1 ? $chKeys[0] : 'Mixed');
            $combinedPays = ($invPayMap[$id] ?? []) + ($oidStr ? ($ordPayMap[$oidStr] ?? []) : []);
            $paidAmt = round((float)array_sum($combinedPays), 2);
            $flags = $oidStr ? ($invOrdFlags[$oidStr] ?? null) : null;
            $formattedInvoices[] = [
                'id' => $id,
                'docType' => (string)$inv['doc_type'],
                'docNumber' => (string)$inv['doc_number'],
                'docDate' => (string)$inv['doc_date'],
                'dueDate' => $inv['due_date'] !== null ? (string)$inv['due_date'] : null,
                'orderId' => $oidStr,
                'originalInvoiceId' => !empty($inv['original_invoice_id']) ? (string)$inv['original_invoice_id'] : null,
                'orderRef' => !empty($inv['order_ref'])
                    ? (string)$inv['order_ref']
                    : ('ORD-' . date('dmHi', strtotime((string)$inv['created_at'])) . '-' . strtoupper(substr($inv['order_id'] ?? $id, 0, 4))),
                'accountId' => (string)$inv['account_id'],
                'partyName' => (string)$inv['party_name'],
                'partyGstin' => $inv['party_gstin'] !== null ? (string)$inv['party_gstin'] : '',
                'supplierGstin' => !empty($inv['supplier_gstin']) ? (string)$inv['supplier_gstin'] : (string)$settings['gstin'],
                'buyerStateCode' => !empty($inv['buyer_state_code']) ? (string)$inv['buyer_state_code'] : extract_gstin_state_code($inv['party_gstin'] ?? null),
                'partyPhone' => (string)$inv['party_phone'],
                'partyAddress' => $inv['party_address'] !== null ? (string)$inv['party_address'] : '',
                'partyZone' => (string)$inv['party_zone'],
                'partyTier' => (string)$inv['party_tier'],
                'segment' => account_segment((string)$inv['party_tier']),
                'paymentChannel' => $payChannel,
                'paidAmount' => $paidAmt,
                'customerAskedGstBill' => $flags ? $flags['asked'] : null,
                'billGivenAtDelivery' => $flags ? $flags['given'] : null,
                'bookedByName' => !empty($inv['booked_by_name']) ? (string)$inv['booked_by_name'] : null,
                'taxMode' => (string)$inv['tax_mode'],
                'subtotal' => (float)$inv['subtotal'],
                'discountAmount' => (float)$inv['discount_amount'],
                'freightCharge' => (float)$inv['freight_charge'],
                'taxableAmount' => (float)$inv['taxable_amount'],
                'cgstAmount' => (float)$inv['cgst_amount'],
                'sgstAmount' => (float)$inv['sgst_amount'],
                'igstAmount' => (float)$inv['igst_amount'],
                'roundOff' => (float)$inv['round_off'],
                'grandTotal' => (float)$inv['grand_total'],
                'status' => (string)$inv['status'],
                'reason' => !empty($inv['reason']) ? (string)$inv['reason'] : null,
                'notes' => $inv['notes'] !== null ? (string)$inv['notes'] : null,
                'createdByName' => $inv['created_by'] ? ($userMap[(string)$inv['created_by']] ?? 'Accounts') : 'Accounts',
                'createdAt' => iso_ist((string)$inv['created_at']) ?? '',
                'items' => $itemsByInv[$id] ?? [],
            ];
        }

        if ($dateFrom !== null && $dateTo !== null) {
            $payStmt = $pdo->prepare(
                "SELECT * FROM party_payments
                 WHERE (payment_date BETWEEN :dfrom AND :dto) OR verification_status = 'Pending Verification'
                 ORDER BY payment_date DESC, id DESC
                 LIMIT 1000"
            );
            $payStmt->execute([':dfrom' => $dateFrom, ':dto' => $dateTo]);
            $payRows = $payStmt->fetchAll();
        } else {
            $payRows = $pdo->query('SELECT * FROM party_payments ORDER BY payment_date DESC, id DESC LIMIT 400')->fetchAll();
        }

        // Load linked order totals & line summaries so cash/UPI drilldowns show order details in 1 load
        $payOrderIds = array_values(array_unique(array_filter(array_map(
            static fn(array $p): string => (string)($p['order_id'] ?? ''),
            $payRows
        ))));
        $orderSummaryById = [];
        $orderTotalById = [];
        if (count($payOrderIds) > 0) {
            $oph = implode(',', array_fill(0, count($payOrderIds), '?'));
            $oHeadStmt = $pdo->prepare("SELECT id, order_date, total_amount FROM orders WHERE id IN ($oph)");
            $oHeadStmt->execute($payOrderIds);
            foreach ($oHeadStmt->fetchAll() as $oh) {
                $orderTotalById[(string)$oh['id']] = [
                    'orderDate' => (string)$oh['order_date'],
                    'totalAmount' => (float)$oh['total_amount'],
                ];
            }
            $oItStmt = $pdo->prepare(
                "SELECT oi.order_id, oi.fragrance, oi.qty_outers, p.product_name
                 FROM order_items oi
                 LEFT JOIN products p ON p.id = oi.product_id
                 WHERE oi.order_id IN ($oph)
                 ORDER BY oi.id ASC"
            );
            $oItStmt->execute($payOrderIds);
            $tmpParts = [];
            foreach ($oItStmt->fetchAll() as $oi) {
                $oidKey = (string)$oi['order_id'];
                $pName = $oi['product_name'] ?: 'SKU';
                $tmpParts[$oidKey][] = "{$pName} ({$oi['fragrance']}) × {$oi['qty_outers']}";
            }
            foreach ($tmpParts as $oidKey => $parts) {
                $orderSummaryById[$oidKey] = implode(', ', $parts);
            }
        }

        $formattedPayments = array_map(static function (array $p) use ($accMap, $userMap, $orderSummaryById, $orderTotalById): array {
            $aid = (string)$p['account_id'];
            $oid = $p['order_id'] !== null ? (string)$p['order_id'] : null;
            $acc = $accMap[$aid] ?? null;
            return [
                'id' => (int)$p['id'],
                'paymentDate' => (string)$p['payment_date'],
                'accountId' => $aid,
                'partyName' => $acc ? (string)$acc['business_name'] : 'Unknown Shop',
                'partyZone' => $acc ? (string)$acc['zone'] : '',
                'invoiceId' => $p['invoice_id'] !== null ? (string)$p['invoice_id'] : null,
                'orderId' => $oid,
                'orderDate' => $oid && isset($orderTotalById[$oid]) ? $orderTotalById[$oid]['orderDate'] : null,
                'orderTotalAmount' => $oid && isset($orderTotalById[$oid]) ? $orderTotalById[$oid]['totalAmount'] : null,
                'orderItemsSummary' => $oid && isset($orderSummaryById[$oid]) ? $orderSummaryById[$oid] : null,
                'entryType' => (string)$p['entry_type'],
                'paymentMode' => (string)$p['payment_mode'],
                'amount' => (float)$p['amount'],
                'referenceNo' => $p['reference_no'] !== null ? (string)$p['reference_no'] : null,
                'proofUrl' => isset($p['proof_url']) && $p['proof_url'] !== null ? (string)$p['proof_url'] : null,
                'notes' => $p['notes'] !== null ? (string)$p['notes'] : null,
                'verificationStatus' => (string)$p['verification_status'],
                'collectedByName' => $p['collected_by'] ? ($userMap[(string)$p['collected_by']] ?? 'Staff') : 'Accounts',
                'verifiedByName' => $p['verified_by'] ? ($userMap[(string)$p['verified_by']] ?? null) : null,
                'createdAt' => iso_ist((string)$p['created_at']) ?? '',
            ];
        }, $payRows);

        // Full SQL aggregation per account so ledger totals never truncate at 300 rows
        $invAggStmt = $pdo->query(
            "SELECT account_id,
                    SUM(CASE WHEN doc_type = 'TAX_INVOICE' AND status != 'Cancelled' THEN grand_total ELSE 0 END) AS tax_invoiced,
                    SUM(CASE WHEN doc_type = 'CREDIT_NOTE' AND status != 'Cancelled' THEN grand_total ELSE 0 END) AS doc_credit_notes,
                    MIN(CASE WHEN doc_type = 'TAX_INVOICE' AND status != 'Cancelled' THEN due_date ELSE NULL END) AS earliest_due,
                    MAX(CASE WHEN doc_type = 'TAX_INVOICE' AND status != 'Cancelled' THEN doc_date ELSE NULL END) AS last_invoice_date
             FROM invoices
             GROUP BY account_id"
        );
        $invAgg = [];
        foreach ($invAggStmt->fetchAll() as $r) {
            $invAgg[(string)$r['account_id']] = $r;
        }

        $payAggStmt = $pdo->query(
            "SELECT account_id,
                    SUM(CASE WHEN entry_type = 'OPENING_DUE' AND verification_status = 'Verified' THEN amount ELSE 0 END) AS opening_due,
                    SUM(CASE WHEN entry_type = 'PAYMENT' AND verification_status = 'Verified' THEN amount ELSE 0 END) AS paid_verified,
                    SUM(CASE WHEN entry_type = 'PAYMENT' AND verification_status = 'Pending Verification' THEN amount ELSE 0 END) AS pending_verif,
                    SUM(CASE WHEN entry_type = 'CREDIT_NOTE' AND verification_status = 'Verified' THEN amount ELSE 0 END) AS credit_notes
             FROM party_payments
             GROUP BY account_id"
        );
        $payAgg = [];
        foreach ($payAggStmt->fetchAll() as $r) {
            $payAgg[(string)$r['account_id']] = $r;
        }

        $partyLedgers = [];
        foreach ($accRows as $a) {
            $aid = (string)$a['id'];
            $ia = $invAgg[$aid] ?? null;
            $pa = $payAgg[$aid] ?? null;
            $taxInvoiced = $ia ? round((float)$ia['tax_invoiced'], 2) : 0.0;
            $openingDue = $pa ? round((float)$pa['opening_due'], 2) : 0.0;
            $paidVerified = $pa ? round((float)$pa['paid_verified'], 2) : 0.0;
            $pendingVerif = $pa ? round((float)$pa['pending_verif'], 2) : 0.0;
            $creditNotes = round(($pa ? (float)$pa['credit_notes'] : 0.0) + ($ia ? (float)($ia['doc_credit_notes'] ?? 0) : 0.0), 2);
            $balanceDue = round($taxInvoiced + $openingDue - $paidVerified - $creditNotes, 2);
            $earliestDue = $ia && $ia['earliest_due'] !== null ? (string)$ia['earliest_due'] : null;
            $creditLimit = isset($a['credit_limit']) && $a['credit_limit'] !== null ? (float)$a['credit_limit'] : null;
            $creditDays = isset($a['credit_days']) ? (int)$a['credit_days'] : 15;
            $isOverdue = $balanceDue > 0.01 && $earliestDue !== null && $earliestDue < $today;
            $overCreditLimit = $creditLimit !== null && $balanceDue > $creditLimit;

            $partyLedgers[] = [
                'accountId' => $aid,
                'businessName' => (string)$a['business_name'],
                'phone' => (string)$a['phone'],
                'zone' => (string)$a['zone'],
                'accountType' => (string)$a['account_type'],
                'gstin' => isset($a['gstin']) && $a['gstin'] !== null ? (string)$a['gstin'] : '',
                'creditLimit' => $creditLimit,
                'creditDays' => $creditDays,
                'taxInvoiced' => $taxInvoiced,
                'openingDue' => $openingDue,
                'paidVerified' => $paidVerified,
                'pendingVerification' => $pendingVerif,
                'creditNotes' => $creditNotes,
                'balanceDue' => $balanceDue,
                'lastInvoiceDate' => $ia && $ia['last_invoice_date'] !== null ? (string)$ia['last_invoice_date'] : null,
                'isOverdue' => $isOverdue,
                'overCreditLimit' => $overCreditLimit,
            ];
        }

        // Prioritize parties with open receivables / overdue balances first
        usort($partyLedgers, static function (array $a, array $b): int {
            $aDue = ($a['balanceDue'] > 0.01) ? 1 : 0;
            $bDue = ($b['balanceDue'] > 0.01) ? 1 : 0;
            if ($aDue !== $bDue) {
                return $bDue <=> $aDue;
            }
            if ($aDue === 1 && abs($a['balanceDue'] - $b['balanceDue']) > 0.01) {
                return $b['balanceDue'] <=> $a['balanceDue'];
            }
            return strcasecmp((string)$a['businessName'], (string)$b['businessName']);
        });

        // Booked orders ready to convert into Estimate / Tax Invoice / Delivery Challan
        $ordRows = $pdo->query(
            "SELECT * FROM orders
             WHERE visit_outcome = 'Order Booked' AND dispatch_status != 'Cancelled'
             ORDER BY order_date DESC, created_at DESC
             LIMIT 120"
        )->fetchAll();
        $ordIds = array_map(static fn($o) => (string)$o['id'], $ordRows);
        $ordItemsByOrder = [];
        $paidByOrder = [];
        if (count($ordIds) > 0) {
            $ph = implode(',', array_fill(0, count($ordIds), '?'));
            $oiStmt = $pdo->prepare("SELECT oi.*, p.product_name FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id IN ($ph) ORDER BY oi.id ASC");
            $oiStmt->execute($ordIds);
            foreach ($oiStmt->fetchAll() as $oi) {
                $ordItemsByOrder[(string)$oi['order_id']][] = [
                    'productId' => (int)$oi['product_id'],
                    'productName' => (string)($oi['product_name'] ?: ('SKU #' . $oi['product_id'])),
                    'fragrance' => (string)$oi['fragrance'],
                    'qtyOuters' => (int)$oi['qty_outers'],
                    'appliedRate' => (float)$oi['applied_rate'],
                    'schemeApplied' => $oi['scheme_applied'] !== null ? (string)$oi['scheme_applied'] : null,
                    'lineTotal' => (float)$oi['line_total'],
                ];
            }
            $paySumStmt = $pdo->prepare(
                "SELECT order_id, COALESCE(SUM(amount), 0) AS total_paid
                 FROM party_payments
                 WHERE order_id IN ($ph) AND entry_type = 'PAYMENT' AND verification_status != 'Rejected'
                 GROUP BY order_id"
            );
            $paySumStmt->execute($ordIds);
            foreach ($paySumStmt->fetchAll() as $ps) {
                $paidByOrder[(string)$ps['order_id']] = (float)$ps['total_paid'];
            }
        }
        $billableOrders = [];
        foreach ($ordRows as $o) {
            $oid = (string)$o['id'];
            $aid = (string)$o['account_id'];
            $acc = $accMap[$aid] ?? null;
            $billableOrders[] = [
                'orderId' => $oid,
                'orderDate' => (string)$o['order_date'],
                'accountId' => $aid,
                'accountName' => $acc ? (string)$acc['business_name'] : 'Unknown Shop',
                'accountZone' => $acc ? (string)$acc['zone'] : '',
                'accountType' => $acc ? (string)$acc['account_type'] : 'retailer',
                'repName' => $userMap[(string)$o['sales_rep_id']] ?? 'Field Rep',
                'dispatchStatus' => (string)$o['dispatch_status'],
                'approvalStatus' => (string)($o['approval_status'] ?? 'Approved'),
                'approvedByName' => (!empty($o['approved_by']) && isset($userMap[(string)$o['approved_by']]))
                    ? $userMap[(string)$o['approved_by']]
                    : null,
                'approvedAt' => iso_ist($o['approved_at'] ?? null),
                'remarks' => isset($o['remarks']) && $o['remarks'] !== null ? (string)$o['remarks'] : null,
                'rateChangeReason' => isset($o['rate_change_reason']) && $o['rate_change_reason'] !== null ? (string)$o['rate_change_reason'] : null,
                'originalTotalAmount' => isset($o['original_total_amount']) && $o['original_total_amount'] !== null
                    ? (float)$o['original_total_amount']
                    : (float)$o['total_amount'],
                'totalAmount' => (float)$o['total_amount'],
                'collectedAmount' => (float)($paidByOrder[$oid] ?? 0),
                'hasTaxInvoice' => isset($linkedOrderIds[$oid]),
                'customerAskedGstBill' => isset($o['customer_asked_gst_bill']) && $o['customer_asked_gst_bill'] !== null ? (bool)(int)$o['customer_asked_gst_bill'] : null,
                'billGivenAtDelivery' => isset($o['bill_given_at_delivery']) && $o['bill_given_at_delivery'] !== null ? (bool)(int)$o['bill_given_at_delivery'] : null,
                'applySankrantiOffer' => array_key_exists('apply_sankranti_offer', $o) && $o['apply_sankranti_offer'] !== null ? (bool)(int)$o['apply_sankranti_offer'] : null,
                'items' => $ordItemsByOrder[$oid] ?? [],
            ];
        }

        json_response(200, [
            'dateIST' => $today,
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'settings' => $settings,
            'invoices' => $formattedInvoices,
            'payments' => $formattedPayments,
            'partyLedgers' => $partyLedgers,
            'billableOrders' => $billableOrders,
        ]);
    }

    // GET /api/accounting/gstr1?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD (Rule 46 / GSTR-1 Export Summary)
    if ($method === 'GET' && $route === '/accounting/gstr1') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'owner', 'admin', 'marketing_coordinator']);

        $rawFrom = (string)($_GET['dateFrom'] ?? date('Y-m-01'));
        $rawTo = (string)($_GET['dateTo'] ?? today_ist());
        $dateFrom = preg_match(DATE_RE, $rawFrom) ? $rawFrom : date('Y-m-01');
        $dateTo = preg_match(DATE_RE, $rawTo) ? $rawTo : today_ist();
        if ($dateFrom > $dateTo) {
            [$dateFrom, $dateTo] = [$dateTo, $dateFrom];
        }

        $invStmt = $pdo->prepare(
            "SELECT * FROM invoices
             WHERE doc_date BETWEEN :df AND :dt AND doc_type IN ('TAX_INVOICE', 'CREDIT_NOTE')
             ORDER BY doc_date ASC, doc_number ASC"
        );
        $invStmt->execute([':df' => $dateFrom, ':dt' => $dateTo]);
        $docs = $invStmt->fetchAll();

        $activeIds = array_values(array_map(
            static fn($d) => (string)$d['id'],
            array_filter($docs, static fn($d) => (string)$d['status'] !== 'Cancelled')
        ));
        $itemsByInv = [];
        if (count($activeIds) > 0) {
            $ph = implode(',', array_fill(0, count($activeIds), '?'));
            $itStmt = $pdo->prepare("SELECT * FROM invoice_items WHERE invoice_id IN ($ph)");
            $itStmt->execute($activeIds);
            foreach ($itStmt->fetchAll() as $it) {
                $itemsByInv[(string)$it['invoice_id']][] = $it;
            }
        }

        $b2b = [];
        $b2csMap = [];
        $cdnr = [];
        $hsnMap = [];
        $cancelledCount = 0;

        foreach ($docs as $d) {
            if ((string)$d['status'] === 'Cancelled') {
                $cancelledCount++;
                continue;
            }
            $gstin = strtoupper(trim((string)($d['party_gstin'] ?? '')));
            $hasValidGstin = $gstin !== '' && is_valid_gstin($gstin);
            $posCode = !empty($d['buyer_state_code']) ? (string)$d['buyer_state_code'] : extract_gstin_state_code($gstin);
            $taxable = (float)$d['taxable_amount'];
            $cgst = (float)$d['cgst_amount'];
            $sgst = (float)$d['sgst_amount'];
            $igst = (float)$d['igst_amount'];
            $grand = (float)$d['grand_total'];
            $sign = (string)$d['doc_type'] === 'CREDIT_NOTE' ? -1.0 : 1.0;

            if ((string)$d['doc_type'] === 'CREDIT_NOTE') {
                $cdnr[] = [
                    'noteNumber' => (string)$d['doc_number'],
                    'noteDate' => (string)$d['doc_date'],
                    'partyName' => (string)$d['party_name'],
                    'partyGstin' => $gstin,
                    'placeOfSupply' => $posCode,
                    'reason' => (string)($d['reason'] ?? 'Sales Return / Adjustment'),
                    'taxableValue' => $taxable,
                    'cgst' => $cgst,
                    'sgst' => $sgst,
                    'igst' => $igst,
                    'noteValue' => $grand,
                ];
            } elseif ($hasValidGstin) {
                $b2b[] = [
                    'partyGstin' => $gstin,
                    'partyName' => (string)$d['party_name'],
                    'invoiceNumber' => (string)$d['doc_number'],
                    'invoiceDate' => (string)$d['doc_date'],
                    'placeOfSupply' => $posCode,
                    'invoiceValue' => $grand,
                    'taxableValue' => $taxable,
                    'cgst' => $cgst,
                    'sgst' => $sgst,
                    'igst' => $igst,
                    'taxMode' => (string)$d['tax_mode'],
                ];
            } else {
                $rateKey = $posCode . '|5%';
                if (!isset($b2csMap[$rateKey])) {
                    $b2csMap[$rateKey] = [
                        'placeOfSupply' => $posCode,
                        'gstRate' => 5.0,
                        'taxableValue' => 0.0,
                        'cgst' => 0.0,
                        'sgst' => 0.0,
                        'igst' => 0.0,
                        'totalValue' => 0.0,
                        'docCount' => 0,
                    ];
                }
                $b2csMap[$rateKey]['taxableValue'] = round($b2csMap[$rateKey]['taxableValue'] + ($taxable * $sign), 2);
                $b2csMap[$rateKey]['cgst'] = round($b2csMap[$rateKey]['cgst'] + ($cgst * $sign), 2);
                $b2csMap[$rateKey]['sgst'] = round($b2csMap[$rateKey]['sgst'] + ($sgst * $sign), 2);
                $b2csMap[$rateKey]['igst'] = round($b2csMap[$rateKey]['igst'] + ($igst * $sign), 2);
                $b2csMap[$rateKey]['totalValue'] = round($b2csMap[$rateKey]['totalValue'] + ($grand * $sign), 2);
                $b2csMap[$rateKey]['docCount']++;
            }

            foreach ($itemsByInv[(string)$d['id']] ?? [] as $it) {
                $hsn = (string)($it['hsn_code'] ?: '33074100');
                $uqc = strtoupper((string)($it['unit_label'] ?: 'OUTER'));
                $hk = $hsn . '|' . $uqc . '|' . number_format((float)$it['gst_pct'], 2);
                if (!isset($hsnMap[$hk])) {
                    $hsnMap[$hk] = [
                        'hsnCode' => $hsn,
                        'description' => 'Agarbatti / Dhoop & Puja Preparations',
                        'uqc' => $uqc,
                        'totalQty' => 0,
                        'totalValue' => 0.0,
                        'taxableValue' => 0.0,
                        'totalTax' => 0.0,
                        'gstPct' => (float)$it['gst_pct'],
                    ];
                }
                $hsnMap[$hk]['totalQty'] += (int)$it['qty'] * (int)$sign;
                $hsnMap[$hk]['totalValue'] = round($hsnMap[$hk]['totalValue'] + ((float)$it['line_total'] * $sign), 2);
                $hsnMap[$hk]['taxableValue'] = round($hsnMap[$hk]['taxableValue'] + ((float)$it['taxable_value'] * $sign), 2);
                $hsnMap[$hk]['totalTax'] = round($hsnMap[$hk]['totalTax'] + ((float)$it['tax_amount'] * $sign), 2);
            }
        }

        json_response(200, [
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'b2b' => $b2b,
            'b2cs' => array_values($b2csMap),
            'cdnr' => $cdnr,
            'hsn' => array_values($hsnMap),
            'docsSummary' => [
                'totalDocuments' => count($docs),
                'cancelledDocuments' => $cancelledCount,
                'activeTaxInvoices' => count(array_filter($docs, static fn($d) => $d['doc_type'] === 'TAX_INVOICE' && $d['status'] !== 'Cancelled')),
                'activeCreditNotes' => count($cdnr),
            ],
        ]);
    }

    // PATCH /api/accounting/settings (Super Admin / Chairman / Accountant updates Company GSTIN, Bank/UPI, Prefixes)
    if ($method === 'PATCH' && $route === '/accounting/settings') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'accountant', 'marketing_coordinator']);
        ensure_billing_settings($pdo);

        $body = read_json_body();
        $companyName = trim((string)($body['companyName'] ?? '')) ?: 'AI Enterprises — Bliss Premium Agarbatti';
        $gstin = trim((string)($body['gstin'] ?? ''));
        $address = trim((string)($body['address'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $stateName = trim((string)($body['stateName'] ?? 'Maharashtra')) ?: 'Maharashtra';
        $bankName = trim((string)($body['bankName'] ?? ''));
        $accountNumber = trim((string)($body['accountNumber'] ?? ''));
        $ifscCode = trim((string)($body['ifscCode'] ?? ''));
        $upiId = trim((string)($body['upiId'] ?? ''));
        $invPrefix = trim((string)($body['invoicePrefix'] ?? 'INV-')) ?: 'INV-';
        $b2cInvPrefix = trim((string)($body['b2cInvoicePrefix'] ?? 'AIEB2C')) ?: 'AIEB2C';
        $b2bInvPrefix = trim((string)($body['b2bInvoicePrefix'] ?? 'AIEB2B')) ?: 'AIEB2B';
        $seriesStartDate = trim((string)($body['b2cB2bSeriesStartDate'] ?? NEW_INVOICE_SERIES_START_DATE));
        if (preg_match(DATE_RE, $seriesStartDate) !== 1) {
            $seriesStartDate = NEW_INVOICE_SERIES_START_DATE;
        }
        $estPrefix = trim((string)($body['estimatePrefix'] ?? 'EST-')) ?: 'EST-';
        $dcPrefix = trim((string)($body['challanPrefix'] ?? 'DC-')) ?: 'DC-';
        $cnPrefix = trim((string)($body['creditNotePrefix'] ?? 'CN-')) ?: 'CN-';
        $defaultHsn = trim((string)($body['defaultHsn'] ?? '33074100')) ?: '33074100';
        $defaultGstPct = max(0.0, min(28.0, (float)($body['defaultGstPct'] ?? 5.0)));

        if ($gstin !== '' && !is_valid_gstin($gstin)) {
            json_response(400, ['error' => 'Invalid 15-character Company GSTIN format (e.g., 27ALLPL1666M1ZJ).']);
        }

        ensure_billing_settings($pdo);
        $upd = $pdo->prepare(
            'UPDATE billing_settings
             SET company_name = :cname, gstin = :gstin, address = :addr, phone = :phone, state_name = :state,
                 bank_name = :bname, account_number = :accno, ifsc_code = :ifsc, upi_id = :upi,
                 invoice_prefix = :ipref, b2c_invoice_prefix = :b2cpref, b2b_invoice_prefix = :b2bpref,
                 b2c_b2b_series_start_date = :sstart,
                 estimate_prefix = :epref, challan_prefix = :dpref, credit_note_prefix = :cnpref,
                 default_hsn = :hsn, default_gst_pct = :gstpct
             WHERE id = 1'
        );
        $upd->execute([
            ':cname' => substr($companyName, 0, 191),
            ':gstin' => $gstin !== '' ? strtoupper(substr($gstin, 0, 32)) : null,
            ':addr' => $address !== '' ? $address : null,
            ':phone' => $phone !== '' ? substr($phone, 0, 64) : null,
            ':state' => substr($stateName, 0, 64),
            ':bname' => $bankName !== '' ? substr($bankName, 0, 120) : null,
            ':accno' => $accountNumber !== '' ? substr($accountNumber, 0, 64) : null,
            ':ifsc' => $ifscCode !== '' ? strtoupper(substr($ifscCode, 0, 32)) : null,
            ':upi' => $upiId !== '' ? substr($upiId, 0, 120) : null,
            ':ipref' => substr($invPrefix, 0, 24),
            ':b2cpref' => substr($b2cInvPrefix, 0, 24),
            ':b2bpref' => substr($b2bInvPrefix, 0, 24),
            ':sstart' => $seriesStartDate,
            ':epref' => substr($estPrefix, 0, 24),
            ':dpref' => substr($dcPrefix, 0, 24),
            ':cnpref' => substr($cnPrefix, 0, 24),
            ':hsn' => substr($defaultHsn, 0, 32),
            ':gstpct' => number_format($defaultGstPct, 2, '.', ''),
        ]);
        json_response(200, ['settings' => format_billing_settings(ensure_billing_settings($pdo))]);
    }

    // POST /api/accounting/invoices (Create Bill/Tax Invoice, Estimate, or Delivery Challan — Ex-GST NONE default)
    if ($method === 'POST' && $route === '/accounting/invoices') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'owner', 'marketing_coordinator']);
        ensure_billing_settings($pdo);

        $body = read_json_body();
        $idempotencyKey = isset($body['idempotencyKey']) && is_string($body['idempotencyKey'])
            ? substr(trim($body['idempotencyKey']), 0, 100)
            : null;
        if ($idempotencyKey === '') {
            $idempotencyKey = null;
        }
        if ($idempotencyKey !== null) {
            try {
                $idemStmt = $pdo->prepare('SELECT id, doc_number FROM invoices WHERE idempotency_key = :k LIMIT 1');
                $idemStmt->execute([':k' => $idempotencyKey]);
                $existingInv = $idemStmt->fetch();
                if ($existingInv) {
                    json_response(200, [
                        'id' => (string)$existingInv['id'],
                        'docNumber' => (string)$existingInv['doc_number'],
                        'deduplicated' => true,
                    ]);
                }
            } catch (Throwable $e) {
                // idempotency_key column may not exist on older schemas prior to migration
            }
        }
        $docType = (string)($body['docType'] ?? 'TAX_INVOICE');
        if (!in_array($docType, VALID_DOC_TYPES, true)) {
            json_response(400, ['error' => 'Invalid document type.']);
        }
        $taxMode = (string)($body['taxMode'] ?? 'CGST_SGST_INCLUSIVE');
        if (!in_array($taxMode, VALID_TAX_MODES, true)) {
            json_response(400, ['error' => 'Invalid tax mode.']);
        }
        $accountId = (string)($body['accountId'] ?? '');
        $orderId = isset($body['orderId']) && is_string($body['orderId']) && preg_match(UUID_RE, $body['orderId'])
            ? $body['orderId']
            : null;
        $originalInvoiceId = isset($body['originalInvoiceId']) && is_string($body['originalInvoiceId']) && preg_match(UUID_RE, $body['originalInvoiceId'])
            ? $body['originalInvoiceId']
            : null;
        $docReason = isset($body['reason']) && is_string($body['reason'])
            ? substr(trim($body['reason']), 0, 255)
            : null;
        $convertEstId = isset($body['convertFromEstimateId']) && is_string($body['convertFromEstimateId']) && preg_match(UUID_RE, $body['convertFromEstimateId'])
            ? $body['convertFromEstimateId']
            : null;
        if (!preg_match(UUID_RE, $accountId)) {
            json_response(400, ['error' => 'Valid customer/outlet account is required.']);
        }
        if ($docType === 'CREDIT_NOTE' && ($docReason === null || strlen($docReason) < 3)) {
            json_response(400, ['error' => 'Please specify a reason (e.g., Goods returned / Rate difference) for issuing a Credit Note.']);
        }

        $accStmt = $pdo->prepare('SELECT * FROM accounts WHERE id = :id LIMIT 1');
        $accStmt->execute([':id' => $accountId]);
        $acc = $accStmt->fetch();
        if (!$acc) {
            json_response(404, ['error' => 'Customer account not found.']);
        }

        $settingsPre = ensure_billing_settings($pdo);
        $supplierGstin = trim((string)($settingsPre['gstin'] ?? ''));
        $supplierStateCode = extract_gstin_state_code($supplierGstin);
        $buyerGstin = strtoupper(trim((string)($acc['gstin'] ?? '')));
        $buyerStateCode = ($buyerGstin !== '' && is_valid_gstin($buyerGstin))
            ? extract_gstin_state_code($buyerGstin)
            : ($supplierStateCode ?: '27');

        if ($taxMode !== 'NONE' && $supplierGstin === '') {
            json_response(400, ['error' => 'Company GSTIN is required in Billing Settings before generating a GST Tax Invoice or Credit Note.']);
        }
        if ($buyerStateCode !== $supplierStateCode) {
            if ($taxMode === 'CGST_SGST_INCLUSIVE') {
                $taxMode = 'IGST_INCLUSIVE';
            } elseif ($taxMode === 'CGST_SGST') {
                $taxMode = 'IGST';
            }
        }

        $istTz = new DateTimeZone('Asia/Kolkata');
        $bookedByName = isset($body['bookedByName']) && is_string($body['bookedByName']) && trim($body['bookedByName']) !== ''
            ? substr(trim($body['bookedByName']), 0, 120)
            : null;
        $orderRef = isset($body['orderRef']) && is_string($body['orderRef']) && trim($body['orderRef']) !== ''
            ? substr(trim($body['orderRef']), 0, 64)
            : null;

        if ($orderId !== null) {
            $ordStmt = $pdo->prepare('SELECT o.*, u.full_name AS rep_name, u.role AS rep_role FROM orders o LEFT JOIN users u ON u.id = o.sales_rep_id WHERE o.id = :oid LIMIT 1');
            $ordStmt->execute([':oid' => $orderId]);
            $ordRow = $ordStmt->fetch();
            if ($ordRow) {
                if ((string)($ordRow['approval_status'] ?? 'Approved') !== 'Approved') {
                    json_response(400, ['error' => 'Approval Pending: Sales Manager or Chairman must approve the order rates before generating this bill.']);
                }
                if ($bookedByName === null && !empty($ordRow['rep_name'])) {
                    $bookedByName = format_order_rep_label([
                        'full_name' => $ordRow['rep_name'],
                        'role' => $ordRow['rep_role'] ?? 'sales_rep',
                    ]);
                }
                if ($orderRef === null) {
                    $dtOrd = new DateTimeImmutable((string)$ordRow['created_at'], $istTz);
                    $orderRef = 'ORD-' . $dtOrd->format('dmHi') . '-' . strtoupper(substr($orderId, 0, 4));
                }
            }
        }
        if ($orderRef === null) {
            $nowIst = new DateTimeImmutable('now', $istTz);
            $orderRef = 'REF-' . $nowIst->format('dmHi') . '-' . strtoupper(bin2hex(random_bytes(2)));
        }
        if ($bookedByName === null) {
            $bookedByName = format_public_actor_name($user, 'Direct Office');
        }

        $rawItems = is_array($body['items'] ?? null) ? $body['items'] : [];
        if (count($rawItems) === 0 && $orderId !== null) {
            $oiStmt = $pdo->prepare(
                'SELECT oi.*, p.product_name FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = :oid ORDER BY oi.id ASC'
            );
            $oiStmt->execute([':oid' => $orderId]);
            $settingsNow = ensure_billing_settings($pdo);
            $defHsn = (string)($settingsNow['default_hsn'] ?? '33074100');
            $defGst = $taxMode === 'NONE' ? 0.0 : (float)($settingsNow['default_gst_pct'] ?? 5.0);
            foreach ($oiStmt->fetchAll() as $oi) {
                $rawItems[] = [
                    'productId' => (int)$oi['product_id'],
                    'itemName' => (string)($oi['product_name'] ?: ('SKU #' . $oi['product_id'])),
                    'hsnCode' => $defHsn,
                    'fragrance' => (string)$oi['fragrance'],
                    'qty' => (int)$oi['qty_outers'],
                    'unitLabel' => 'Outer',
                    'rate' => (float)$oi['applied_rate'],
                    'schemeApplied' => $oi['scheme_applied'],
                    'gstPct' => $defGst,
                ];
            }
        }
        if (count($rawItems) === 0) {
            json_response(400, ['error' => 'Add at least one line item before saving document.']);
        }

        $discountAmount = max(0.0, (float)($body['discountAmount'] ?? 0));
        $freightCharge = max(0.0, (float)($body['freightCharge'] ?? 0));
        $totals = calculate_invoice_totals($rawItems, $discountAmount, $freightCharge, $taxMode);

        $rawDate = $body['docDate'] ?? null;
        $docDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $creditDays = max(0, (int)($acc['credit_days'] ?? 15));
        $rawDue = $body['dueDate'] ?? null;
        $istTz = new DateTimeZone('Asia/Kolkata');
        $dueDate = (is_string($rawDue) && preg_match(DATE_RE, $rawDue))
            ? $rawDue
            : (DateTimeImmutable::createFromFormat('Y-m-d', $docDate, $istTz) ?: new DateTimeImmutable('today', $istTz))
                ->modify("+{$creditDays} days")
                ->format('Y-m-d');
        $notes = isset($body['notes']) && is_string($body['notes']) ? substr(trim($body['notes']), 0, 1000) : null;

        $invId = uuidv4();
        $incomingSig = build_invoice_items_signature($totals['items']);
        $pdo->beginTransaction();
        try {
            $setStmt = $pdo->query('SELECT * FROM billing_settings WHERE id = 1 FOR UPDATE');
            $setRow = $setStmt->fetch();

            if ($docType === 'TAX_INVOICE') {
                if ($orderId !== null) {
                    $dupOrdStmt = $pdo->prepare(
                        "SELECT doc_number, doc_date, grand_total
                         FROM invoices
                         WHERE order_id = :oid AND doc_type = 'TAX_INVOICE' AND status != 'Cancelled'
                         LIMIT 1"
                    );
                    $dupOrdStmt->execute([':oid' => $orderId]);
                    $dupOrd = $dupOrdStmt->fetch();
                    if ($dupOrd) {
                        $pdo->rollBack();
                        json_response(409, [
                            'error' => "Duplicate blocked: Tax Invoice {$dupOrd['doc_number']} (Rs." . number_format((float)$dupOrd['grand_total'], 2) . ") is already generated for this order on {$dupOrd['doc_date']}. Refresh to view it.",
                        ]);
                    }
                }

                $candStmt = $pdo->prepare(
                    "SELECT id, doc_number, grand_total
                     FROM invoices
                     WHERE account_id = :aid
                       AND doc_date = :ddate
                       AND doc_type = 'TAX_INVOICE'
                       AND status != 'Cancelled'
                       AND ABS(grand_total - :grand) < 0.01"
                );
                $candStmt->execute([
                    ':aid' => $accountId,
                    ':ddate' => $docDate,
                    ':grand' => number_format($totals['grandTotal'], 2, '.', ''),
                ]);
                $candidates = $candStmt->fetchAll();
                if (count($candidates) > 0) {
                    $itemLookupStmt = $pdo->prepare('SELECT product_id, item_name, fragrance, qty, rate FROM invoice_items WHERE invoice_id = :iid');
                    foreach ($candidates as $cand) {
                        $itemLookupStmt->execute([':iid' => (string)$cand['id']]);
                        $candSig = build_invoice_items_signature($itemLookupStmt->fetchAll());
                        if ($candSig !== '' && $candSig === $incomingSig) {
                            $pdo->rollBack();
                            json_response(409, [
                                'error' => "Duplicate blocked: Tax Invoice {$cand['doc_number']} already exists for {$acc['business_name']} on {$docDate} with the exact same SKUs, quantities, and amount (Rs." . number_format((float)$cand['grand_total'], 2) . ').',
                            ]);
                        }
                    }
                }
            }

            $seriesTarget = resolve_invoice_series_target(
                $docType,
                $docDate,
                $setRow,
                (string)$acc['account_type'],
                $buyerGstin
            );
            $prefix = (string)$seriesTarget['prefix'];
            $seq = (int)$seriesTarget['seq'];
            $seqCol = (string)$seriesTarget['seqCol'];
            $docNumber = (string)$seriesTarget['docNumber'];

            $dupDocStmt = $pdo->prepare('SELECT COUNT(*) FROM invoices WHERE doc_number = :dn');
            while (true) {
                $dupDocStmt->execute([':dn' => $docNumber]);
                if ((int)$dupDocStmt->fetchColumn() === 0) {
                    break;
                }
                $seq++;
                $docNumber = $prefix . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
            }
            $pdo->prepare("UPDATE billing_settings SET {$seqCol} = :nextSeq WHERE id = 1")
                ->execute([':nextSeq' => $seq + 1]);

            $insInv = $pdo->prepare(
                'INSERT INTO invoices
                 (id, idempotency_key, doc_type, doc_number, doc_date, due_date, order_id, order_ref, original_invoice_id, account_id, party_name, party_gstin, supplier_gstin, buyer_state_code, party_phone, party_address, party_zone, party_tier, booked_by_name, tax_mode, subtotal, discount_amount, freight_charge, taxable_amount, cgst_amount, sgst_amount, igst_amount, round_off, grand_total, status, reason, notes, created_by)
                 VALUES
                 (:id, :idem, :dtype, :dnum, :ddate, :due, :oid, :oref, :orig_iid, :aid, :pname, :pgstin, :sgstin, :bstate, :pphone, :paddr, :pzone, :ptier, :bby, :tmode, :sub, :disc, :frt, :taxable, :cgst, :sgst, :igst, :rnd, :grand, "Issued", :reason, :notes, :uid)'
            );
            $insInv->execute([
                ':id' => $invId,
                ':idem' => $idempotencyKey,
                ':dtype' => $docType,
                ':dnum' => $docNumber,
                ':ddate' => $docDate,
                ':due' => $docType === 'TAX_INVOICE' ? $dueDate : null,
                ':oid' => $orderId,
                ':oref' => $orderRef,
                ':orig_iid' => $docType === 'CREDIT_NOTE' ? $originalInvoiceId : null,
                ':aid' => $accountId,
                ':pname' => (string)$acc['business_name'],
                ':pgstin' => $buyerGstin !== '' ? $buyerGstin : null,
                ':sgstin' => $supplierGstin !== '' ? $supplierGstin : null,
                ':bstate' => $buyerStateCode,
                ':pphone' => (string)$acc['phone'],
                ':paddr' => $acc['address'] !== null ? (string)$acc['address'] : null,
                ':pzone' => (string)$acc['zone'],
                ':ptier' => (string)$acc['account_type'],
                ':bby' => $bookedByName,
                ':tmode' => $taxMode,
                ':sub' => number_format($totals['subtotal'], 2, '.', ''),
                ':disc' => number_format($totals['discountAmount'], 2, '.', ''),
                ':frt' => number_format($totals['freightCharge'], 2, '.', ''),
                ':taxable' => number_format($totals['taxableAmount'], 2, '.', ''),
                ':cgst' => number_format($totals['cgstAmount'], 2, '.', ''),
                ':sgst' => number_format($totals['sgstAmount'], 2, '.', ''),
                ':igst' => number_format($totals['igstAmount'], 2, '.', ''),
                ':rnd' => number_format($totals['roundOff'], 2, '.', ''),
                ':grand' => number_format($totals['grandTotal'], 2, '.', ''),
                ':reason' => $docReason !== '' ? $docReason : null,
                ':notes' => $notes !== '' ? $notes : null,
                ':uid' => $user['id'],
            ]);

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
                    ':frag' => substr($it['fragrance'], 0, 191),
                    ':qty' => $it['qty'],
                    ':unit' => substr($it['unitLabel'], 0, 32),
                    ':rate' => number_format($it['rate'], 2, '.', ''),
                    ':scheme' => $it['schemeApplied'] !== null ? substr($it['schemeApplied'], 0, 191) : null,
                    ':gst' => number_format($it['gstPct'], 2, '.', ''),
                    ':tval' => number_format($it['taxableValue'], 2, '.', ''),
                    ':tamt' => number_format($it['taxAmount'], 2, '.', ''),
                    ':ltot' => number_format($it['lineTotal'], 2, '.', ''),
                ]);
            }

            if ($convertEstId !== null && $docType === 'TAX_INVOICE') {
                $pdo->prepare("UPDATE invoices SET status = 'Converted' WHERE id = :eid AND doc_type = 'ESTIMATE'")
                    ->execute([':eid' => $convertEstId]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        json_response(201, ['id' => $invId, 'docNumber' => $docNumber]);
    }

    // PATCH /api/accounting/invoices/:id (Cancel invoice/estimate/challan)
    if ($method === 'PATCH' && preg_match('#^/accounting/invoices/([^/]+)$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'owner', 'marketing_coordinator']);
        $invId = $m[1];
        if (!preg_match(UUID_RE, $invId)) {
            json_response(400, ['error' => 'Invalid invoice ID.']);
        }
        $body = read_json_body();
        $status = (string)($body['status'] ?? '');
        if (!in_array($status, ['Issued', 'Cancelled'], true)) {
            json_response(400, ['error' => 'Status must be Issued or Cancelled.']);
        }
        $upd = $pdo->prepare('UPDATE invoices SET status = :st WHERE id = :id');
        $upd->execute([':st' => $status, ':id' => $invId]);
        if ($upd->rowCount() === 0) {
            json_response(404, ['error' => 'Document not found.']);
        }
        json_response(200, ['ok' => true, 'id' => $invId, 'status' => $status]);
    }

    // POST /api/accounting/payments (Record Payment / Credit Note / Opening Balance)
    if ($method === 'POST' && $route === '/accounting/payments') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'accountant', 'marketing_coordinator']);

        $body = read_json_body();
        $accountId = (string)($body['accountId'] ?? '');
        $entryType = (string)($body['entryType'] ?? 'PAYMENT');
        $paymentMode = (string)($body['paymentMode'] ?? 'Cash');
        $amount = round((float)($body['amount'] ?? 0), 2);
        $rawDate = $body['paymentDate'] ?? null;
        $payDate = (is_string($rawDate) && preg_match(DATE_RE, $rawDate)) ? $rawDate : today_ist();
        $invoiceId = isset($body['invoiceId']) && is_string($body['invoiceId']) && preg_match(UUID_RE, $body['invoiceId'])
            ? $body['invoiceId']
            : null;
        $referenceNo = isset($body['referenceNo']) && is_string($body['referenceNo']) ? substr(trim($body['referenceNo']), 0, 128) : null;
        $notes = isset($body['notes']) && is_string($body['notes']) ? substr(trim($body['notes']), 0, 500) : null;
        $proofUrl = validate_photo_url($body['proofDataUrl'] ?? null, 'upi_proof');

        if (!preg_match(UUID_RE, $accountId) || $amount <= 0) {
            json_response(400, ['error' => 'Valid customer and positive amount are required.']);
        }
        if (!in_array($entryType, VALID_PAYMENT_ENTRY_TYPES, true) || !in_array($paymentMode, VALID_PAYMENT_MODES, true)) {
            json_response(400, ['error' => 'Invalid payment entry type or mode.']);
        }

        $ins = $pdo->prepare(
            'INSERT INTO party_payments
             (payment_date, account_id, invoice_id, entry_type, payment_mode, amount, reference_no, proof_url, notes, verification_status, collected_by, verified_by)
             VALUES (:pdate, :aid, :iid, :etype, :pmode, :amt, :ref, :proof, :notes, "Verified", :uid, :vid)'
        );
        $ins->execute([
            ':pdate' => $payDate,
            ':aid' => $accountId,
            ':iid' => $invoiceId,
            ':etype' => $entryType,
            ':pmode' => $paymentMode,
            ':amt' => number_format($amount, 2, '.', ''),
            ':ref' => $referenceNo !== '' ? $referenceNo : null,
            ':proof' => $proofUrl,
            ':notes' => $notes !== '' ? $notes : null,
            ':uid' => $user['id'],
            ':vid' => $user['id'],
        ]);
        json_response(201, ['id' => (int)$pdo->lastInsertId()]);
    }

    // PATCH /api/accounting/payments/:id/verify (Accountant / Super Admin / Coordinator / Chairman verifies Delivery Cash/UPI collection)
    if ($method === 'PATCH' && preg_match('#^/accounting/payments/(\d+)/verify$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'marketing_coordinator', 'owner']);
        $payId = (int)$m[1];
        $body = read_json_body();
        $action = (string)($body['action'] ?? 'verify');
        $newStatus = $action === 'reject' ? 'Rejected' : 'Verified';

        $upd = $pdo->prepare('UPDATE party_payments SET verification_status = :st, verified_by = :vid WHERE id = :id');
        $upd->execute([':st' => $newStatus, ':vid' => $user['id'], ':id' => $payId]);
        if ($upd->rowCount() === 0) {
            json_response(404, ['error' => 'Payment entry not found.']);
        }
        json_response(200, ['id' => $payId, 'verificationStatus' => $newStatus]);
    }

    // POST /api/accounting/payments/verify-batch (1-tap Driver/Rep Cash Handover verification)
    if ($method === 'POST' && $route === '/accounting/payments/verify-batch') {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'accountant', 'marketing_coordinator', 'owner']);

        $body = read_json_body();
        $rawIds = is_array($body['paymentIds'] ?? null) ? $body['paymentIds'] : [];
        $ids = array_values(array_unique(array_filter(array_map('intval', $rawIds), static fn(int $id): bool => $id > 0)));
        if (count($ids) === 0 || count($ids) > 100) {
            json_response(400, ['error' => 'Provide between 1 and 100 valid payment IDs to verify.']);
        }
        $action = (string)($body['action'] ?? 'verify');
        $newStatus = $action === 'reject' ? 'Rejected' : 'Verified';

        $ph = implode(',', array_fill(0, count($ids), '?'));
        $sql = "UPDATE party_payments SET verification_status = ?, verified_by = ? WHERE id IN ($ph) AND verification_status = 'Pending Verification'";
        $stmt = $pdo->prepare($sql);
        $stmt->execute(array_merge([$newStatus, $user['id']], $ids));

        json_response(200, [
            'ok' => true,
            'updatedCount' => $stmt->rowCount(),
            'verificationStatus' => $newStatus,
        ]);
    }

    // PATCH /api/accounting/accounts/:id/credit (Set shop GSTIN, credit limit, credit days)
    if ($method === 'PATCH' && preg_match('#^/accounting/accounts/([^/]+)/credit$#', $route, $m)) {
        $user = require_auth($pdo);
        require_roles($user, ['superadmin', 'owner', 'accountant', 'marketing_coordinator']);
        $accId = $m[1];
        if (!preg_match(UUID_RE, $accId)) {
            json_response(400, ['error' => 'Invalid shop ID.']);
        }
        $body = read_json_body();
        $gstin = strtoupper(trim((string)($body['gstin'] ?? '')));
        if ($gstin !== '' && !is_valid_gstin($gstin)) {
            json_response(400, ['error' => 'Invalid 15-character GSTIN format (e.g., 27ALLPL1666M1ZJ).']);
        }
        $creditLimit = ($body['creditLimit'] !== null && $body['creditLimit'] !== '')
            ? max(0.0, (float)$body['creditLimit'])
            : null;
        $creditDays = max(0, min(365, (int)($body['creditDays'] ?? 15)));

        $upd = $pdo->prepare('UPDATE accounts SET gstin = :gstin, credit_limit = :climit, credit_days = :cdays WHERE id = :id');
        $upd->execute([
            ':gstin' => $gstin !== '' ? strtoupper(substr($gstin, 0, 32)) : null,
            ':climit' => $creditLimit !== null ? number_format($creditLimit, 2, '.', '') : null,
            ':cdays' => $creditDays,
            ':id' => $accId,
        ]);
        if ($upd->rowCount() === 0) {
            json_response(404, ['error' => 'Customer account not found.']);
        }
        json_response(200, ['ok' => true]);
    }

    return false;
}
