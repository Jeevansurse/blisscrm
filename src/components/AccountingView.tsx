import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  X,
  XCircle,
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import { apiRequest } from '../lib/api';
import {
  AccountingOverviewPayload,
  BillableOrderSummary,
  BootstrapPayload,
  DocType,
  InvoiceRecord,
  PartyLedgerRow,
  PartyPaymentRecord,
  TaxMode,
  UserRole,
} from '../types';
import {
  calculateInvoiceTotals,
  calculateSankrantiOffer,
  InvoiceLineInput,
  maskSuperadminDisplay,
  resolveOrderSankrantiEnabled,
} from '../utils/crmLogic';
import { compressStorefrontPhoto } from '../utils/imageCompress';
import { isValidNumericDraft, NumInput } from './NumInput';
import { PaginationBar } from './PaginationBar';
import { DateRangeBar } from './DateRangeBar';
import { amountInWordsINR, DateRangePreset, formatINR, resolveDateRange } from '../utils/istDate';
import { fetchImageAsDataUrl, printInvoiceViaIframe } from '../utils/printInvoice';
import companyLogoUrl from '../assets/company-logo.png';
import upiQrUrl from '../assets/upi-qr.jpg';
import { EditableOrderTarget, OrderRateApprovalModal } from './OrderRateApprovalModal';

interface AccountingViewProps {
  bootstrapData: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  getToken: () => string | null;
  onRefreshBootstrap?: () => Promise<void>;
}

const DOC_TYPE_LABELS: Record<DocType, string> = {
  TAX_INVOICE: 'Tax Invoice',
  ESTIMATE: 'Estimate / Quote',
  CHALLAN: 'Delivery Challan',
  CREDIT_NOTE: 'Credit Note',
};

export const AccountingView: React.FC<AccountingViewProps> = ({
  bootstrapData,
  activeRole,
  actualRole,
  getToken,
  onRefreshBootstrap,
}) => {
  const [subTab, setSubTab] = useState<'bills' | 'ledger' | 'settings'>('bills');
  const [overview, setOverview] = useState<AccountingOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showUnbilledDeliveredOnly, setShowUnbilledDeliveredOnly] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [inspectProofUrl, setInspectProofUrl] = useState<string | null>(null);
  const [cashDetailModal, setCashDetailModal] = useState<{
    title: string;
    subtitle: string;
    rows: PartyPaymentRecord[];
  } | null>(null);
  const [editingOrderTarget, setEditingOrderTarget] = useState<EditableOrderTarget | null>(null);
  const [approvingOrderId, setApprovingOrderId] = useState<string | null>(null);

  const [rangePreset, setRangePreset] = useState<DateRangePreset>('today');
  const [rangeMonthStr, setRangeMonthStr] = useState<string>(() => bootstrapData.dateIST.slice(0, 7));
  const [rangeCustomFrom, setRangeCustomFrom] = useState<string>(() => bootstrapData.dateIST);
  const [rangeCustomTo, setRangeCustomTo] = useState<string>(() => bootstrapData.dateIST);
  const activeRange = useMemo(
    () =>
      resolveDateRange(
        rangePreset,
        bootstrapData.dateIST,
        rangeMonthStr,
        rangeCustomFrom,
        rangeCustomTo
      ),
    [rangePreset, bootstrapData.dateIST, rangeMonthStr, rangeCustomFrom, rangeCustomTo]
  );

  const [docTypeFilter, setDocTypeFilter] = useState<'ALL' | DocType>('ALL');
  const [docSegmentFilter, setDocSegmentFilter] = useState<'ALL' | 'B2C' | 'B2B'>('ALL');
  const [docPaymentFilter, setDocPaymentFilter] = useState<'ALL' | 'Cash' | 'Online' | 'Unpaid'>('ALL');
  const [docSort, setDocSort] = useState<'newest' | 'oldest' | 'amount_desc' | 'amount_asc' | 'doc_no'>('newest');
  const [docSearch, setDocSearch] = useState('');
  const [docPage, setDocPage] = useState(1);
  const isSuperAdminView = actualRole === 'superadmin' && activeRole === 'superadmin';
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);

  // Invoice/Estimate/Challan Draft Modal
  const [draftModal, setDraftModal] = useState<{
    idempotencyKey: string;
    docType: DocType;
    taxMode: TaxMode;
    accountId: string;
    orderId: string | null;
    originalInvoiceId?: string | null;
    reason?: string;
    orderRef?: string | null;
    bookedByName?: string | null;
    convertFromEstimateId: string | null;
    docDate: string;
    dueDate: string;
    discountAmount: number;
    freightCharge: number;
    notes: string;
    items: InvoiceLineInput[];
  } | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);

  // Printable A4 Preview Modal & Embedded Base64 Print Assets
  const [printDoc, setPrintDoc] = useState<InvoiceRecord | null>(null);
  const logoDataUrlRef = useRef<string | null>(null);
  const qrDataUrlRef = useRef<string | null>(null);

  useEffect(() => {
    fetchImageAsDataUrl(companyLogoUrl).then((d) => {
      logoDataUrlRef.current = d;
    });
    fetchImageAsDataUrl(upiQrUrl).then((d) => {
      qrDataUrlRef.current = d;
    });
  }, []);

  const handleDirectPrintBill = (inv: InvoiceRecord) => {
    void printInvoiceViaIframe(inv, overview?.settings, {
      logoUrl: logoDataUrlRef.current,
      qrUrl: qrDataUrlRef.current,
    });
  };

  const openPreviewBill = (inv: InvoiceRecord) => {
    setPrintDoc(inv);
  };

  // Payment / Credit Note Modal
  const [payModal, setPayModal] = useState<{
    accountId: string;
    partyName: string;
    entryType: 'PAYMENT' | 'CREDIT_NOTE' | 'OPENING_DUE';
    paymentMode: 'Cash' | 'UPI' | 'NEFT/IMPS' | 'Cheque' | 'Credit Note' | 'Adjustment';
    amount: string;
    paymentDate: string;
    referenceNo: string;
    notes: string;
    proofDataUrl?: string;
    proofKB?: number;
  } | null>(null);
  const [compressingPayProof, setCompressingPayProof] = useState(false);
  const [savingPay, setSavingPay] = useState(false);

  // Credit Limit / GSTIN Modal
  const [creditModal, setCreditModal] = useState<{
    accountId: string;
    businessName: string;
    gstin: string;
    creditLimit: string;
    creditDays: string;
  } | null>(null);
  const [savingCredit, setSavingCredit] = useState(false);

  // Company Settings Draft
  const [settingsDraft, setSettingsDraft] = useState<AccountingOverviewPayload['settings'] | null>(
    null
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [exportingExcel, setExportingExcel] = useState<'gst' | 'ledger' | null>(null);

  const isReadOnlyMonitor =
    actualRole === 'admin' || activeRole === 'admin';
  const canEditAccounting =
    !isReadOnlyMonitor &&
    (activeRole === 'owner' ||
      activeRole === 'superadmin' ||
      activeRole === 'accountant' ||
      activeRole === 'marketing_coordinator');
  const canManageInvoices =
    activeRole === 'owner' ||
    activeRole === 'superadmin' ||
    activeRole === 'accountant' ||
    activeRole === 'marketing_coordinator';
  const canVerifyPayments =
    activeRole === 'owner' ||
    activeRole === 'superadmin' ||
    activeRole === 'accountant' ||
    activeRole === 'marketing_coordinator';

  const fetchOverview = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        dateFrom: activeRange.dateFrom,
        dateTo: activeRange.dateTo,
      });
      const res = await apiRequest<AccountingOverviewPayload>(
        `/api/accounting/overview?${qs.toString()}`,
        token
      );
      setOverview(res);
      setSettingsDraft(res.settings);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load Accounting & Billing data.');
    } finally {
      setLoading(false);
    }
  }, [getToken, activeRange.dateFrom, activeRange.dateTo]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const callAccounting = async <T,>(path: string, method: string, body?: any): Promise<T> => {
    const token = getToken();
    if (!token) throw new Error('Please sign in again.');
    const res = await apiRequest<T>(path, token, {
      method,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    await fetchOverview();
    return res;
  };

  const buildOrderRefFromDate = (orderDate: string, orderId: string) => {
    const clean = orderDate.replace(/[^0-9]/g, '');
    const ddmmyy = clean.length >= 8 ? `${clean.slice(6, 8)}${clean.slice(4, 6)}` : 'ORD';
    return `REF-${ddmmyy}-${orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001'}`;
  };

  const openOrderOverrideForInvoice = (inv: InvoiceRecord) => {
    if (!inv.orderId) return;
    const ord = billableOrders.find((b) => b.orderId === inv.orderId);
    if (!ord) return;
    setEditingOrderTarget({
      orderId: ord.orderId,
      orderDate: ord.orderDate,
      accountName: ord.accountName,
      accountZone: ord.accountZone,
      accountType: ord.accountType,
      repName: ord.repName,
      dispatchStatus: ord.dispatchStatus,
      approvalStatus: ord.approvalStatus,
      remarks: ord.remarks || '',
      originalTotalAmount: ord.originalTotalAmount ?? ord.totalAmount,
      currentTotalAmount: ord.totalAmount,
      alreadyCollectedAmount: ord.collectedAmount ?? 0,
      rateChangeReason: ord.rateChangeReason || '',
      invoiceNumber: inv.docNumber,
      items: ord.items.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        fragrance: it.fragrance,
        qtyOuters: it.qtyOuters,
        appliedRate: Number(it.appliedRate),
        schemeApplied: it.schemeApplied,
      })),
    });
  };

  const makeDocIdempotencyKey = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const openOrderToDocument = (ord: BillableOrderSummary, docType: DocType) => {
    const settings = overview?.settings;
    setErrorMsg(null);
    // Default Tax Invoices to 5% GST Included (CGST 2.5% + SGST 2.5% within order total)
    const taxMode: TaxMode = docType === 'TAX_INVOICE' ? 'CGST_SGST_INCLUSIVE' : 'NONE';
    const defHsn = settings?.defaultHsn || '33074100';
    const defGst = taxMode === 'NONE' ? 0 : settings?.defaultGstPct ?? 5;
    const sk = calculateSankrantiOffer(
      ord.accountType,
      ord.orderDate,
      ord.items,
      resolveOrderSankrantiEnabled(ord.applySankrantiOffer, bootstrapData.sankrantiOfferEnabled !== false)
    );
    setDraftModal({
      idempotencyKey: makeDocIdempotencyKey(),
      docType,
      taxMode,
      accountId: ord.accountId,
      orderId: ord.orderId,
      orderRef: buildOrderRefFromDate(ord.orderDate, ord.orderId),
      bookedByName: ord.repName,
      convertFromEstimateId: null,
      docDate: overview?.dateIST || bootstrapData.dateIST,
      dueDate: '',
      discountAmount: 0,
      freightCharge: 0,
      notes: sk.summaryLabel || '',
      items: ord.items.map((it) => ({
        productId: it.productId,
        itemName: it.productName,
        hsnCode: defHsn,
        fragrance: it.fragrance,
        qty: it.qtyOuters,
        unitLabel: 'Outer',
        rate: it.appliedRate,
        schemeApplied: it.schemeApplied,
        gstPct: defGst,
      })),
    });
  };

  const openCustomDocument = (docType: DocType) => {
    const settings = overview?.settings;
    setErrorMsg(null);
    const taxMode: TaxMode = docType === 'TAX_INVOICE' ? 'CGST_SGST_INCLUSIVE' : 'NONE';
    const defGst = taxMode === 'NONE' ? 0 : settings?.defaultGstPct ?? 5;
    const firstAcc = overview?.partyLedgers[0] || bootstrapData.accounts[0];
    const firstProd = bootstrapData.products[0];
    const nowTag = String(Date.now()).slice(-4);
    setDraftModal({
      idempotencyKey: makeDocIdempotencyKey(),
      docType,
      taxMode,
      accountId:
        firstAcc && 'accountId' in firstAcc
          ? firstAcc.accountId
          : firstAcc
          ? firstAcc.id
          : '',
      orderId: null,
      orderRef: `DIR-${nowTag}`,
      bookedByName: maskSuperadminDisplay(bootstrapData.currentUser.fullName, activeRole),
      convertFromEstimateId: null,
      docDate: overview?.dateIST || bootstrapData.dateIST,
      dueDate: '',
      discountAmount: 0,
      freightCharge: 0,
      notes: '',
      items: [
        {
          productId: firstProd?.id ?? null,
          itemName: firstProd?.productName || 'Zipper 115g',
          hsnCode: settings?.defaultHsn || '33074100',
          fragrance: firstProd?.fragrances?.[0] || 'Standard',
          qty: 1,
          unitLabel: 'Outer',
          rate: Number(firstProd?.mrp || 0),
          schemeApplied: firstProd?.schemeLabel || 'Standard',
          gstPct: defGst,
        },
      ],
    });
  };

  const openConvertEstimate = (est: InvoiceRecord) => {
    const settings = overview?.settings;
    setErrorMsg(null);
    const taxMode: TaxMode =
      est.taxMode && est.taxMode !== 'NONE' ? est.taxMode : 'CGST_SGST_INCLUSIVE';
    const defGst = settings?.defaultGstPct ?? 5;
    setDraftModal({
      idempotencyKey: makeDocIdempotencyKey(),
      docType: 'TAX_INVOICE',
      taxMode,
      accountId: est.accountId,
      orderId: est.orderId,
      originalInvoiceId: null,
      reason: '',
      orderRef: est.orderRef || null,
      bookedByName: est.bookedByName || null,
      convertFromEstimateId: est.id,
      docDate: overview?.dateIST || bootstrapData.dateIST,
      dueDate: '',
      discountAmount: est.discountAmount,
      freightCharge: est.freightCharge,
      notes: est.notes || `Converted from ${est.docNumber}`,
      items: est.items.map((it) => ({
        productId: it.productId,
        itemName: it.itemName,
        hsnCode: it.hsnCode || settings?.defaultHsn || '33074100',
        fragrance: it.fragrance,
        qty: it.qty,
        unitLabel: it.unitLabel || 'Outer',
        rate: it.rate,
        schemeApplied: it.schemeApplied,
        gstPct: it.gstPct > 0 ? it.gstPct : defGst,
      })),
    });
  };

  const openCreditNoteFromInvoice = (inv: InvoiceRecord) => {
    setErrorMsg(null);
    setDraftModal({
      idempotencyKey: makeDocIdempotencyKey(),
      docType: 'CREDIT_NOTE',
      taxMode: inv.taxMode,
      accountId: inv.accountId,
      orderId: inv.orderId,
      originalInvoiceId: inv.id,
      reason: `Sales Return / Credit against ${inv.docNumber}`,
      orderRef: inv.orderRef || inv.docNumber,
      bookedByName: inv.bookedByName || bootstrapData.currentUser.fullName,
      convertFromEstimateId: null,
      docDate: overview?.dateIST || bootstrapData.dateIST,
      dueDate: '',
      discountAmount: 0,
      freightCharge: 0,
      notes: `Credit Note against ${inv.docNumber}`,
      items: inv.items.map((it) => ({
        productId: it.productId,
        itemName: it.itemName,
        hsnCode: it.hsnCode || '33074100',
        fragrance: it.fragrance,
        qty: it.qty,
        unitLabel: it.unitLabel || 'Outer',
        rate: it.rate,
        schemeApplied: it.schemeApplied,
        gstPct: inv.taxMode === 'NONE' ? 0 : it.gstPct || 5,
      })),
    });
  };

  const draftTotals = useMemo(() => {
    if (!draftModal) return null;
    return calculateInvoiceTotals(
      draftModal.items,
      draftModal.discountAmount,
      draftModal.freightCharge,
      draftModal.taxMode
    );
  }, [draftModal]);

  const invoices = overview?.invoices || [];
  const payments = overview?.payments || [];
  const partyLedgers = overview?.partyLedgers || [];
  const billableOrders = overview?.billableOrders || [];

  const totalOutstanding = useMemo(
    () => partyLedgers.reduce((s, r) => s + (r.balanceDue > 0 ? r.balanceDue : 0), 0),
    [partyLedgers]
  );
  const todayDateStr = overview?.dateIST || bootstrapData.dateIST;
  const [verifyingCollector, setVerifyingCollector] = useState<string | null>(null);
  const [copiedHandover, setCopiedHandover] = useState(false);

  const rangeCashVerified = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.paymentDate >= activeRange.dateFrom &&
            p.paymentDate <= activeRange.dateTo &&
            p.entryType === 'PAYMENT' &&
            p.verificationStatus === 'Verified' &&
            p.paymentMode === 'Cash'
        )
        .reduce((s, p) => s + p.amount, 0),
    [payments, activeRange.dateFrom, activeRange.dateTo]
  );
  const rangeUpiVerified = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.paymentDate >= activeRange.dateFrom &&
            p.paymentDate <= activeRange.dateTo &&
            p.entryType === 'PAYMENT' &&
            p.verificationStatus === 'Verified' &&
            p.paymentMode === 'UPI'
        )
        .reduce((s, p) => s + p.amount, 0),
    [payments, activeRange.dateFrom, activeRange.dateTo]
  );
  const todayCashVerified = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.paymentDate === todayDateStr &&
            p.entryType === 'PAYMENT' &&
            p.verificationStatus === 'Verified' &&
            p.paymentMode === 'Cash'
        )
        .reduce((s, p) => s + p.amount, 0),
    [payments, todayDateStr]
  );
  const todayUpiVerified = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.paymentDate === todayDateStr &&
            p.entryType === 'PAYMENT' &&
            p.verificationStatus === 'Verified' &&
            p.paymentMode === 'UPI'
        )
        .reduce((s, p) => s + p.amount, 0),
    [payments, todayDateStr]
  );
  const todayCollections = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.paymentDate === todayDateStr &&
            p.entryType === 'PAYMENT' &&
            p.verificationStatus === 'Verified'
        )
        .reduce((s, p) => s + p.amount, 0),
    [payments, todayDateStr]
  );
  const pendingVerificationPayments = useMemo(
    () => payments.filter((p) => p.verificationStatus === 'Pending Verification'),
    [payments]
  );
  const pendingCashPayments = useMemo(
    () => pendingVerificationPayments.filter((p) => p.paymentMode === 'Cash'),
    [pendingVerificationPayments]
  );
  const pendingUpiPayments = useMemo(
    () => pendingVerificationPayments.filter((p) => p.paymentMode === 'UPI'),
    [pendingVerificationPayments]
  );
  const pendingCashTotal = useMemo(
    () => pendingCashPayments.reduce((s, p) => s + p.amount, 0),
    [pendingCashPayments]
  );
  const pendingUpiTotal = useMemo(
    () => pendingUpiPayments.reduce((s, p) => s + p.amount, 0),
    [pendingUpiPayments]
  );
  const filteredPayments = useMemo(
    () =>
      payments.filter((p) => {
        const inDateRange =
          p.paymentDate >= activeRange.dateFrom && p.paymentDate <= activeRange.dateTo;
        if (inDateRange) return true;
        if (rangePreset === 'today' && p.verificationStatus === 'Pending Verification') return true;
        return false;
      }),
    [payments, activeRange.dateFrom, activeRange.dateTo, rangePreset]
  );

  const collectorHandover = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        cashVerified: number;
        cashPending: number;
        upiVerified: number;
        upiPending: number;
        chequeTotal: number;
        pendingCashIds: number[];
        rows: PartyPaymentRecord[];
      }
    >();
    for (const p of filteredPayments) {
      if (p.entryType !== 'PAYMENT' || p.verificationStatus === 'Rejected') continue;
      const name = p.collectedByName || 'Staff';
      const row = map.get(name) || {
        name,
        cashVerified: 0,
        cashPending: 0,
        upiVerified: 0,
        upiPending: 0,
        chequeTotal: 0,
        pendingCashIds: [],
        rows: [],
      };
      row.rows.push(p);
      if (p.paymentMode === 'Cash') {
        if (p.verificationStatus === 'Verified') row.cashVerified += p.amount;
        else if (p.verificationStatus === 'Pending Verification') {
          row.cashPending += p.amount;
          row.pendingCashIds.push(p.id);
        }
      } else if (p.paymentMode === 'UPI') {
        if (p.verificationStatus === 'Verified') row.upiVerified += p.amount;
        else if (p.verificationStatus === 'Pending Verification') row.upiPending += p.amount;
      } else {
        row.chequeTotal += p.amount;
      }
      map.set(name, row);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.cashPending - a.cashPending ||
        b.cashVerified + b.upiVerified - (a.cashVerified + a.upiVerified)
    );
  }, [filteredPayments]);
  const pendingVerificationTotal = useMemo(
    () => pendingVerificationPayments.reduce((s, p) => s + p.amount, 0),
    [pendingVerificationPayments]
  );
  const pendingApprovalOrders = useMemo(
    () => billableOrders.filter((o) => o.approvalStatus === 'Pending Approval'),
    [billableOrders]
  );
  const canEditOrderRates =
    (activeRole === 'owner' || !isReadOnlyMonitor) &&
    ['superadmin', 'accountant', 'sales_manager', 'marketing_coordinator', 'owner'].includes(
      activeRole
    );
  const canSuperOverrideDelivered =
    !isReadOnlyMonitor &&
    ['superadmin', 'marketing_coordinator'].includes(actualRole) &&
    ['superadmin', 'marketing_coordinator'].includes(activeRole);
  const overduePartiesCount = useMemo(
    () => partyLedgers.filter((r) => r.isOverdue || r.overCreditLimit).length,
    [partyLedgers]
  );

  const filteredInvoices = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    const list = invoices.filter((inv) => {
      if (docTypeFilter !== 'ALL' && inv.docType !== docTypeFilter) return false;
      const seg =
        inv.segment ||
        (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor' ? 'B2B' : 'B2C');
      if (docSegmentFilter !== 'ALL' && seg !== docSegmentFilter) return false;
      const pCh = inv.paymentChannel || 'Unpaid';
      if (docPaymentFilter !== 'ALL' && pCh !== docPaymentFilter) return false;
      if (q) {
        return (
          inv.docNumber.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q) ||
          inv.partyZone.toLowerCase().includes(q) ||
          (inv.partyGstin || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (docSort === 'oldest') {
        return a.docDate.localeCompare(b.docDate) || a.createdAt.localeCompare(b.createdAt);
      }
      if (docSort === 'amount_desc') return Number(b.grandTotal) - Number(a.grandTotal);
      if (docSort === 'amount_asc') return Number(a.grandTotal) - Number(b.grandTotal);
      if (docSort === 'doc_no') return a.docNumber.localeCompare(b.docNumber);
      return b.docDate.localeCompare(a.docDate) || b.createdAt.localeCompare(a.createdAt);
    });
  }, [invoices, docTypeFilter, docSegmentFilter, docPaymentFilter, docSearch, docSort]);

  const filteredLedgers = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return partyLedgers.filter((r) => {
      if (overdueOnly && !r.isOverdue && !r.overCreditLimit && r.balanceDue <= 0) return false;
      if (q) {
        return (
          r.businessName.toLowerCase().includes(q) ||
          r.zone.toLowerCase().includes(q) ||
          r.phone.toLowerCase().includes(q) ||
          r.gstin.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [partyLedgers, overdueOnly, ledgerSearch]);

  useEffect(() => {
    setDocPage(1);
  }, [docTypeFilter, docSegmentFilter, docPaymentFilter, docSort, docSearch, invoices.length]);

  useEffect(() => {
    setLedgerPage(1);
  }, [overdueOnly, ledgerSearch, partyLedgers.length]);

  useEffect(() => {
    setPaymentPage(1);
  }, [filteredPayments.length, activeRange.dateFrom, activeRange.dateTo]);

  const PAGE_SIZE = 15;
  const paginatedInvoices = useMemo(
    () => filteredInvoices.slice((docPage - 1) * PAGE_SIZE, docPage * PAGE_SIZE),
    [filteredInvoices, docPage]
  );
  const paginatedLedgers = useMemo(
    () => filteredLedgers.slice((ledgerPage - 1) * PAGE_SIZE, ledgerPage * PAGE_SIZE),
    [filteredLedgers, ledgerPage]
  );
  const paginatedPayments = useMemo(
    () => filteredPayments.slice((paymentPage - 1) * PAGE_SIZE, paymentPage * PAGE_SIZE),
    [filteredPayments, paymentPage]
  );

  const todayInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.docDate === todayDateStr &&
          inv.docType === 'TAX_INVOICE' &&
          inv.status !== 'Cancelled'
      ),
    [invoices, todayDateStr]
  );

  const todayInvoicesGrandTotal = useMemo(
    () => todayInvoices.reduce((s, inv) => s + Number(inv.grandTotal || 0), 0),
    [todayInvoices]
  );

  const todayBillableOrders = useMemo(
    () => billableOrders.filter((o) => o.orderDate === todayDateStr),
    [billableOrders, todayDateStr]
  );

  const todayApprovedUnbilledCount = useMemo(
    () =>
      todayBillableOrders.filter((o) => o.approvalStatus === 'Approved' && !o.hasTaxInvoice).length,
    [todayBillableOrders]
  );

  const todayPendingApprovalBillableCount = useMemo(
    () => todayBillableOrders.filter((o) => o.approvalStatus !== 'Approved').length,
    [todayBillableOrders]
  );

  const exportGstr1Xlsx = async () => {
    if (exportingExcel) return;
    const token = getToken();
    if (!token) return;
    setExportingExcel('gst');
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        dateFrom: activeRange.dateFrom,
        dateTo: activeRange.dateTo,
      });
      const res = await apiRequest<{
        dateFrom: string;
        dateTo: string;
        b2b: Array<any>;
        b2cs: Array<any>;
        cdnr: Array<any>;
        hsn: Array<any>;
        docsSummary: {
          totalDocuments: number;
          cancelledDocuments: number;
          activeTaxInvoices: number;
          activeCreditNotes: number;
        };
      }>(`/api/accounting/gstr1?${qs.toString()}`, token);

      const hStyle = { fontWeight: 'bold' as const, backgroundColor: '#f4f4f5', textColor: '#18181b' };
      const b2bSheet: Sheet<File> = {
        sheet: 'B2B',
        stickyRowsCount: 1,
        data: [
          [
            { value: 'Receiver GSTIN', type: String, ...hStyle },
            { value: 'Party Name', type: String, ...hStyle },
            { value: 'Invoice No', type: String, ...hStyle },
            { value: 'Invoice Date', type: String, ...hStyle },
            { value: 'POS State Code', type: String, ...hStyle },
            { value: 'Invoice Value', type: String, ...hStyle },
            { value: 'Taxable Value', type: String, ...hStyle },
            { value: 'CGST', type: String, ...hStyle },
            { value: 'SGST', type: String, ...hStyle },
            { value: 'IGST', type: String, ...hStyle },
          ],
          ...res.b2b.map((r) => [
            { value: r.partyGstin, type: String },
            { value: r.partyName, type: String },
            { value: r.invoiceNumber, type: String },
            { value: r.invoiceDate, type: String },
            { value: r.placeOfSupply, type: String },
            { value: Number(r.invoiceValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.taxableValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.cgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.sgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.igst || 0), type: Number, format: '#,##0.00' },
          ]),
        ],
      };
      const b2csSheet: Sheet<File> = {
        sheet: 'B2CS',
        stickyRowsCount: 1,
        data: [
          [
            { value: 'Place of Supply', type: String, ...hStyle },
            { value: 'GST Rate %', type: String, ...hStyle },
            { value: 'Docs Count', type: String, ...hStyle },
            { value: 'Taxable Value', type: String, ...hStyle },
            { value: 'CGST', type: String, ...hStyle },
            { value: 'SGST', type: String, ...hStyle },
            { value: 'IGST', type: String, ...hStyle },
            { value: 'Total Value', type: String, ...hStyle },
          ],
          ...res.b2cs.map((r) => [
            { value: r.placeOfSupply, type: String },
            { value: Number(r.gstRate || 5), type: Number },
            { value: Number(r.docCount || 0), type: Number },
            { value: Number(r.taxableValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.cgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.sgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.igst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.totalValue || 0), type: Number, format: '#,##0.00' },
          ]),
        ],
      };
      const cdnrSheet: Sheet<File> = {
        sheet: 'CDNR_CreditNotes',
        stickyRowsCount: 1,
        data: [
          [
            { value: 'Note No', type: String, ...hStyle },
            { value: 'Note Date', type: String, ...hStyle },
            { value: 'Party Name', type: String, ...hStyle },
            { value: 'GSTIN', type: String, ...hStyle },
            { value: 'POS', type: String, ...hStyle },
            { value: 'Reason', type: String, ...hStyle },
            { value: 'Taxable Value', type: String, ...hStyle },
            { value: 'CGST', type: String, ...hStyle },
            { value: 'SGST', type: String, ...hStyle },
            { value: 'IGST', type: String, ...hStyle },
            { value: 'Note Value', type: String, ...hStyle },
          ],
          ...res.cdnr.map((r) => [
            { value: r.noteNumber, type: String },
            { value: r.noteDate, type: String },
            { value: r.partyName, type: String },
            { value: r.partyGstin || '', type: String },
            { value: r.placeOfSupply, type: String },
            { value: r.reason || '', type: String },
            { value: Number(r.taxableValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.cgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.sgst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.igst || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.noteValue || 0), type: Number, format: '#,##0.00' },
          ]),
        ],
      };
      const hsnSheet: Sheet<File> = {
        sheet: 'HSN_Summary',
        stickyRowsCount: 1,
        data: [
          [
            { value: 'HSN Code', type: String, ...hStyle },
            { value: 'Description', type: String, ...hStyle },
            { value: 'UQC', type: String, ...hStyle },
            { value: 'Total Qty', type: String, ...hStyle },
            { value: 'Total Value', type: String, ...hStyle },
            { value: 'Taxable Value', type: String, ...hStyle },
            { value: 'Total Tax', type: String, ...hStyle },
            { value: 'GST %', type: String, ...hStyle },
          ],
          ...res.hsn.map((r) => [
            { value: r.hsnCode, type: String },
            { value: r.description, type: String },
            { value: r.uqc, type: String },
            { value: Number(r.totalQty || 0), type: Number },
            { value: Number(r.totalValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.taxableValue || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.totalTax || 0), type: Number, format: '#,##0.00' },
            { value: Number(r.gstPct || 5), type: Number },
          ]),
        ],
      };
      const docsSheet: Sheet<File> = {
        sheet: 'Docs_Summary',
        data: [
          [
            { value: 'Period', type: String, ...hStyle },
            { value: `${res.dateFrom} to ${res.dateTo}`, type: String },
          ],
          [
            { value: 'Active Tax Invoices', type: String, ...hStyle },
            { value: res.docsSummary.activeTaxInvoices, type: Number },
          ],
          [
            { value: 'Active Credit Notes', type: String, ...hStyle },
            { value: res.docsSummary.activeCreditNotes, type: Number },
          ],
          [
            { value: 'Cancelled Documents', type: String, ...hStyle },
            { value: res.docsSummary.cancelledDocuments, type: Number },
          ],
          [
            { value: 'Total Issued Documents', type: String, ...hStyle },
            { value: res.docsSummary.totalDocuments, type: Number },
          ],
        ],
      };

      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile([b2bSheet, b2csSheet, cdnrSheet, hsnSheet, docsSheet]).toFile(
        `bliss-gstr1-${res.dateFrom}-to-${res.dateTo}.xlsx`
      );
      setNotice(`Exported GSTR-1 workbook (${res.dateFrom} to ${res.dateTo}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate GSTR-1 export.');
    } finally {
      setExportingExcel(null);
    }
  };

  const exportSalesInvoicesXlsx = async (
    mode: 'filtered' | 'cash' | 'online' | 'b2c' | 'b2b' = 'filtered'
  ) => {
    if (exportingExcel) return;
    setExportingExcel('gst');
    try {
      const baseList =
        mode === 'filtered'
          ? filteredInvoices
          : invoices.filter((inv) => {
              if (inv.docType !== 'TAX_INVOICE' || inv.status === 'Cancelled') return false;
              const seg =
                inv.segment ||
                (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor' ? 'B2B' : 'B2C');
              const pCh = inv.paymentChannel || 'Unpaid';
              if (mode === 'cash') return pCh === 'Cash';
              if (mode === 'online') return pCh === 'Online';
              if (mode === 'b2c') return seg === 'B2C';
              if (mode === 'b2b') return seg === 'B2B';
              return true;
            });
      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };
      const headers: Row = [
        { value: 'Doc Type', type: String, ...headerStyle },
        { value: 'Doc Number', type: String, ...headerStyle },
        { value: 'Date (IST)', type: String, ...headerStyle },
        { value: 'Segment (B2C/B2B)', type: String, ...headerStyle },
        { value: 'Party Name', type: String, ...headerStyle },
        { value: 'Party GSTIN', type: String, ...headerStyle },
        { value: 'Payment Channel', type: String, ...headerStyle },
        { value: 'Asked GST Bill (Deliv)', type: String, ...headerStyle },
        { value: 'Bill Given (Deliv)', type: String, ...headerStyle },
        { value: 'Tax Mode', type: String, ...headerStyle },
        { value: 'Taxable Value', type: String, ...headerStyle },
        { value: 'CGST', type: String, ...headerStyle },
        { value: 'SGST', type: String, ...headerStyle },
        { value: 'IGST', type: String, ...headerStyle },
        { value: 'Round Off', type: String, ...headerStyle },
        { value: 'Grand Total', type: String, ...headerStyle },
        { value: 'Status', type: String, ...headerStyle },
      ];
      const rows: Row[] = baseList.map((inv) => {
        const seg =
          inv.segment ||
          (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor' ? 'B2B' : 'B2C');
        return [
          { value: DOC_TYPE_LABELS[inv.docType], type: String },
          { value: inv.docNumber, type: String },
          { value: inv.docDate, type: String },
          { value: seg, type: String },
          { value: inv.partyName, type: String },
          { value: inv.partyGstin || '', type: String },
          { value: inv.paymentChannel || 'Unpaid', type: String },
          {
            value:
              inv.customerAskedGstBill === true
                ? 'Yes'
                : inv.customerAskedGstBill === false
                ? 'No'
                : '—',
            type: String,
          },
          {
            value:
              inv.billGivenAtDelivery === true
                ? 'Yes'
                : inv.billGivenAtDelivery === false
                ? 'No'
                : '—',
            type: String,
          },
          { value: inv.taxMode, type: String },
          { value: inv.taxableAmount, type: Number },
          { value: inv.cgstAmount, type: Number },
          { value: inv.sgstAmount, type: Number },
          { value: inv.igstAmount, type: Number },
          { value: inv.roundOff, type: Number },
          { value: inv.grandTotal, type: Number },
          { value: inv.status, type: String },
        ];
      });
      const sheets: Sheet<File>[] = [
        {
          sheet: 'GST & Sales Register',
          data: [headers, ...rows],
          stickyRowsCount: 1,
          columns: [
            { width: 16 },
            { width: 14 },
            { width: 13 },
            { width: 15 },
            { width: 28 },
            { width: 18 },
            { width: 15 },
            { width: 18 },
            { width: 15 },
            { width: 22 },
            { width: 14 },
            { width: 11 },
            { width: 11 },
            { width: 11 },
            { width: 11 },
            { width: 14 },
            { width: 12 },
          ],
        },
      ];
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const suffix = mode === 'filtered' ? 'register' : `${mode}-sales-invoices`;
      await writeXlsxFile(sheets).toFile(`bliss-${suffix}-${bootstrapData.dateIST}.xlsx`);
    } finally {
      setExportingExcel(null);
    }
  };
  const exportGstRegisterXlsx = () => exportSalesInvoicesXlsx('filtered');

  const exportOutstandingXlsx = async () => {
    if (exportingExcel) return;
    setExportingExcel('ledger');
    try {
      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };
      const headers: Row = [
        { value: 'Party Name', type: String, ...headerStyle },
        { value: 'Zone', type: String, ...headerStyle },
        { value: 'Tier', type: String, ...headerStyle },
        { value: 'Phone', type: String, ...headerStyle },
        { value: 'GSTIN', type: String, ...headerStyle },
        { value: 'Tax Invoiced', type: String, ...headerStyle },
        { value: 'Opening Due', type: String, ...headerStyle },
        { value: 'Paid Verified', type: String, ...headerStyle },
        { value: 'Credit Notes', type: String, ...headerStyle },
        { value: 'Balance Due', type: String, ...headerStyle },
        { value: 'Overdue', type: String, ...headerStyle },
      ];
      const rows: Row[] = filteredLedgers.map((r) => [
        { value: r.businessName, type: String },
        { value: r.zone, type: String },
        { value: r.accountType.toUpperCase(), type: String },
        { value: r.phone, type: String },
        { value: r.gstin || '', type: String },
        { value: r.taxInvoiced, type: Number },
        { value: r.openingDue, type: Number },
        { value: r.paidVerified, type: Number },
        { value: r.creditNotes, type: Number },
        { value: r.balanceDue, type: Number },
        { value: r.isOverdue ? 'OVERDUE' : 'OK', type: String },
      ]);
      const sheets: Sheet<File>[] = [
        {
          sheet: 'Party Outstanding',
          data: [headers, ...rows],
          stickyRowsCount: 1,
          columns: [
            { width: 28 },
            { width: 18 },
            { width: 13 },
            { width: 15 },
            { width: 18 },
            { width: 14 },
            { width: 13 },
            { width: 14 },
            { width: 13 },
            { width: 14 },
            { width: 11 },
          ],
        },
      ];
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets).toFile(`bliss-party-outstanding-${bootstrapData.dateIST}.xlsx`);
    } finally {
      setExportingExcel(null);
    }
  };

  const copyWhatsAppBill = (inv: InvoiceRecord) => {
    const docLabel = DOC_TYPE_LABELS[inv.docType].toUpperCase();
    const lines = inv.items
      .map(
        (it) =>
          `• ${it.itemName} (${it.fragrance}) × ${it.qty} = ${formatINR(it.lineTotal)}`
      )
      .join('\n');
    const txt = `*${overview?.settings.companyName || 'AI Enterprises'} — ${docLabel}*\nNo: *${inv.docNumber}* · Date: ${inv.docDate}\nParty: *${inv.partyName}*\n\n${lines}\n\n*Grand Total: ${formatINR(inv.grandTotal)}*${
      overview?.settings.upiId ? `\nUPI ID: ${overview.settings.upiId}` : ''
    }`;
    navigator.clipboard.writeText(txt);
    setNotice(`Copied WhatsApp bill text for ${inv.docNumber}.`);
  };

  if (loading && !overview) {
    return (
      <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-500">
        Loading Billing &amp; Party Credit Ledger...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Financial Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Total Market Outstanding</p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-amber-900">
            {formatINR(totalOutstanding)}
          </p>
          <p className="text-[11px] text-zinc-400 mt-1">Net party Udhar receivables</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Verified Collections Today</p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-emerald-700">
            {formatINR(todayCollections)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 font-mono-num">
            Cash {formatINR(todayCashVerified)} · UPI {formatINR(todayUpiVerified)}
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Delivery Collections Pending Check</p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-zinc-900">
            {formatINR(pendingVerificationTotal)}
          </p>
          <p className="text-[11px] text-amber-700 mt-1 font-medium font-mono-num">
            Cash {formatINR(pendingCashTotal)} · UPI {formatINR(pendingUpiTotal)} ({pendingVerificationPayments.length})
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-zinc-500">Overdue / Limit Alerts</p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-red-700">
            {overduePartiesCount}
          </p>
          <p className="text-[11px] text-zinc-400 mt-1">Outlets needing follow-up</p>
        </div>
      </section>

      {/* Sub-navigation + Date Range + Exports */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 p-1 bg-zinc-200/70 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setSubTab('bills')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              subTab === 'bills' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            Invoices, Estimates &amp; Challans ({invoices.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ledger')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              subTab === 'ledger' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            Party Credit &amp; Collections ({pendingVerificationPayments.length > 0 ? `${pendingVerificationPayments.length} Pending` : partyLedgers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'settings' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Company &amp; GST Settings
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportGstRegisterXlsx}
            disabled={Boolean(exportingExcel)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            {exportingExcel === 'gst' ? 'Exporting...' : 'GST Register (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={exportOutstandingXlsx}
            disabled={Boolean(exportingExcel)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-amber-800" />
            {exportingExcel === 'ledger' ? 'Exporting...' : 'Party Udhar (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={fetchOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
        </div>

        <DateRangeBar
          preset={rangePreset}
          monthStr={rangeMonthStr}
          customFrom={rangeCustomFrom}
          customTo={rangeCustomTo}
          maxDate={todayDateStr}
          loading={loading}
          label={`Showing: ${activeRange.label}`}
          onChange={({ preset, monthStr, customFrom, customTo }) => {
            setRangePreset(preset);
            if (monthStr !== undefined) setRangeMonthStr(monthStr);
            if (customFrom !== undefined) setRangeCustomFrom(customFrom);
            if (customTo !== undefined) setRangeCustomTo(customTo);
          }}
        />
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {errorMsg}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* SUBTAB 1: INVOICES, ESTIMATES & CHALLANS */}
      {subTab === 'bills' && (
        <div className="space-y-5">
          {pendingApprovalOrders.length > 0 && (
            <section className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-amber-950 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-amber-800" />
                    Orders Pending Rate Approval Before Delivery ({pendingApprovalOrders.length})
                  </h3>
                  <p className="text-xs text-amber-900/80 mt-0.5">
                    Review old-counter special rate remarks below, update line rates if needed, and approve so Delivery sees the exact cash collection amount.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto bg-white rounded-xl border border-amber-200/80 px-3">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Date</th>
                      <th className="py-2 pr-3 font-medium">Party &amp; Rep</th>
                      <th className="py-2 pr-3 font-medium">Items &amp; Remarks</th>
                      <th className="py-2 pr-3 font-medium text-right">Amount</th>
                      {canEditOrderRates && <th className="py-2 font-medium text-right">Approve</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {pendingApprovalOrders.map((o) => (
                      <tr key={o.orderId} className="hover:bg-zinc-50/70 align-top">
                        <td className="py-2.5 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                          {o.orderDate}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-zinc-900">{o.accountName}</p>
                          <p className="text-zinc-500 capitalize">
                            {o.accountZone} · {o.accountType} · Rep: {o.repName}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="text-zinc-700 font-mono-num">
                            {o.items
                              .map(
                                (it) =>
                                  `${it.productName} (${it.fragrance}) ${it.qtyOuters} × ₹${it.appliedRate}`
                              )
                              .join(', ')}
                          </p>
                          {o.remarks && (
                            <p className="mt-0.5 text-amber-900 font-medium">
                              Remarks: {o.remarks}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-num font-bold text-zinc-900 whitespace-nowrap">
                          {formatINR(o.totalAmount)}
                        </td>
                        {canEditOrderRates && (
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingOrderTarget({
                                    orderId: o.orderId,
                                    orderDate: o.orderDate,
                                    accountName: o.accountName,
                                    accountZone: o.accountZone,
                                    accountType: o.accountType,
                                    repName: o.repName,
                                    dispatchStatus: o.dispatchStatus,
                                    approvalStatus: o.approvalStatus,
                                    remarks: o.remarks || '',
                                    originalTotalAmount: o.originalTotalAmount ?? o.totalAmount,
                                    currentTotalAmount: o.totalAmount,
                                    rateChangeReason: o.rateChangeReason || '',
                                    items: o.items.map((it) => ({
                                      productId: it.productId,
                                      productName: it.productName,
                                      fragrance: it.fragrance,
                                      qtyOuters: it.qtyOuters,
                                      appliedRate: Number(it.appliedRate),
                                      schemeApplied: it.schemeApplied,
                                    })),
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit Rates
                              </button>
                              <button
                                type="button"
                                disabled={approvingOrderId === o.orderId}
                                onClick={async () => {
                                  setApprovingOrderId(o.orderId);
                                  try {
                                    await callAccounting(
                                      `/api/orders/${o.orderId}/approve`,
                                      'PATCH',
                                      {}
                                    );
                                    await onRefreshBootstrap?.();
                                    setNotice(`Approved order rates for ${o.accountName}.`);
                                  } catch (err: any) {
                                    setErrorMsg(err?.message || 'Could not approve order.');
                                  } finally {
                                    setApprovingOrderId(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Total Invoices Today Summary */}
          <section className="bg-gradient-to-br from-emerald-50/90 via-white to-amber-50/70 border border-emerald-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-zinc-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-700" />
                  Total Invoices Today ({todayDateStr})
                </h3>
                <p className="text-xs text-zinc-600 mt-0.5">
                  Reflects final Sales Manager-approved order amounts. Bills default to{' '}
                  <span className="font-semibold text-zinc-900">
                    Tax Invoice (5% GST Included · CGST 2.5% + SGST 2.5%)
                  </span>
                  ; authorised roles can switch GST modes when needed.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-left sm:text-right">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                    Today&apos;s Bills ({todayInvoices.length})
                  </p>
                  <p className="font-mono-num text-sm sm:text-base font-bold text-emerald-800">
                    {formatINR(todayInvoicesGrandTotal)}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left sm:text-right">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                    Approved Ready to Bill
                  </p>
                  <p className="font-mono-num text-sm sm:text-base font-bold text-zinc-900">
                    {todayApprovedUnbilledCount}
                  </p>
                </div>
                {todayPendingApprovalBillableCount > 0 && (
                  <div className="col-span-2 sm:col-span-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left sm:text-right">
                    <p className="text-[10px] uppercase tracking-wider text-amber-800 font-semibold">
                      Locked (Pending Approval)
                    </p>
                    <p className="font-mono-num text-sm sm:text-base font-bold text-amber-900">
                      {todayPendingApprovalBillableCount}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {todayInvoices.length > 0 ? (
              <>
                <div className="md:hidden space-y-2.5">
                  {todayInvoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-xl border border-emerald-200/80 bg-white p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono-num font-bold text-zinc-900">
                            {inv.docNumber}
                          </span>
                          {inv.orderRef && (
                            <span className="ml-1.5 text-[10px] font-mono-num text-zinc-500">
                              {inv.orderRef}
                            </span>
                          )}
                          <p className="font-semibold text-zinc-900 truncate mt-0.5">
                            {inv.partyName}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {inv.partyZone}
                            {inv.bookedByName ? ` · ${maskSuperadminDisplay(inv.bookedByName, activeRole)}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono-num font-bold text-sm text-zinc-900">
                            {formatINR(inv.grandTotal)}
                          </p>
                          <span
                            className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              inv.taxMode === 'NONE'
                                ? 'bg-zinc-100 text-zinc-700'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {inv.taxMode === 'NONE' ? 'Ex-GST' : '5% GST'}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2 pt-1 border-t border-zinc-100">
                        <button
                          type="button"
                          onClick={() => openPreviewBill(inv)}
                          className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDirectPrintBill(inv)}
                          className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print / PDF
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto bg-white rounded-xl border border-emerald-200/70 px-3">
                  <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Bill No &amp; Ref</th>
                      <th className="py-2 pr-3 font-medium">Party &amp; Booked By</th>
                      <th className="py-2 pr-3 font-medium">Tax</th>
                      <th className="py-2 pr-3 font-medium text-right">Approved Bill Total</th>
                      <th className="py-2 font-medium text-right">Print PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {todayInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-zinc-50/70">
                        <td className="py-2.5 pr-3">
                          <span className="font-mono-num font-bold text-zinc-900">
                            {inv.docNumber}
                          </span>
                          {inv.orderRef && (
                            <span className="block text-[10px] font-mono-num text-zinc-500">
                              Ref: {inv.orderRef}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold text-zinc-900">{inv.partyName}</span>
                          <span className="block text-[11px] text-zinc-500">
                            {inv.partyZone}
                            {inv.bookedByName ? ` · Booked by ${inv.bookedByName}` : ''}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              inv.taxMode === 'NONE'
                                ? 'bg-zinc-100 text-zinc-700'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {inv.taxMode === 'NONE' ? 'Ex-GST (Non-GST)' : '5% GST Included'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-num font-bold text-zinc-900">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPreviewBill(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-[11px] font-semibold cursor-pointer"
                              title="Preview A4 Bill"
                            >
                              <Eye className="w-3 h-3" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDirectPrintBill(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold cursor-pointer"
                              title="Open Print / Save as PDF"
                            >
                              <Printer className="w-3 h-3" />
                              Print / PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            ) : (
              <p className="text-xs text-zinc-500 bg-white/80 border border-emerald-100 rounded-xl px-4 py-3">
                No bills generated yet for {todayDateStr}. Approved orders below can be converted to Non-GST or GST invoices in one click.
              </p>
            )}
          </section>

          {canManageInvoices && (
            <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-zinc-900">
                    1-Click Generate Bills from Sales Manager-Approved Orders
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Unapproved orders stay locked until Sales Manager approves rates. Tax Invoices default to 5% GST Included (Reverse GST ÷ 1.05).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openCustomDocument('ESTIMATE')}
                    className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Estimate
                  </button>
                  <button
                    type="button"
                    onClick={() => openCustomDocument('TAX_INVOICE')}
                    className="px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Bill / Invoice
                  </button>
                </div>
              </div>

              {(() => {
                const unbilledAll = billableOrders.filter((o) => !o.hasTaxInvoice);
                const unbilledDelivered = unbilledAll.filter(
                  (o) => o.dispatchStatus === 'Delivered'
                );
                const displayedUnbilled = showUnbilledDeliveredOnly ? unbilledDelivered : unbilledAll;
                const unbilledDeliveredAmt = unbilledDelivered.reduce(
                  (sum, o) => sum + Number(o.totalAmount || 0),
                  0
                );
                if (unbilledAll.length === 0) return null;
                return (
                  <>
                    {unbilledDelivered.length > 0 && (
                      <div className="rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="text-red-900">
                          <strong>{unbilledDelivered.length} Delivered Order(s)</strong> (
                          <span className="font-mono-num font-bold">
                            {formatINR(unbilledDeliveredAmt)}
                          </span>
                          ) do not have a Tax Invoice/Bill yet — generate their bill so Party Udhar
                          reflects delivered goods.
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowUnbilledDeliveredOnly((v) => !v)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                            showUnbilledDeliveredOnly
                              ? 'bg-red-800 text-white border-red-800'
                              : 'bg-white text-red-800 border-red-300 hover:bg-red-100'
                          }`}
                        >
                          {showUnbilledDeliveredOnly
                            ? 'Show All Ready Orders'
                            : `Filter Delivered Unbilled (${unbilledDelivered.length})`}
                        </button>
                      </div>
                    )}
                    <div className="md:hidden space-y-2.5 pt-2 border-t border-zinc-100">
                      {displayedUnbilled.slice(0, 20).map((o) => {
                        const isApproved = o.approvalStatus === 'Approved';
                        return (
                          <div
                            key={o.orderId}
                            className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-zinc-900 truncate">
                                  {o.accountName}
                                </p>
                                <p className="text-[11px] text-zinc-500 capitalize">
                                  {o.orderDate} · {o.accountZone} · {o.repName}
                                </p>
                                {(() => {
                                  const sk = calculateSankrantiOffer(
                                    o.accountType,
                                    o.orderDate,
                                    o.items,
                                    resolveOrderSankrantiEnabled(
                                      o.applySankrantiOffer,
                                      bootstrapData.sankrantiOfferEnabled !== false
                                    )
                                  );
                                  return sk.totalFreeLatkanPcs > 0 ? (
                                    <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-semibold">
                                      +{sk.totalFreeLatkanPcs} FREE Latkan Pcs (Sankranti)
                                    </span>
                                  ) : null;
                                })()}
                                {(o.customerAskedGstBill !== undefined && o.customerAskedGstBill !== null) ||
                                (o.billGivenAtDelivery !== undefined && o.billGivenAtDelivery !== null) ? (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {o.customerAskedGstBill !== null && o.customerAskedGstBill !== undefined && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          o.customerAskedGstBill
                                            ? 'bg-blue-100 text-blue-900'
                                            : 'bg-zinc-100 text-zinc-600'
                                        }`}
                                      >
                                        Asked GST Bill: {o.customerAskedGstBill ? 'Yes' : 'No'}
                                      </span>
                                    )}
                                    {o.billGivenAtDelivery !== null && o.billGivenAtDelivery !== undefined && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          o.billGivenAtDelivery
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : o.customerAskedGstBill
                                            ? 'bg-red-100 text-red-800'
                                            : 'bg-zinc-100 text-zinc-600'
                                        }`}
                                      >
                                        Bill Given: {o.billGivenAtDelivery ? 'Yes' : 'No'}
                                      </span>
                                    )}
                                  </div>
                                ) : null}
                              </div>
                              <div className="text-right shrink-0">
                                <p className="font-mono-num font-bold text-zinc-900">
                                  {formatINR(o.totalAmount)}
                                </p>
                                {isApproved ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold mt-0.5">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Approved
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold mt-0.5">
                                    <Lock className="w-3 h-3" />
                                    Pending
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-200/70">
                              {((canEditOrderRates &&
                                (o.dispatchStatus === 'Pending' ||
                                  o.dispatchStatus === 'Dispatched')) ||
                                (canSuperOverrideDelivered && o.dispatchStatus === 'Delivered')) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingOrderTarget({
                                      orderId: o.orderId,
                                      orderDate: o.orderDate,
                                      accountName: o.accountName,
                                      accountZone: o.accountZone,
                                      accountType: o.accountType,
                                      repName: o.repName,
                                      dispatchStatus: o.dispatchStatus,
                                      approvalStatus: o.approvalStatus,
                                      remarks: o.remarks || '',
                                      originalTotalAmount: o.originalTotalAmount ?? o.totalAmount,
                                      currentTotalAmount: o.totalAmount,
                                      alreadyCollectedAmount: o.collectedAmount ?? 0,
                                      rateChangeReason: o.rateChangeReason || '',
                                      items: o.items.map((it) => ({
                                        productId: it.productId,
                                        productName: it.productName,
                                        fragrance: it.fragrance,
                                        qtyOuters: it.qtyOuters,
                                        appliedRate: Number(it.appliedRate),
                                        schemeApplied: it.schemeApplied,
                                      })),
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer"
                                >
                                  {o.dispatchStatus === 'Delivered' ? 'Override Qty/Cash' : 'Rates'}
                                </button>
                              )}
                              {isApproved ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openOrderToDocument(o, 'ESTIMATE')}
                                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-700 cursor-pointer"
                                  >
                                    Estimate
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openOrderToDocument(o, 'CHALLAN')}
                                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-700 cursor-pointer"
                                  >
                                    Challan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openOrderToDocument(o, 'TAX_INVOICE')}
                                    className="flex-1 min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Generate Bill
                                  </button>
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 text-zinc-500 text-[11px] font-medium">
                                  <Lock className="w-3 h-3" />
                                  Wait SM Approval
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>

                  <div className="hidden md:block overflow-x-auto pt-2 border-t border-zinc-100">
                    <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 text-zinc-500">
                        <th className="py-2 pr-3 font-medium">Order Date</th>
                        <th className="py-2 pr-3 font-medium">Party &amp; Zone</th>
                        <th className="py-2 pr-3 font-medium">Rep · Approval</th>
                        <th className="py-2 pr-3 font-medium text-right">Order Value</th>
                        <th className="py-2 font-medium text-right">Generate / Convert</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(showUnbilledDeliveredOnly
                        ? billableOrders.filter(
                            (o) => !o.hasTaxInvoice && o.dispatchStatus === 'Delivered'
                          )
                        : billableOrders.filter((o) => !o.hasTaxInvoice)
                      )
                        .slice(0, 20)
                        .map((o) => {
                          const isApproved = o.approvalStatus === 'Approved';
                          return (
                            <tr key={o.orderId} className="hover:bg-zinc-50/70">
                              <td className="py-2.5 pr-3 font-mono-num text-zinc-600">{o.orderDate}</td>
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-zinc-900">{o.accountName}</span>{' '}
                                <span className="text-zinc-500 capitalize">({o.accountZone} · {o.accountType})</span>
                                {(() => {
                                  const sk = calculateSankrantiOffer(
                                    o.accountType,
                                    o.orderDate,
                                    o.items,
                                    resolveOrderSankrantiEnabled(
                                      o.applySankrantiOffer,
                                      bootstrapData.sankrantiOfferEnabled !== false
                                    )
                                  );
                                  return sk.totalFreeLatkanPcs > 0 ? (
                                    <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-semibold">
                                      +{sk.totalFreeLatkanPcs} FREE Latkan
                                    </span>
                                  ) : null;
                                })()}
                              </td>
                                <td className="py-2.5 pr-3 text-zinc-600">
                                <span>{o.repName} · <strong>{o.dispatchStatus}</strong></span>
                                {isApproved ? (
                                  <span className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Approved
                                  </span>
                                ) : (
                                  <span className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                    <Lock className="w-3 h-3" />
                                    Approval Pending
                                  </span>
                                )}
                                {(o.customerAskedGstBill !== undefined && o.customerAskedGstBill !== null) ||
                                (o.billGivenAtDelivery !== undefined && o.billGivenAtDelivery !== null) ? (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {o.customerAskedGstBill !== null && o.customerAskedGstBill !== undefined && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          o.customerAskedGstBill
                                            ? 'bg-blue-100 text-blue-900'
                                            : 'bg-zinc-100 text-zinc-600'
                                        }`}
                                      >
                                        Asked GST: {o.customerAskedGstBill ? 'Yes' : 'No'}
                                      </span>
                                    )}
                                    {o.billGivenAtDelivery !== null && o.billGivenAtDelivery !== undefined && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          o.billGivenAtDelivery
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : o.customerAskedGstBill
                                            ? 'bg-red-100 text-red-800'
                                            : 'bg-zinc-100 text-zinc-600'
                                        }`}
                                      >
                                        Bill Given: {o.billGivenAtDelivery ? 'Yes' : 'No'}
                                      </span>
                                    )}
                                  </div>
                                ) : null}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-zinc-900">
                                {formatINR(o.totalAmount)}
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex gap-1.5">
                                  {((canEditOrderRates &&
                                    (o.dispatchStatus === 'Pending' ||
                                      o.dispatchStatus === 'Dispatched')) ||
                                    (canSuperOverrideDelivered && o.dispatchStatus === 'Delivered')) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingOrderTarget({
                                          orderId: o.orderId,
                                          orderDate: o.orderDate,
                                          accountName: o.accountName,
                                          accountZone: o.accountZone,
                                          accountType: o.accountType,
                                          repName: o.repName,
                                          dispatchStatus: o.dispatchStatus,
                                          approvalStatus: o.approvalStatus,
                                          remarks: o.remarks || '',
                                          originalTotalAmount: o.originalTotalAmount ?? o.totalAmount,
                                          currentTotalAmount: o.totalAmount,
                                          alreadyCollectedAmount: o.collectedAmount ?? 0,
                                          rateChangeReason: o.rateChangeReason || '',
                                          items: o.items.map((it) => ({
                                            productId: it.productId,
                                            productName: it.productName,
                                            fragrance: it.fragrance,
                                            qtyOuters: it.qtyOuters,
                                            appliedRate: Number(it.appliedRate),
                                            schemeApplied: it.schemeApplied,
                                          })),
                                        })
                                      }
                                      className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
                                    >
                                      {o.dispatchStatus === 'Delivered' ? 'Override' : 'Rates'}
                                    </button>
                                  )}
                                  {isApproved ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openOrderToDocument(o, 'ESTIMATE')}
                                        className="px-2 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-semibold text-zinc-700 cursor-pointer"
                                      >
                                        Estimate
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openOrderToDocument(o, 'CHALLAN')}
                                        className="px-2 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-semibold text-zinc-700 cursor-pointer"
                                      >
                                        Challan
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openOrderToDocument(o, 'TAX_INVOICE')}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[11px] font-semibold text-white cursor-pointer"
                                      >
                                        Generate Bill
                                      </button>
                                    </>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 text-zinc-500 text-[11px] font-medium">
                                      <Lock className="w-3 h-3" />
                                      Wait SM Approval
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                  </div>
                </>
                  );
                })()}
              </section>
          )}

          {/* Documents Register */}
          <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'TAX_INVOICE', 'CREDIT_NOTE', 'ESTIMATE', 'CHALLAN'] as const).map((dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => setDocTypeFilter(dt)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        docTypeFilter === dt
                          ? 'bg-zinc-900 text-white'
                          : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                      }`}
                    >
                      {dt === 'ALL' ? 'All Docs' : DOC_TYPE_LABELS[dt]}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <select
                    value={docSort}
                    onChange={(e) => setDocSort(e.target.value as typeof docSort)}
                    aria-label="Sort invoices"
                    className="min-h-[36px] px-2.5 rounded-xl border border-zinc-200 text-xs bg-zinc-50 text-zinc-800"
                  >
                    <option value="newest">Sort: Newest First</option>
                    <option value="oldest">Sort: Oldest First</option>
                    <option value="amount_desc">Sort: Highest Amount</option>
                    <option value="amount_asc">Sort: Lowest Amount</option>
                    <option value="doc_no">Sort: Invoice No.</option>
                  </select>
                  <div className="relative flex-1 sm:w-60">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Search doc #, party, GSTIN..."
                      className="w-full min-h-[36px] pl-8 pr-3 rounded-xl border border-zinc-200 text-xs bg-zinc-50"
                    />
                  </div>
                </div>
              </div>

              {isSuperAdminView && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-zinc-700 mr-1">Segment:</span>
                      {(['ALL', 'B2C', 'B2B'] as const).map((seg) => (
                        <button
                          key={seg}
                          type="button"
                          onClick={() => setDocSegmentFilter(seg)}
                          className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                            docSegmentFilter === seg
                              ? 'bg-indigo-700 text-white'
                              : 'bg-white border border-zinc-200 text-zinc-700'
                          }`}
                        >
                          {seg === 'ALL' ? 'All' : seg === 'B2C' ? 'B2C (Retailers)' : 'B2B (Wholesaler/Dist)'}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-zinc-700 mr-1">Payment:</span>
                      {(['ALL', 'Cash', 'Online', 'Unpaid'] as const).map((pf) => (
                        <button
                          key={pf}
                          type="button"
                          onClick={() => setDocPaymentFilter(pf)}
                          className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                            docPaymentFilter === pf
                              ? 'bg-emerald-700 text-white'
                              : 'bg-white border border-zinc-200 text-zinc-700'
                          }`}
                        >
                          {pf === 'ALL' ? 'All Payments' : pf === 'Online' ? 'Online (UPI/Bank)' : pf === 'Cash' ? 'Paid Cash' : 'Unpaid / Credit'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-200/80">
                    <span className="text-[11px] font-semibold text-zinc-600 mr-1">
                      Separate Super Admin Downloads (.xlsx):
                    </span>
                    <button
                      type="button"
                      disabled={!!exportingExcel}
                      onClick={() => exportSalesInvoicesXlsx('cash')}
                      className="px-2.5 py-1 rounded-lg bg-white border border-zinc-300 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                    >
                      Cash Paid Bills (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={!!exportingExcel}
                      onClick={() => exportSalesInvoicesXlsx('online')}
                      className="px-2.5 py-1 rounded-lg bg-white border border-zinc-300 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                    >
                      Online Paid Bills (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={!!exportingExcel}
                      onClick={() => exportSalesInvoicesXlsx('b2c')}
                      className="px-2.5 py-1 rounded-lg bg-white border border-zinc-300 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                    >
                      B2C Bills (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={!!exportingExcel}
                      onClick={() => exportSalesInvoicesXlsx('b2b')}
                      className="px-2.5 py-1 rounded-lg bg-white border border-zinc-300 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                    >
                      B2B Bills (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={!!exportingExcel}
                      onClick={exportGstr1Xlsx}
                      className="px-2.5 py-1 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      GSTR-1 Export (.xlsx)
                    </button>
                  </div>
                </div>
              )}
              {!isSuperAdminView && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!!exportingExcel}
                    onClick={exportGstr1Xlsx}
                    className="px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Export GSTR-1 (.xlsx)
                  </button>
                </div>
              )}

            <div className="md:hidden space-y-2.5">
              {paginatedInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono-num font-bold text-zinc-900">
                        {inv.docNumber}
                      </span>
                      <span className="ml-1.5 text-[11px] text-zinc-500">
                        {DOC_TYPE_LABELS[inv.docType]}
                      </span>
                      <p className="font-semibold text-zinc-900 truncate mt-0.5">
                        {inv.partyName}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {inv.docDate} · {inv.partyZone} ·{' '}
                        <strong>
                          {inv.segment || (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor' ? 'B2B' : 'B2C')}
                        </strong>
                        {inv.paymentChannel ? ` · ${inv.paymentChannel}` : ''}
                      </p>
                      {(inv.customerAskedGstBill !== null && inv.customerAskedGstBill !== undefined) ||
                      (inv.billGivenAtDelivery !== null && inv.billGivenAtDelivery !== undefined) ? (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {inv.customerAskedGstBill !== null && inv.customerAskedGstBill !== undefined && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${inv.customerAskedGstBill ? 'bg-blue-100 text-blue-900' : 'bg-zinc-100 text-zinc-600'}`}>
                              Asked GST: {inv.customerAskedGstBill ? 'Yes' : 'No'}
                            </span>
                          )}
                          {inv.billGivenAtDelivery !== null && inv.billGivenAtDelivery !== undefined && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${inv.billGivenAtDelivery ? 'bg-emerald-100 text-emerald-800' : inv.customerAskedGstBill ? 'bg-red-100 text-red-800' : 'bg-zinc-100 text-zinc-600'}`}>
                              Bill Given: {inv.billGivenAtDelivery ? 'Yes' : 'No'}
                            </span>
                          )}
                        </div>
                      ) : null}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono-num font-bold text-sm text-zinc-900">
                        {formatINR(inv.grandTotal)}
                      </p>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          inv.status === 'Cancelled'
                            ? 'bg-red-100 text-red-700'
                            : inv.status === 'Converted'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-200/70">
                    <button
                      type="button"
                      onClick={() => openPreviewBill(inv)}
                      className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white text-zinc-700 font-semibold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDirectPrintBill(inv)}
                      className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg bg-zinc-900 text-white font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => copyWhatsAppBill(inv)}
                      className="px-2.5 min-h-[34px] rounded-lg border border-zinc-200 bg-white text-zinc-700 cursor-pointer"
                      title="Copy WhatsApp summary"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {canManageInvoices && inv.status === 'Issued' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await callAccounting(`/api/accounting/invoices/${inv.id}`, 'PATCH', {
                            status: 'Cancelled',
                          });
                          await onRefreshBootstrap?.();
                          setNotice(`Cancelled ${inv.docNumber}.`);
                        }}
                        className="px-2.5 min-h-[34px] rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                        title="Cancel Document"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    )}
                    {canSuperOverrideDelivered &&
                      inv.docType === 'TAX_INVOICE' &&
                      inv.status === 'Issued' &&
                      inv.orderId &&
                      billableOrders.some((b) => b.orderId === inv.orderId) && (
                        <button
                          type="button"
                          onClick={() => openOrderOverrideForInvoice(inv)}
                          className="px-2.5 min-h-[34px] rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold cursor-pointer"
                        >
                          Override Qty
                        </button>
                      )}
                    {canManageInvoices && inv.docType === 'ESTIMATE' && inv.status === 'Issued' && (
                      <button
                        type="button"
                        onClick={() => openConvertEstimate(inv)}
                        className="px-2.5 min-h-[34px] rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                      >
                        Make Invoice
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {filteredInvoices.length === 0 && (
                <p className="py-6 text-center text-xs text-zinc-500">
                  No invoices, estimates, or delivery challans yet.
                </p>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2.5 pr-3 font-medium">Doc No &amp; Type</th>
                    <th className="py-2.5 pr-3 font-medium">Date / Due</th>
                    <th className="py-2.5 pr-3 font-medium">Party</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Taxable</th>
                    <th className="py-2.5 pr-3 font-medium text-right">GST</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Grand Total</th>
                    <th className="py-2.5 pr-3 font-medium">Status</th>
                    <th className="py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {paginatedInvoices.map((inv) => {
                    const gstTotal = inv.cgstAmount + inv.sgstAmount + inv.igstAmount;
                    return (
                      <tr key={inv.id} className="hover:bg-zinc-50/70">
                        <td className="py-3 pr-3">
                          <span className="font-mono-num font-bold text-zinc-900">
                            {inv.docNumber}
                          </span>
                          <p className="text-[11px] text-zinc-500">{DOC_TYPE_LABELS[inv.docType]}</p>
                        </td>
                        <td className="py-3 pr-3 font-mono-num text-zinc-600">
                          <div>{inv.docDate}</div>
                          {inv.dueDate && (
                            <div className="text-[11px] text-zinc-400">Due {inv.dueDate}</div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-zinc-900">{inv.partyName}</p>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                (inv.segment ||
                                  (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor'
                                    ? 'B2B'
                                    : 'B2C')) === 'B2B'
                                  ? 'bg-indigo-100 text-indigo-900'
                                  : 'bg-zinc-100 text-zinc-700'
                              }`}
                            >
                              {inv.segment ||
                                (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor'
                                  ? 'B2B'
                                  : 'B2C')}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500">
                            {inv.partyZone}
                            {inv.partyGstin ? ` · GSTIN ${inv.partyGstin}` : ''}
                            {inv.paymentChannel ? ` · Pay: ${inv.paymentChannel}` : ''}
                          </p>
                          {(inv.customerAskedGstBill !== null && inv.customerAskedGstBill !== undefined) ||
                          (inv.billGivenAtDelivery !== null && inv.billGivenAtDelivery !== undefined) ? (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {inv.customerAskedGstBill !== null && inv.customerAskedGstBill !== undefined && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${inv.customerAskedGstBill ? 'bg-blue-100 text-blue-900' : 'bg-zinc-100 text-zinc-600'}`}>
                                  Asked GST: {inv.customerAskedGstBill ? 'Yes' : 'No'}
                                </span>
                              )}
                              {inv.billGivenAtDelivery !== null && inv.billGivenAtDelivery !== undefined && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${inv.billGivenAtDelivery ? 'bg-emerald-100 text-emerald-800' : inv.customerAskedGstBill ? 'bg-red-100 text-red-800' : 'bg-zinc-100 text-zinc-600'}`}>
                                  Bill Given: {inv.billGivenAtDelivery ? 'Yes' : 'No'}
                                </span>
                              )}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num text-zinc-700">
                          {formatINR(inv.taxableAmount)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num text-zinc-600">
                          {formatINR(gstTotal)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num font-bold text-zinc-900">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              inv.status === 'Cancelled'
                                ? 'bg-red-100 text-red-700'
                                : inv.status === 'Converted'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPreviewBill(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium cursor-pointer"
                              title="Preview A4 Bill"
                            >
                              <Eye className="w-3 h-3" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDirectPrintBill(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white font-semibold cursor-pointer"
                              title="Open Print / Save as PDF"
                            >
                              <Printer className="w-3 h-3" />
                              Print/PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => copyWhatsAppBill(inv)}
                              className="p-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 cursor-pointer"
                              title="Copy WhatsApp summary"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {canManageInvoices &&
                              inv.docType === 'ESTIMATE' &&
                              inv.status === 'Issued' && (
                                <button
                                  type="button"
                                  onClick={() => openConvertEstimate(inv)}
                                  className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                                >
                                  Make Invoice
                                </button>
                              )}
                            {canSuperOverrideDelivered &&
                              inv.docType === 'TAX_INVOICE' &&
                              inv.status === 'Issued' &&
                              inv.orderId &&
                              billableOrders.some((b) => b.orderId === inv.orderId) && (
                                <button
                                  type="button"
                                  onClick={() => openOrderOverrideForInvoice(inv)}
                                  className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold cursor-pointer"
                                  title="Override Quantities / Sync Invoice"
                                >
                                  Override Qty
                                </button>
                              )}
                            {canManageInvoices &&
                              inv.docType === 'TAX_INVOICE' &&
                              inv.status === 'Issued' && (
                                <button
                                  type="button"
                                  onClick={() => openCreditNoteFromInvoice(inv)}
                                  className="px-2 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-semibold cursor-pointer"
                                  title="Issue GST Credit Note (CN-) against this invoice"
                                >
                                  Credit Note
                                </button>
                              )}
                            {canManageInvoices && inv.status === 'Issued' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await callAccounting(`/api/accounting/invoices/${inv.id}`, 'PATCH', {
                                    status: 'Cancelled',
                                  });
                                  await onRefreshBootstrap?.();
                                  setNotice(`Cancelled ${inv.docNumber}.`);
                                }}
                                className="p-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                                title="Cancel Document"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredInvoices.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-zinc-500">
                        No invoices, estimates, or delivery challans yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={docPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredInvoices.length}
              onPageChange={setDocPage}
              label="documents"
            />
          </section>
        </div>
      )}

      {/* SUBTAB 2: PARTY CREDIT & COLLECTIONS */}
      {subTab === 'ledger' && (
        <div className="space-y-5">
          {/* Real-Time EOD Driver / Rep Cash & UPI Reconciliation */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-zinc-900">
                    Cash &amp; Handover Reconciliation ({activeRange.label})
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Tap any collector or amount below to view Cash orders &amp; UPI screenshots · Verified:{' '}
                    <strong className="text-emerald-700 font-mono-num">{formatINR(rangeCashVerified)}</strong>
                  </p>
                </div>
                {collectorHandover.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const lines = [
                        `*EOD CASH HANDOVER (${activeRange.label})*`,
                        `Cash Verified: ${formatINR(rangeCashVerified)} | Pending: ${formatINR(pendingCashTotal)}`,
                        `UPI Verified: ${formatINR(rangeUpiVerified)} | Pending: ${formatINR(pendingUpiTotal)}`,
                        ...collectorHandover.map(
                          (c) =>
                            `• ${c.name}: Cash ₹${c.cashVerified} ok / ₹${c.cashPending} pending | UPI ₹${c.upiVerified} ok`
                        ),
                      ];
                      await navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
                      setCopiedHandover(true);
                      setTimeout(() => setCopiedHandover(false), 2000);
                    }}
                    className="px-2 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-[11px] font-semibold text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedHandover ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                    {copiedHandover ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-amber-800 bg-amber-50/70 rounded-lg px-3 py-2">
                <span>All Unverified Cash Pending Handover</span>
                <button
                  type="button"
                  onClick={() =>
                    setCashDetailModal({
                      title: 'Pending Cash Handover Breakdown',
                      subtitle: `${pendingCashPayments.length} pending cash receipt(s)`,
                      rows: pendingCashPayments,
                    })
                  }
                  className="font-mono-num font-bold underline cursor-pointer"
                >
                  {formatINR(pendingCashTotal)}
                </button>
              </div>
              {collectorHandover.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  No collections logged for {activeRange.label}.
                </p>
              ) : (
                <div className="divide-y divide-zinc-100 text-xs">
                  {collectorHandover.map((c) => {
                    const rowTotal =
                      c.cashVerified + c.cashPending + c.upiVerified + c.upiPending + c.chequeTotal;
                    return (
                      <div key={c.name} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setCashDetailModal({
                                title: `${c.name} — Cash & UPI Orders (${activeRange.label})`,
                                subtitle: `${c.rows.length} collection entry(s) · Tap UPI receipts to inspect screenshots`,
                                rows: c.rows,
                              })
                            }
                            className="font-semibold text-zinc-900 hover:text-amber-800 underline decoration-dotted text-left cursor-pointer"
                          >
                            {c.name}
                          </button>
                          <p className="text-[11px] text-zinc-600 font-mono-num">
                            Cash: <strong className="text-emerald-700">{formatINR(c.cashVerified)}</strong>
                            {c.cashPending > 0 && (
                              <span className="text-amber-800 font-bold">
                                {' '}(+{formatINR(c.cashPending)} pending)
                              </span>
                            )}
                            {(c.upiVerified > 0 || c.upiPending > 0) && (
                              <>
                                {' · '}UPI: <strong className="text-blue-700">{formatINR(c.upiVerified)}</strong>
                                {c.upiPending > 0 ? ` (+${formatINR(c.upiPending)} chk)` : ''}
                              </>
                            )}
                            {c.chequeTotal > 0 ? ` · Chq ${formatINR(c.chequeTotal)}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCashDetailModal({
                                title: `${c.name} — Cash & UPI Orders (${activeRange.label})`,
                                subtitle: `${c.rows.length} collection entry(s) · Tap UPI receipts to inspect screenshots`,
                                rows: c.rows,
                              })
                            }
                            className="font-mono-num font-bold text-amber-900 hover:text-amber-700 underline cursor-pointer"
                            title="View Cash order breakdown & UPI screenshots"
                          >
                            {formatINR(rowTotal)}
                          </button>
                          {canVerifyPayments && c.pendingCashIds.length > 0 && (
                            <button
                              type="button"
                              disabled={verifyingCollector === c.name}
                              onClick={async () => {
                                setVerifyingCollector(c.name);
                                try {
                                  await callAccounting('/api/accounting/payments/verify-batch', 'POST', {
                                    paymentIds: c.pendingCashIds,
                                    action: 'verify',
                                  });
                                  setNotice(
                                    `Verified ${c.pendingCashIds.length} cash handover receipt(s) for ${c.name} (${formatINR(c.cashPending)}).`
                                  );
                                } finally {
                                  setVerifyingCollector(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {verifyingCollector === c.name
                                ? 'Verifying...'
                                : `Verify All Cash (${formatINR(c.cashPending)})`}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-zinc-900">
                  UPI Reconciliation Tally ({activeRange.label})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setCashDetailModal({
                      title: `UPI Receipts & Bank Verification (${activeRange.label})`,
                      subtitle: 'All UPI payments with attached screenshots in the selected range',
                      rows: filteredPayments.filter((p) => p.paymentMode === 'UPI'),
                    })
                  }
                  className="font-mono-num text-xs text-emerald-700 font-bold underline cursor-pointer"
                >
                  Verified: {formatINR(rangeUpiVerified)}
                </button>
              </div>
              <div className="flex items-center justify-between text-xs text-blue-900 bg-blue-50/70 rounded-lg px-3 py-2">
                <span>UPI Pending Bank Check ({pendingUpiPayments.length} receipts)</span>
                <button
                  type="button"
                  onClick={() =>
                    setCashDetailModal({
                      title: 'UPI Pending Bank Check',
                      subtitle: `${pendingUpiPayments.length} pending UPI receipt(s)`,
                      rows: pendingUpiPayments,
                    })
                  }
                  className="font-mono-num font-bold underline cursor-pointer"
                >
                  {formatINR(pendingUpiTotal)}
                </button>
              </div>
              <p className="text-[11px] text-zinc-500">
                Match UPI screenshot / UTR against your bank statement below, then tap <strong>Verify UPI</strong> to credit the party ledger live.
              </p>
            </div>
          </section>

          {pendingVerificationPayments.length > 0 && (
            <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-amber-950 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                Doorstep Delivery Collections Pending Verification ({pendingVerificationPayments.length})
              </h3>
              <div className="divide-y divide-amber-200/70">
                {pendingVerificationPayments.map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-zinc-900">{p.partyName}</span>{' '}
                      <span
                        className={`inline-block ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          p.paymentMode === 'UPI'
                            ? 'bg-blue-100 text-blue-900'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {p.paymentMode}
                      </span>{' '}
                      <span className="text-zinc-700">
                        <strong className="font-mono-num">{formatINR(p.amount)}</strong> logged by{' '}
                        {p.collectedByName} on {p.paymentDate}
                      </span>
                      {p.notes && <p className="text-zinc-500 text-[11px] mt-0.5">{p.notes}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.proofUrl && (
                        <button
                          type="button"
                          onClick={() => setInspectProofUrl(p.proofUrl || null)}
                          className="px-2.5 py-1 rounded-lg border border-blue-300 bg-white text-blue-800 hover:bg-blue-50 font-semibold cursor-pointer"
                        >
                          View UPI Screenshot
                        </button>
                      )}
                      {canVerifyPayments && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                action: 'verify',
                              });
                              setNotice(`Verified ${p.paymentMode} receipt of ${formatINR(p.amount)} from ${p.partyName}.`);
                            }}
                            className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {p.paymentMode === 'UPI' ? 'Verify UPI' : p.paymentMode === 'Cash' ? 'Verify Cash' : 'Verify Receipt'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                action: 'reject',
                              });
                              setNotice(`Marked pending collection from ${p.partyName} as Rejected.`);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-red-200 bg-white text-red-700 font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Party Outstanding Table */}
          <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  Party Credit &amp; Udhar Ledger ({filteredLedgers.length})
                </h3>
                <p className="text-xs text-zinc-500">
                  Tracks Tax Invoices + Opening Dues minus Verified Payments &amp; Credit Notes per shop.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overdueOnly}
                    onChange={(e) => setOverdueOnly(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-800"
                  />
                  Only Due / Overdue
                </label>
                <div className="relative w-56">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Search party, zone, GSTIN..."
                    className="w-full min-h-[36px] pl-8 pr-3 rounded-xl border border-zinc-200 text-xs bg-zinc-50"
                  />
                </div>
              </div>
            </div>

            <div className="md:hidden space-y-2.5">
              {paginatedLedgers.map((r: PartyLedgerRow) => (
                <div
                  key={r.accountId}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-zinc-900 truncate">{r.businessName}</p>
                      <p className="text-[11px] text-zinc-500 capitalize">
                        {r.zone} · {r.accountType}
                        {r.gstin ? ` · GSTIN ${r.gstin}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono-num font-bold text-sm ${
                          r.isOverdue || r.overCreditLimit
                            ? 'text-red-700'
                            : r.balanceDue > 0
                            ? 'text-amber-900'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatINR(r.balanceDue)}
                      </p>
                      <p className="text-[10px] text-zinc-500">
                        Paid {formatINR(r.paidVerified)} · {r.creditDays}d
                      </p>
                    </div>
                  </div>
                  {canEditAccounting && (
                    <div className="flex gap-1.5 pt-1 border-t border-zinc-200/70">
                      <button
                        type="button"
                        onClick={() =>
                          setPayModal({
                            accountId: r.accountId,
                            partyName: r.businessName,
                            entryType: 'PAYMENT',
                            paymentMode: 'Cash',
                            amount: r.balanceDue > 0 ? String(Math.round(r.balanceDue)) : '',
                            paymentDate: overview?.dateIST || bootstrapData.dateIST,
                            referenceNo: '',
                            notes: '',
                          })
                        }
                        className="flex-1 min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <IndianRupee className="w-3 h-3" />
                        Receive / Credit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCreditModal({
                            accountId: r.accountId,
                            businessName: r.businessName,
                            gstin: r.gstin,
                            creditLimit: r.creditLimit !== null ? String(r.creditLimit) : '',
                            creditDays: String(r.creditDays),
                          })
                        }
                        className="px-2.5 min-h-[34px] rounded-lg border border-zinc-200 bg-white text-zinc-700 text-[11px] font-medium cursor-pointer"
                      >
                        GSTIN / Limit
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {filteredLedgers.length === 0 && (
                <p className="py-6 text-center text-xs text-zinc-500">
                  No outlets match your filter.
                </p>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2.5 pr-3 font-medium">Shop / Party</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Tax Billed</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Paid</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Credit Notes</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Balance Due</th>
                    <th className="py-2.5 pr-3 font-medium">Terms / Limit</th>
                    {canEditAccounting && <th className="py-2.5 font-medium text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {paginatedLedgers.map((r: PartyLedgerRow) => (
                    <tr key={r.accountId} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-zinc-900">{r.businessName}</p>
                        <p className="text-[11px] text-zinc-500 capitalize">
                          {r.zone} · {r.accountType}
                          {r.gstin ? ` · GSTIN ${r.gstin}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-num text-zinc-700">
                        {formatINR(r.taxInvoiced + r.openingDue)}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-num text-emerald-700 font-medium">
                        {formatINR(r.paidVerified)}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-num text-zinc-600">
                        {formatINR(r.creditNotes)}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-num font-bold">
                        <span
                          className={
                            r.isOverdue || r.overCreditLimit
                              ? 'text-red-700'
                              : r.balanceDue > 0
                              ? 'text-amber-900'
                              : 'text-emerald-700'
                          }
                        >
                          {formatINR(r.balanceDue)}
                        </span>
                        {(r.isOverdue || r.overCreditLimit) && (
                          <span className="block text-[10px] text-red-600 font-semibold">
                            {r.overCreditLimit ? 'Over Limit' : 'Overdue'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-zinc-600">
                        <span>{r.creditDays}d</span>
                        {r.creditLimit !== null && (
                          <span className="block text-[11px] text-zinc-400">
                            Limit {formatINR(r.creditLimit)}
                          </span>
                        )}
                      </td>
                      {canEditAccounting && (
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPayModal({
                                  accountId: r.accountId,
                                  partyName: r.businessName,
                                  entryType: 'PAYMENT',
                                  paymentMode: 'Cash',
                                  amount: r.balanceDue > 0 ? String(Math.round(r.balanceDue)) : '',
                                  paymentDate: overview?.dateIST || bootstrapData.dateIST,
                                  referenceNo: '',
                                  notes: '',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <IndianRupee className="w-3 h-3" />
                              Receive / Credit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCreditModal({
                                  accountId: r.accountId,
                                  businessName: r.businessName,
                                  gstin: r.gstin,
                                  creditLimit: r.creditLimit !== null ? String(r.creditLimit) : '',
                                  creditDays: String(r.creditDays),
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-[11px] font-medium cursor-pointer"
                            >
                              GSTIN / Limit
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={ledgerPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredLedgers.length}
              onPageChange={setLedgerPage}
              label="parties"
            />
          </section>

          {/* Payment & Credit Note History */}
          <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-zinc-900">
              Recent Payments &amp; Credit Note Entries ({filteredPayments.length} · {activeRange.label})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Party</th>
                    <th className="py-2 pr-3 font-medium">Type &amp; Mode</th>
                    <th className="py-2 pr-3 font-medium text-right">Amount</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Ref / Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {paginatedPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono-num text-zinc-600">{p.paymentDate}</td>
                      <td className="py-2.5 pr-3 font-semibold text-zinc-900">{p.partyName}</td>
                      <td className="py-2.5 pr-3 text-zinc-700">
                        {p.entryType === 'CREDIT_NOTE'
                          ? 'Credit Note'
                          : p.entryType === 'OPENING_DUE'
                          ? 'Opening Due'
                          : `Payment (${p.paymentMode})`}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num font-bold text-zinc-900">
                        <button
                          type="button"
                          onClick={() =>
                            setCashDetailModal({
                              title: `${p.partyName} — Payment Details`,
                              subtitle: `Collected by ${p.collectedByName} on ${p.paymentDate}`,
                              rows: [p],
                            })
                          }
                          className="underline decoration-dotted hover:text-amber-800 cursor-pointer"
                          title="View order items & UPI screenshot"
                        >
                          {formatINR(p.amount)}
                        </button>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            p.verificationStatus === 'Verified'
                              ? 'bg-emerald-100 text-emerald-800'
                              : p.verificationStatus === 'Pending Verification'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {p.verificationStatus}
                        </span>
                      </td>
                      <td className="py-2.5 text-zinc-500">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{[p.referenceNo, p.notes].filter(Boolean).join(' · ') || '—'}</span>
                          {p.proofUrl && (
                            <button
                              type="button"
                              onClick={() => setInspectProofUrl(p.proofUrl || null)}
                              className="text-blue-800 underline font-medium cursor-pointer"
                            >
                              Screenshot
                            </button>
                          )}
                          {canVerifyPayments && p.verificationStatus === 'Pending Verification' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                    action: 'verify',
                                  });
                                  setNotice(`Verified ${p.paymentMode} receipt of ${formatINR(p.amount)} from ${p.partyName}.`);
                                }}
                                className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                    action: 'reject',
                                  });
                                  setNotice(`Marked pending collection from ${p.partyName} as Rejected.`);
                                }}
                                className="px-2 py-0.5 rounded border border-red-200 text-red-700 text-[10px] font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={paymentPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredPayments.length}
              onPageChange={setPaymentPage}
              label="entries"
            />
          </section>
        </div>
      )}

      {/* SUBTAB 3: COMPANY & GST SETTINGS */}
      {subTab === 'settings' && settingsDraft && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canEditAccounting || savingSettings) return;
            setSavingSettings(true);
            setErrorMsg(null);
            try {
              await callAccounting('/api/accounting/settings', 'PATCH', settingsDraft);
              setNotice('Company & GST billing settings saved.');
            } catch (err: any) {
              setErrorMsg(err?.message || 'Could not save billing settings.');
            } finally {
              setSavingSettings(false);
            }
          }}
          className="bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 space-y-4 max-w-3xl"
        >
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Company, GST &amp; Bank / UPI Details (Printed on Bills)
            </h3>
            <p className="text-xs text-zinc-500">
              {canEditAccounting
                ? 'Update GSTIN, address, bank details, UPI ID, default HSN & GST %.'
                : 'Read-only view — contact Accountant or Super Admin to edit.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Company Legal Name</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.companyName}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, companyName: e.target.value })
                }
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Company GSTIN</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.gstin}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, gstin: e.target.value })}
                placeholder="e.g. 27ABCDE1234F1Z5"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">State Name</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.stateName}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, stateName: e.target.value })
                }
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Billing Phone</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.phone}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, phone: e.target.value })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-zinc-600 mb-1">Registered Address</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.address}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, address: e.target.value })}
                placeholder="Full factory / office address printed on invoices"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Bank Name</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.bankName}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, bankName: e.target.value })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Account Number</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.accountNumber}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, accountNumber: e.target.value })
                }
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">IFSC Code</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.ifscCode}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, ifscCode: e.target.value })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">UPI ID</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.upiId}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, upiId: e.target.value })}
                placeholder="e.g. aienterprises@upi"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Default HSN Code</label>
              <input
                disabled={!canEditAccounting}
                value={settingsDraft.defaultHsn}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, defaultHsn: e.target.value })
                }
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Default GST %</label>
              <NumInput
                disabled={!canEditAccounting}
                decimal
                min={0}
                max={28}
                value={settingsDraft.defaultGstPct}
                onValueChange={(v) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    defaultGstPct: v,
                  })
                }
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num"
              />
            </div>

            <div className="sm:col-span-2 pt-2 border-t border-zinc-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">
                  B2C Series Prefix (Next: {String(settingsDraft.nextB2cInvoiceSeq ?? 1).padStart(4, '0')})
                </label>
                <input
                  disabled={!canEditAccounting}
                  value={settingsDraft.b2cInvoicePrefix ?? 'AIEB2C'}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, b2cInvoicePrefix: e.target.value })
                  }
                  placeholder="AIEB2C"
                  className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">
                  B2B Series Prefix (Next: {String(settingsDraft.nextB2bInvoiceSeq ?? 1).padStart(4, '0')})
                </label>
                <input
                  disabled={!canEditAccounting}
                  value={settingsDraft.b2bInvoicePrefix ?? 'AIEB2B'}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, b2bInvoicePrefix: e.target.value })
                  }
                  placeholder="AIEB2B"
                  className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">
                  New Series Start Date
                </label>
                <input
                  type="date"
                  disabled={!canEditAccounting}
                  value={settingsDraft.b2cB2bSeriesStartDate ?? '2027-01-01'}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, b2cB2bSeriesStartDate: e.target.value })
                  }
                  className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-zinc-50 font-mono-num"
                />
              </div>
              <p className="sm:col-span-3 text-[11px] text-zinc-500">
                Bills dated before <strong>{settingsDraft.b2cB2bSeriesStartDate ?? '2027-01-01'}</strong> use{' '}
                <code className="font-mono-num">{settingsDraft.invoicePrefix || 'INV-'}</code>. Starting{' '}
                <strong>{settingsDraft.b2cB2bSeriesStartDate ?? '2027-01-01'}</strong>, Retailers generate{' '}
                <code className="font-mono-num font-semibold text-zinc-800">
                  {(settingsDraft.b2cInvoicePrefix || 'AIEB2C') + '0001'}
                </code>{' '}
                and Wholesaler/Distributor/GSTIN parties generate{' '}
                <code className="font-mono-num font-semibold text-zinc-800">
                  {(settingsDraft.b2bInvoicePrefix || 'AIEB2B') + '0001'}
                </code>
                .
              </p>
            </div>
          </div>

          {canEditAccounting && (
            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Billing Settings'}
            </button>
          )}
        </form>
      )}

      {/* MODAL: CREATE / CONVERT INVOICE, ESTIMATE OR CHALLAN */}
      {draftModal && draftTotals && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs overflow-y-auto"
          onClick={() => setDraftModal(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (savingDoc) return;
              setSavingDoc(true);
              setErrorMsg(null);
              try {
                const res = await callAccounting<{ id: string; docNumber: string; deduplicated?: boolean }>(
                  '/api/accounting/invoices',
                  'POST',
                  draftModal
                );
                await onRefreshBootstrap?.();
                setDraftModal(null);
                setNotice(
                  res.deduplicated
                    ? `${DOC_TYPE_LABELS[draftModal.docType]} ${res.docNumber} was already saved (prevented duplicate).`
                    : `Created ${DOC_TYPE_LABELS[draftModal.docType]} ${res.docNumber}.`
                );
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not create billing document.');
              } finally {
                setSavingDoc(false);
              }
            }}
            className="w-full max-w-3xl bg-white rounded-2xl border border-zinc-200 p-5 sm:p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="w-5 h-5 text-amber-800" />
                <h3 className="font-display text-base font-bold text-zinc-900">
                  {draftModal.docType === 'TAX_INVOICE' && draftModal.taxMode === 'CGST_SGST_INCLUSIVE'
                    ? 'Create Tax Invoice (5% GST Included)'
                    : draftModal.docType === 'TAX_INVOICE' && draftModal.taxMode === 'NONE'
                    ? 'Create Tax Invoice (Excl. GST)'
                    : `Create ${DOC_TYPE_LABELS[draftModal.docType]}`}
                </h3>
                {draftModal.orderRef && (
                  <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono-num text-[11px] font-semibold">
                    {draftModal.orderRef}
                  </span>
                )}
                {draftModal.bookedByName && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[11px] font-medium">
                    Booked by {maskSuperadminDisplay(draftModal.bookedByName, activeRole)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDraftModal(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Document Type</label>
                <select
                  value={draftModal.docType}
                  onChange={(e) => {
                    const nextType = e.target.value as DocType;
                    const nextTax: TaxMode = nextType === 'TAX_INVOICE' ? 'CGST_SGST_INCLUSIVE' : 'NONE';
                    const defGst = overview?.settings.defaultGstPct ?? 5;
                    setDraftModal({
                      ...draftModal,
                      docType: nextType,
                      taxMode: nextTax,
                      items: draftModal.items.map((it) => ({
                        ...it,
                        gstPct: nextTax === 'NONE' ? 0 : it.gstPct || defGst,
                      })),
                    });
                  }}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50"
                >
                  <option value="TAX_INVOICE">Tax Invoice (Default 5% GST Incl.)</option>
                  <option value="CREDIT_NOTE">GST Credit Note (CN- · Sales Return)</option>
                  <option value="ESTIMATE">Estimate / Quotation</option>
                  <option value="CHALLAN">Delivery Challan</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">
                  GST Mode (Default: 5% Included)
                </label>
                <select
                  value={draftModal.taxMode}
                  onChange={(e) => {
                    const nextTax = e.target.value as TaxMode;
                    const defGst = overview?.settings.defaultGstPct ?? 5;
                    setDraftModal({
                      ...draftModal,
                      taxMode: nextTax,
                      items: draftModal.items.map((it) => ({
                        ...it,
                        gstPct: nextTax === 'NONE' ? 0 : it.gstPct || defGst,
                      })),
                    });
                  }}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50 font-medium"
                >
                  <option value="CGST_SGST_INCLUSIVE">5% GST Included in Order Amt (CGST 2.5% + SGST 2.5% · Default)</option>
                  <option value="IGST_INCLUSIVE">5% IGST Included (Inter-State)</option>
                  <option value="NONE">Exclusive of GST (Non-GST)</option>
                  <option value="CGST_SGST">Add 5% GST Extra on Top (CGST + SGST)</option>
                  <option value="IGST">Add 5% IGST Extra on Top (Inter-State)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Party / Outlet</label>
                <select
                  value={draftModal.accountId}
                  onChange={(e) => setDraftModal({ ...draftModal, accountId: e.target.value })}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50"
                >
                  {partyLedgers.map((a) => (
                    <option key={a.accountId} value={a.accountId}>
                      {a.businessName} ({a.zone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Doc Date</label>
                <input
                  type="date"
                  value={draftModal.docDate}
                  onChange={(e) => setDraftModal({ ...draftModal, docDate: e.target.value })}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50 font-mono-num"
                />
              </div>
            </div>

            {draftModal.docType === 'CREDIT_NOTE' && (
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs space-y-1">
                <label className="block font-semibold text-red-900">
                  Credit Note Reason (Mandatory for GSTR-1 CDNR) *
                </label>
                <input
                  required
                  value={draftModal.reason || ''}
                  onChange={(e) => setDraftModal({ ...draftModal, reason: e.target.value })}
                  placeholder="e.g. Damaged cartons returned / Rate adjustment on INV-0075"
                  className="w-full min-h-[36px] border border-red-200 rounded-lg px-2.5 bg-white"
                />
              </div>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {draftModal.items.map((it, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] text-zinc-500">Item &amp; Fragrance</label>
                    <input
                      value={it.itemName}
                      onChange={(e) => {
                        const next = [...draftModal.items];
                        next[idx] = { ...it, itemName: e.target.value };
                        setDraftModal({ ...draftModal, items: next });
                      }}
                      className="w-full min-h-[34px] border border-zinc-200 rounded-lg px-2 bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-zinc-50">HSN</label>
                    <input
                      value={it.hsnCode || '33074100'}
                      onChange={(e) => {
                        const next = [...draftModal.items];
                        next[idx] = { ...it, hsnCode: e.target.value };
                        setDraftModal({ ...draftModal, items: next });
                      }}
                      className="w-full min-h-[34px] border border-zinc-200 rounded-lg px-2 bg-white font-mono-num"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-zinc-500">Qty</label>
                    <NumInput
                      min={1}
                      value={it.qty}
                      onValueChange={(v) => {
                        const next = [...draftModal.items];
                        next[idx] = { ...it, qty: v };
                        setDraftModal({ ...draftModal, items: next });
                      }}
                      className="w-full min-h-[34px] border border-zinc-200 rounded-lg px-2 bg-white font-mono-num"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-zinc-500">Rate (₹)</label>
                    <NumInput
                      decimal
                      min={0}
                      value={it.rate}
                      onValueChange={(v) => {
                        const next = [...draftModal.items];
                        next[idx] = { ...it, rate: v };
                        setDraftModal({ ...draftModal, items: next });
                      }}
                      className="w-full min-h-[34px] border border-zinc-200 rounded-lg px-2 bg-white font-mono-num"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <div className="flex-1">
                      <label className="block text-[10px] text-zinc-500">GST%</label>
                      <NumInput
                        decimal
                        min={0}
                        max={28}
                        disabled={draftModal.taxMode === 'NONE'}
                        value={draftModal.taxMode === 'NONE' ? 0 : it.gstPct ?? 5}
                        onValueChange={(v) => {
                          const next = [...draftModal.items];
                          next[idx] = { ...it, gstPct: v };
                          setDraftModal({ ...draftModal, items: next });
                        }}
                        className="w-full min-h-[34px] border border-zinc-200 rounded-lg px-2 bg-white font-mono-num"
                      />
                    </div>
                    {draftModal.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftModal({
                            ...draftModal,
                            items: draftModal.items.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer mt-3"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const firstProd = bootstrapData.products[0];
                setDraftModal({
                  ...draftModal,
                  items: [
                    ...draftModal.items,
                    {
                      productId: firstProd?.id ?? null,
                      itemName: firstProd?.productName || 'Agarbatti Pack',
                      hsnCode: overview?.settings.defaultHsn || '33074100',
                      fragrance: firstProd?.fragrances?.[0] || 'Standard',
                      qty: 1,
                      unitLabel: 'Outer',
                      rate: Number(firstProd?.mrp || 0),
                      schemeApplied: 'Standard',
                      gstPct:
                        draftModal.taxMode === 'NONE'
                          ? 0
                          : overview?.settings.defaultGstPct ?? 5,
                    },
                  ],
                });
              }}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              + Add Line Item
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-100 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Extra Discount (₹)</label>
                <NumInput
                  decimal
                  min={0}
                  value={draftModal.discountAmount}
                  onValueChange={(v) =>
                    setDraftModal({
                      ...draftModal,
                      discountAmount: v,
                    })
                  }
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Freight / Packing (₹)</label>
                <NumInput
                  decimal
                  min={0}
                  value={draftModal.freightCharge}
                  onValueChange={(v) =>
                    setDraftModal({
                      ...draftModal,
                      freightCharge: v,
                    })
                  }
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 font-mono-num"
                />
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-0.5 text-right">
                <p className="text-[11px] text-zinc-600">
                  Taxable: <span className="font-mono-num">{formatINR(draftTotals.taxableAmount)}</span>
                  {draftModal.taxMode !== 'NONE' && (
                    <>
                      {' '}
                      · GST:{' '}
                      <span className="font-mono-num">
                        {formatINR(
                          draftTotals.cgstAmount + draftTotals.sgstAmount + draftTotals.igstAmount
                        )}
                      </span>
                    </>
                  )}
                </p>
                <p className="text-sm font-bold text-amber-950 font-mono-num">
                  Grand Total: {formatINR(draftTotals.grandTotal)}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDraftModal(null);
                  setErrorMsg(null);
                }}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDoc}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingDoc ? 'Saving...' : `Save ${DOC_TYPE_LABELS[draftModal.docType]}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECEIVE PAYMENT / CREDIT NOTE */}
      {payModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setPayModal(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (savingPay) return;
              setSavingPay(true);
              setErrorMsg(null);
              try {
                await callAccounting('/api/accounting/payments', 'POST', {
                  ...payModal,
                  amount: Number(payModal.amount) || 0,
                  proofDataUrl:
                    payModal.paymentMode === 'UPI' ? payModal.proofDataUrl || undefined : undefined,
                });
                setNotice(`Recorded ${payModal.entryType} of ${formatINR(payModal.amount || 0)} for ${payModal.partyName}.`);
                setPayModal(null);
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not save entry.');
              } finally {
                setSavingPay(false);
              }
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900">
                Record Receipt — {payModal.partyName}
              </h3>
              <button type="button" onClick={() => setPayModal(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Entry Type</label>
                <select
                  value={payModal.entryType}
                  onChange={(e) =>
                    setPayModal({
                      ...payModal,
                      entryType: e.target.value as 'PAYMENT' | 'CREDIT_NOTE' | 'OPENING_DUE',
                      paymentMode:
                        e.target.value === 'CREDIT_NOTE' ? 'Credit Note' : payModal.paymentMode,
                    })
                  }
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50"
                >
                  <option value="PAYMENT">Payment Received</option>
                  <option value="CREDIT_NOTE">Credit Note / Return</option>
                  <option value="OPENING_DUE">Opening Udhar Balance</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Mode</label>
                <select
                  value={payModal.paymentMode}
                  onChange={(e) =>
                    setPayModal({ ...payModal, paymentMode: e.target.value as any })
                  }
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-zinc-50"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="NEFT/IMPS">NEFT / IMPS</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Credit Note">Credit Note</option>
                  <option value="Adjustment">Adjustment</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Amount (₹) *</label>
                <input
                  required
                  type="text"
                  inputMode="decimal"
                  value={payModal.amount}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, true)) {
                      setPayModal({ ...payModal, amount: e.target.value });
                    }
                  }}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Date (IST)</label>
                <input
                  type="date"
                  value={payModal.paymentDate}
                  onChange={(e) => setPayModal({ ...payModal, paymentDate: e.target.value })}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 font-mono-num"
                />
              </div>
            </div>
            <input
              value={payModal.referenceNo}
              onChange={(e) => setPayModal({ ...payModal, referenceNo: e.target.value })}
              placeholder="UTR / Cheque / Receipt No (optional)"
              className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 text-xs"
            />
            <input
              value={payModal.notes}
              onChange={(e) => setPayModal({ ...payModal, notes: e.target.value })}
              placeholder="Notes / Return reason (optional)"
              className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 text-xs"
            />
            {payModal.paymentMode === 'UPI' && (
              <div className="space-y-1.5">
                <label className="w-full min-h-[38px] px-3 rounded-lg border border-dashed border-amber-300 bg-zinc-50 hover:bg-amber-50/40 text-xs font-medium text-zinc-700 flex items-center justify-center gap-2 cursor-pointer">
                  <Camera className="w-4 h-4 text-amber-800" />
                  <span>
                    {compressingPayProof
                      ? 'Compressing UPI screenshot...'
                      : payModal.proofDataUrl
                      ? `UPI Screenshot Ready (${payModal.proofKB} KB)`
                      : 'Attach UPI Payment Screenshot (Optional)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setCompressingPayProof(true);
                      try {
                        const res = await compressStorefrontPhoto(f);
                        setPayModal((prev) =>
                          prev ? { ...prev, proofDataUrl: res.dataUrl, proofKB: res.compressedKB } : prev
                        );
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Could not process screenshot.');
                      } finally {
                        setCompressingPayProof(false);
                      }
                    }}
                  />
                </label>
              </div>
            )}
            <button
              type="submit"
              disabled={savingPay}
              className="w-full min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
            >
              {savingPay ? 'Saving...' : 'Save Entry'}
            </button>
          </form>
        </div>
      )}

      {/* MODAL: PARTY GSTIN & CREDIT TERMS */}
      {creditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setCreditModal(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (savingCredit) return;
              setSavingCredit(true);
              setErrorMsg(null);
              try {
                await callAccounting(
                  `/api/accounting/accounts/${creditModal.accountId}/credit`,
                  'PATCH',
                  {
                    gstin: creditModal.gstin.trim(),
                    creditLimit: creditModal.creditLimit.trim(),
                    creditDays: Number(creditModal.creditDays) || 15,
                  }
                );
                setNotice(`Updated GSTIN & credit terms for ${creditModal.businessName}.`);
                setCreditModal(null);
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not update party credit terms.');
              } finally {
                setSavingCredit(false);
              }
            }}
            className="w-full max-w-sm bg-white rounded-2xl border border-zinc-200 p-5 space-y-3.5 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-zinc-900">
                Credit Terms — {creditModal.businessName}
              </h3>
              <button type="button" onClick={() => setCreditModal(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 mb-1">Party GSTIN (Optional)</label>
              <input
                value={creditModal.gstin}
                onChange={(e) => setCreditModal({ ...creditModal, gstin: e.target.value })}
                placeholder="27XXXXX..."
                className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 font-mono-num uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Credit Limit (₹)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={creditModal.creditLimit}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, true)) {
                      setCreditModal({ ...creditModal, creditLimit: e.target.value });
                    }
                  }}
                  placeholder="No limit"
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-600 mb-1">Credit Days</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={creditModal.creditDays}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, false)) {
                      setCreditModal({ ...creditModal, creditDays: e.target.value });
                    }
                  }}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 font-mono-num"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingCredit}
              className="w-full min-h-[40px] rounded-xl bg-amber-800 hover:bg-amber-900 text-white font-semibold cursor-pointer"
            >
              {savingCredit ? 'Saving...' : 'Save Credit Terms'}
            </button>
          </form>
        </div>
      )}

      {/* PRINTABLE A4 ENTERPRISE FMCG DOCUMENT MODAL + ISOLATED PRINT PORTAL */}
      {printDoc &&
        (() => {
          const totalOutersCount = printDoc.items.reduce(
            (sum, it) => sum + Number(it.qty || 0),
            0
          );
          const renderBillCopy = (copyLabel: 'CUSTOMER COPY' | 'OFFICE COPY') => (
            <div className="space-y-2 text-xs text-zinc-900 bg-white">
              {/* Enterprise Brand Header */}
              <div className="flex flex-wrap justify-between items-start gap-3 border-b-2 border-zinc-800 pb-2">
                <div className="flex items-start gap-2.5">
                  <img
                    src={companyLogoUrl}
                    alt="A I Enterprises"
                    className="w-11 h-11 object-contain rounded-lg border border-zinc-200 bg-white p-0.5 shrink-0"
                  />
                  <div className="space-y-0.5 leading-tight">
                    <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 leading-tight">
                      {overview?.settings.companyName || 'A I Enterprises'}
                    </h2>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      Bliss Premium Agarbatti
                    </p>
                    <p className="text-[11px] text-zinc-600 max-w-md">
                      {overview?.settings.address ||
                        'Chhatrapati Sambhajinagar, Maharashtra (GST State Code: 27)'}
                    </p>
                    <p className="text-[11px] text-zinc-600">
                      Web: aiienterprises.in · Email: sales@blisspremiumagarbatti.com
                      {overview?.settings.phone ? ` · Ph: ${overview.settings.phone}` : ''}
                    </p>
                    <p className="text-[11px] text-zinc-700 font-medium">
                      HSN: {overview?.settings.defaultHsn || '33074100'}
                      {overview?.settings.gstin ? ` · GSTIN: ${overview.settings.gstin}` : ''}
                    </p>
                  </div>
                </div>

                <div className="text-right space-y-0.5">
                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    <span className="px-2 py-0.5 rounded border border-zinc-800 bg-zinc-100 text-zinc-900 font-extrabold uppercase tracking-wider text-[10px]">
                      {copyLabel}
                    </span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded font-bold uppercase tracking-wider text-[10px] ${
                        printDoc.taxMode === 'NONE'
                          ? 'bg-zinc-900 text-white'
                          : 'bg-amber-800 text-white'
                      }`}
                    >
                      {printDoc.docType === 'TAX_INVOICE'
                        ? 'TAX INVOICE'
                        : DOC_TYPE_LABELS[printDoc.docType]}
                    </span>
                  </div>
                  <p className="font-mono-num font-bold text-sm text-zinc-900 pt-0.5">
                    {printDoc.docNumber}
                  </p>
                  <p className="text-[11px] text-zinc-700 font-mono-num">
                    <strong>Order Ref:</strong> {printDoc.orderRef || 'DIRECT'}
                  </p>
                  <p className="text-[11px] text-zinc-600 font-mono-num">
                    Date: {printDoc.docDate}
                    {printDoc.dueDate ? ` · Due: ${printDoc.dueDate}` : ''}
                  </p>
                </div>
              </div>

              {/* Bill To + Dispatch / Booking Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-zinc-50 p-3 rounded-xl border border-zinc-200">
                <div className="sm:col-span-2 space-y-0.5">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">
                    Bill To / Consignee ({printDoc.segment || (printDoc.partyTier === 'wholesaler' || printDoc.partyTier === 'distributor' ? 'B2B' : 'B2C')})
                  </p>
                  <p className="font-bold text-sm text-zinc-900">{printDoc.partyName}</p>
                  {printDoc.partyAddress && (
                    <p className="text-zinc-700 leading-snug">{printDoc.partyAddress}</p>
                  )}
                  <p className="text-zinc-600">
                    Zone: {printDoc.partyZone} · Ph: {printDoc.partyPhone}
                    {printDoc.partyGstin ? ` · GSTIN: ${printDoc.partyGstin}` : ''}
                  </p>
                </div>
                <div className="space-y-0.5 sm:border-l sm:border-zinc-200 sm:pl-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">
                    Order Metadata
                  </p>
                  <p className="text-zinc-800">
                    <strong>Booked By:</strong> {printDoc.bookedByName || 'Office / Direct'}
                  </p>
                  <p className="text-zinc-600">
                    <strong>Place of Supply:</strong> Maharashtra (27)
                  </p>
                  <p className="text-zinc-600">
                    <strong>Tax Regime:</strong>{' '}
                    {printDoc.taxMode === 'NONE'
                      ? 'Exclusive of GST (Non-GST)'
                      : printDoc.taxMode === 'IGST'
                      ? 'IGST (5% Extra)'
                      : printDoc.taxMode === 'CGST_SGST_INCLUSIVE'
                      ? '5% GST Included (CGST 2.5% + SGST 2.5%)'
                      : 'CGST + SGST (2.5% + 2.5% Extra)'}
                  </p>
                </div>
              </div>

              {/* Items Table */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left border-collapse border border-zinc-300">
                <thead>
                  <tr className="border-b border-zinc-300 bg-zinc-100 text-zinc-800">
                    <th className="py-1.5 px-2 border-r border-zinc-200">#</th>
                    <th className="py-1.5 px-2 border-r border-zinc-200">Product Description</th>
                    <th className="py-1.5 px-2 border-r border-zinc-200">HSN</th>
                    <th className="py-1.5 px-2 border-r border-zinc-200 text-right">Qty</th>
                    <th className="py-1.5 px-2 border-r border-zinc-200 text-right">Rate</th>
                    {printDoc.taxMode !== 'NONE' && (
                      <th className="py-1.5 px-2 border-r border-zinc-200 text-right">GST%</th>
                    )}
                    <th className="py-1.5 px-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {printDoc.items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="py-1.5 px-2 border-r border-zinc-200 font-mono-num">
                        {i + 1}
                      </td>
                      <td className="py-1.5 px-2 border-r border-zinc-200">
                        <span className="font-semibold text-zinc-900">{it.itemName}</span>
                        <span className="block text-[11px] text-zinc-500">
                          {it.fragrance}
                          {it.schemeApplied ? ` · ${it.schemeApplied}` : ''}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 border-r border-zinc-200 font-mono-num text-zinc-600">
                        {it.hsnCode || '33074100'}
                      </td>
                      <td className="py-1.5 px-2 border-r border-zinc-200 text-right font-mono-num">
                        {it.qty} {it.unitLabel || 'Outer'}
                      </td>
                      <td className="py-1.5 px-2 border-r border-zinc-200 text-right font-mono-num">
                        {formatINR(it.rate)}
                      </td>
                      {printDoc.taxMode !== 'NONE' && (
                        <td className="py-1.5 px-2 border-r border-zinc-200 text-right font-mono-num">
                          {it.gstPct}%
                        </td>
                      )}
                      <td className="py-1.5 px-2 text-right font-mono-num font-semibold">
                        {formatINR(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </div>

              {/* Total Summary Bar: Outers Count + Amount in Words */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold block">
                    Total Outers / Boxes
                  </span>
                  <span className="font-mono-num text-sm font-extrabold text-zinc-900">
                    {totalOutersCount} Outers
                  </span>
                </div>
                <div className="sm:col-span-2 sm:text-right">
                  <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold block">
                    Grand Total (In Words)
                  </span>
                  <span className="font-semibold text-zinc-900">
                    {amountInWordsINR(printDoc.grandTotal)}
                  </span>
                </div>
              </div>

              {/* Footer Grid: UPI QR + Bank Details + Tax Totals */}
              <div className="flex flex-wrap justify-between items-start gap-4 pt-1">
                <div className="flex items-start gap-3 max-w-md">
                  <div className="border border-zinc-300 rounded-xl p-1.5 bg-white text-center shrink-0">
                    <img
                      src={upiQrUrl}
                      alt="A I Enterprises UPI Payment QR"
                      className="w-20 h-20 object-contain"
                    />
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-zinc-600 mt-0.5">
                      Scan &amp; Pay UPI
                    </span>
                  </div>
                  <div className="space-y-0.5 text-zinc-600">
                    {overview?.settings.bankName && (
                      <p>
                        <strong>Bank:</strong> {overview.settings.bankName} · A/C:{' '}
                        {overview.settings.accountNumber} · IFSC: {overview.settings.ifscCode}
                      </p>
                    )}
                    {overview?.settings.upiId && (
                      <p>
                        <strong>UPI ID:</strong> {overview.settings.upiId}
                      </p>
                    )}
                    {printDoc.notes && (
                      <p>
                        <strong>Notes:</strong> {printDoc.notes}
                      </p>
                    )}
                    <p className="text-[10px] text-zinc-500 pt-0.5 leading-snug">
                      Terms: Goods once sold will not be taken back. Subject to Chhatrapati Sambhajinagar jurisdiction.
                    </p>
                  </div>
                </div>

                <div className="w-56 space-y-1 text-right font-mono-num ml-auto">
                  {printDoc.taxMode === 'CGST_SGST_INCLUSIVE' ? (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Taxable Value:</span>
                      <span>{formatINR(printDoc.taxableAmount)}</span>
                    </div>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Subtotal:</span>
                      <span>{formatINR(printDoc.subtotal)}</span>
                    </div>
                  )}
                  {printDoc.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount:</span>
                      <span>-{formatINR(printDoc.discountAmount)}</span>
                    </div>
                  )}
                  {printDoc.freightCharge > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Freight:</span>
                      <span>{formatINR(printDoc.freightCharge)}</span>
                    </div>
                  )}
                  {printDoc.taxMode !== 'NONE' && printDoc.cgstAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">CGST:</span>
                      <span>{formatINR(printDoc.cgstAmount)}</span>
                    </div>
                  )}
                  {printDoc.taxMode !== 'NONE' && printDoc.sgstAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">SGST:</span>
                      <span>{formatINR(printDoc.sgstAmount)}</span>
                    </div>
                  )}
                  {printDoc.taxMode !== 'NONE' && printDoc.igstAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">IGST:</span>
                      <span>{formatINR(printDoc.igstAmount)}</span>
                    </div>
                  )}
                  {printDoc.roundOff !== 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Round Off:</span>
                      <span>{printDoc.roundOff}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1.5 border-t-2 border-zinc-800 text-sm font-extrabold text-zinc-900">
                    <span>Grand Total:</span>
                    <span>{formatINR(printDoc.grandTotal)}</span>
                  </div>
                </div>
              </div>

              {/* Dual Signature Row */}
              <div className="grid grid-cols-2 gap-6 pt-3 mt-1 border-t border-zinc-200">
                <div className="pt-5 border-t border-dashed border-zinc-400 text-zinc-600">
                  <p className="font-semibold text-zinc-800">Receiver&apos;s Signature</p>
                  <p className="text-[10px] text-zinc-500">Shop Stamp / Sign with Date</p>
                </div>
                <div className="pt-5 border-t border-dashed border-zinc-400 text-right text-zinc-600">
                  <p className="font-bold text-zinc-900">For A I Enterprises</p>
                  <p className="text-[10px] text-zinc-500">Authorised Signatory</p>
                </div>
              </div>
            </div>
          );

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4"
              onClick={() => setPrintDoc(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-3xl max-h-[92dvh] flex flex-col bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden"
              >
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-2.5 bg-zinc-50 border-b border-zinc-200">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-zinc-800 block truncate">
                      A4 Bill Preview — {printDoc.docNumber}
                    </span>
                    <span className="text-[11px] text-zinc-500 hidden sm:block">
                      Opens Printer / Save as PDF directly for this single bill
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDirectPrintBill(printDoc)}
                      className="px-3.5 sm:px-4 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print / Save PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintDoc(null)}
                      className="px-3 py-2 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      aria-label="Close Preview"
                    >
                      <X className="w-3.5 h-3.5" />
                      Close
                    </button>
                  </div>
                </div>

                    <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 bg-zinc-100/70">
                      <div className="bg-white border border-zinc-200 rounded-xl p-3.5 sm:p-5 shadow-xs max-w-[700px] mx-auto space-y-4">
                        {renderBillCopy('CUSTOMER COPY')}
                        <div className="relative py-2 flex items-center justify-center">
                          <div className="w-full border-t-2 border-dashed border-zinc-400" />
                          <span className="absolute bg-white px-3 text-[10px] font-bold tracking-widest text-zinc-500 uppercase">
                            ------ Cut Here ------
                          </span>
                        </div>
                        {renderBillCopy('OFFICE COPY')}
                      </div>
                    </div>
              </div>
            </div>
          );
        })()}

      {editingOrderTarget && (
        <OrderRateApprovalModal
          order={editingOrderTarget}
          products={bootstrapData.products}
          canOverrideDelivered={canSuperOverrideDelivered}
          onClose={() => setEditingOrderTarget(null)}
          onSave={async ({
            orderId,
            items,
            remarks,
            rateChangeReason,
            approve,
            syncInvoiceAction,
            extraCollectedAmount,
            extraCollectedMode,
            extraCollectionDate,
            verifyExtraPayment,
          }) => {
            await callAccounting(`/api/orders/${orderId}`, 'PATCH', {
              items,
              remarks,
              rateChangeReason,
              approve,
              syncInvoiceAction,
              extraCollectedAmount,
              extraCollectedMode,
              extraCollectionDate,
              verifyExtraPayment,
            });
            await onRefreshBootstrap?.();
            setNotice(
              editingOrderTarget.dispatchStatus === 'Delivered'
                ? `Post-Delivery Override saved for ${editingOrderTarget.accountName}.`
                : approve
                ? `Updated & approved rates for ${editingOrderTarget.accountName}.`
                : `Updated line rates for ${editingOrderTarget.accountName}.`
            );
          }}
        />
      )}

      {cashDetailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setCashDetailModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  {cashDetailModal.title}
                </h3>
                <p className="text-xs text-zinc-500">{cashDetailModal.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setCashDetailModal(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cashDetailModal.rows.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                No matching payment receipts found in this range.
              </p>
            ) : (
              <div className="space-y-3">
                {cashDetailModal.rows.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-zinc-900">
                          {p.partyName}{' '}
                          <span className="font-normal text-zinc-500">({p.partyZone})</span>
                        </p>
                        <p className="text-[11px] text-zinc-500 font-mono-num">
                          Receipt Date: {p.paymentDate} · Collector: {p.collectedByName}
                          {p.orderDate ? ` · Order Date: ${p.orderDate}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono-num text-sm font-bold text-zinc-900">
                          {formatINR(p.amount)}{' '}
                          <span className="text-[11px] font-semibold text-zinc-600">
                            ({p.paymentMode})
                          </span>
                        </p>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            p.verificationStatus === 'Verified'
                              ? 'bg-emerald-100 text-emerald-800'
                              : p.verificationStatus === 'Pending Verification'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {p.verificationStatus}
                        </span>
                      </div>
                    </div>

                    {p.orderItemsSummary && (
                      <div className="rounded-lg bg-white border border-zinc-200 px-3 py-2 text-[11px] text-zinc-700 space-y-0.5">
                        <p className="font-semibold text-zinc-900">
                          Order Items{p.orderTotalAmount != null ? ` (Order Total: ${formatINR(p.orderTotalAmount)})` : ''}:
                        </p>
                        <p>{p.orderItemsSummary}</p>
                      </div>
                    )}

                    {(p.referenceNo || p.notes) && (
                      <p className="text-[11px] text-zinc-600">
                        <strong>Ref / Notes:</strong> {[p.referenceNo, p.notes].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {p.proofUrl ? (
                        <button
                          type="button"
                          onClick={() => setInspectProofUrl(p.proofUrl || null)}
                          className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-50 cursor-pointer"
                        >
                          <img
                            src={p.proofUrl}
                            alt="UPI Screenshot"
                            className="h-8 w-8 rounded object-cover border border-zinc-200"
                          />
                          View Full UPI Screenshot
                        </button>
                      ) : (
                        <span className="text-[11px] text-zinc-400">
                          {p.paymentMode === 'UPI' ? 'No screenshot attached' : 'Cash / Bank entry'}
                        </span>
                      )}

                      {canVerifyPayments && p.verificationStatus === 'Pending Verification' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                action: 'verify',
                              });
                              setCashDetailModal(null);
                              setNotice(`Verified ${p.paymentMode} receipt of ${formatINR(p.amount)} from ${p.partyName}.`);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Verify {p.paymentMode}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await callAccounting(`/api/accounting/payments/${p.id}/verify`, 'PATCH', {
                                action: 'reject',
                              });
                              setCashDetailModal(null);
                              setNotice(`Rejected pending collection from ${p.partyName}.`);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {inspectProofUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setInspectProofUrl(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-3 max-w-md w-full space-y-2"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-zinc-700">UPI Payment Receipt Screenshot</span>
              <button
                type="button"
                onClick={() => setInspectProofUrl(null)}
                className="p-1 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={inspectProofUrl}
              alt="UPI payment receipt"
              className="w-full max-h-[70vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
