import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Languages,
  LayoutList,
  Lock,
  MapPin,
  Package,
  Phone,
  QrCode,
  Search,
  Table2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import { BootstrapPayload, OrderRecord, UserRole } from '../types';
import {
  buildGoogleMapsNavUrl,
  calculateSankrantiOffer,
  haversineMeters,
  maskSuperadminDisplay,
  resolveOrderSankrantiEnabled,
} from '../utils/crmLogic';
import { acquireAccurateGps } from '../utils/gps';
import { compressStorefrontPhoto } from '../utils/imageCompress';
import {
  toMarathiText,
  translateDeliveryStatusMr,
  translateModeMr,
  translateTierMr,
} from '../utils/deliveryMarathi';
import { DateRangePreset, formatINR, formatTimeIST, resolveDateRange } from '../utils/istDate';
import upiQrUrl from '../assets/upi-qr.jpg';
import { isValidNumericDraft } from './NumInput';
import { DateRangeBar } from './DateRangeBar';
import { PaginationBar } from './PaginationBar';
import { EditableOrderTarget, OrderRateApprovalModal } from './OrderRateApprovalModal';

export type DeliveryFetchQuery = string | { date?: string; dateFrom?: string; dateTo?: string };

interface DeliveryViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onFetchOrdersByDate?: (query: DeliveryFetchQuery) => Promise<OrderRecord[]>;
  onEditOrder?: (orderId: string, payload: any) => Promise<void>;
  onApproveOrder?: (orderId: string) => Promise<void>;
  onUpdateDeliveryStatus: (
    orderId: string,
    status: 'Dispatched' | 'Delivered' | 'Rescheduled' | 'Cancelled',
    collection?: {
      collectedAmount?: number;
      collectedMode?: 'Cash' | 'UPI' | 'Cheque';
      collectionNote?: string;
      proofDataUrl?: string;
      reason?: string;
      rescheduledDate?: string;
      cancelLinkedInvoice?: boolean;
      customerAskedGstBill?: boolean;
      billGivenAtDelivery?: boolean;
    }
  ) => Promise<void>;
  onUpdateAccountLocation?: (
    accountId: string,
    latitude: number,
    longitude: number
  ) => Promise<void>;
  onCreateTrip?: (payload: {
    tripDate: string;
    zoneName: string;
    driverId?: string;
    vehicleNo?: string;
    orderIds: string[];
  }) => Promise<any>;
  onHandoverTrip?: (
    tripId: string,
    payload: {
      actualCashHanded?: number;
      handoverNotes?: string;
      verify?: boolean;
    }
  ) => Promise<any>;
}

type SortMode = 'shop' | 'address' | 'recent' | 'date_desc';

function shiftISTDate(dateIST: string, deltaDays: number): string {
  const parts = dateIST.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateIST;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return d.toISOString().slice(0, 10);
}

export const DeliveryView: React.FC<DeliveryViewProps> = ({
  data,
  activeRole,
  actualRole,
  onFetchOrdersByDate,
  onEditOrder,
  onApproveOrder,
  onUpdateDeliveryStatus,
  onUpdateAccountLocation,
  onCreateTrip,
  onHandoverTrip,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [repFilter, setRepFilter] = useState('All');
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('today');
  const [rangeMonthStr, setRangeMonthStr] = useState<string>(() => data.dateIST.slice(0, 7));
  const [rangeCustomFrom, setRangeCustomFrom] = useState<string>(() => data.dateIST);
  const [rangeCustomTo, setRangeCustomTo] = useState<string>(() => data.dateIST);
  const [dateOrders, setDateOrders] = useState<OrderRecord[] | null>(null);
  const [loadingDate, setLoadingDate] = useState(false);
  const [sortBy, setSortBy] = useState<SortMode>('shop');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dispatchModalOrder, setDispatchModalOrder] = useState<OrderRecord | null>(null);
  const [dispatchChecked, setDispatchChecked] = useState(false);
  const [dispatchNote, setDispatchNote] = useState('');
  const [deliverModalOrder, setDeliverModalOrder] = useState<OrderRecord | null>(null);
  const [collectionChoice, setCollectionChoice] = useState<'paid' | 'credit'>('paid');
  const [collectedAmount, setCollectedAmount] = useState<string>('');
  const [collectedMode, setCollectedMode] = useState<'Cash' | 'UPI' | 'Cheque'>('Cash');
  const [collectionNote, setCollectionNote] = useState<string>('');
  const [upiProof, setUpiProof] = useState<{ dataUrl: string; compressedKB: number } | null>(null);
  const [compressingProof, setCompressingProof] = useState(false);
  const [updateShopPin, setUpdateShopPin] = useState(false);
  const [askedGstBill, setAskedGstBill] = useState<boolean | null>(null);
  const [billGiven, setBillGiven] = useState<boolean | null>(null);
  const [cancelReschedTarget, setCancelReschedTarget] = useState<{
    order: OrderRecord;
    mode: 'Cancelled' | 'Rescheduled';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [cancelLinkedInvoice, setCancelLinkedInvoice] = useState(false);
  const [rescheduledDateInput, setRescheduledDateInput] = useState(() => shiftISTDate(data.dateIST, 1));
  const [editingOrderTarget, setEditingOrderTarget] = useState<EditableOrderTarget | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showUpiQr, setShowUpiQr] = useState(false);
  const [returnedQtyMap, setReturnedQtyMap] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('');
  const [showTripModal, setShowTripModal] = useState(false);
  const [tripForm, setTripForm] = useState({ zoneName: 'All', driverId: '', vehicleNo: '' });
  const [selectedTripOrderIds, setSelectedTripOrderIds] = useState<string[]>([]);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [handoverDrafts, setHandoverDrafts] = useState<Record<string, { cash: string; notes: string }>>({});
  const [orderPage, setOrderPage] = useState(1);
  const [marathiMode, setMarathiMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bliss_delivery_lang') === 'mr';
    } catch {
      return false;
    }
  });
  const toggleMarathiMode = (next: boolean) => {
    setMarathiMode(next);
    try {
      localStorage.setItem('bliss_delivery_lang', next ? 'mr' : 'en');
    } catch {
      // Ignore storage errors
    }
  };
  const mr = marathiMode;
  const mt = (en: string, mrText: string) => (mr ? mrText : en);
  const mDyn = (txt: string | null | undefined) => toMarathiText(txt, mr);

  useEffect(() => {
    setRangePreset('today');
    setRangeMonthStr(data.dateIST.slice(0, 7));
    setRangeCustomFrom(data.dateIST);
    setRangeCustomTo(data.dateIST);
    setDateOrders(null);
  }, [data.dateIST]);

  const activeRange = useMemo(
    () =>
      resolveDateRange(rangePreset, data.dateIST, rangeMonthStr, rangeCustomFrom, rangeCustomTo),
    [rangePreset, data.dateIST, rangeMonthStr, rangeCustomFrom, rangeCustomTo]
  );
  const selectedDate =
    activeRange.dateFrom === activeRange.dateTo
      ? activeRange.dateTo
      : `${activeRange.dateFrom}_to_${activeRange.dateTo}`;
  const activeRangeLabel = activeRange.label;

  const fetchActiveRange = async (
    nextPreset: DateRangePreset,
    nextMonth = rangeMonthStr,
    nextFrom = rangeCustomFrom,
    nextTo = rangeCustomTo
  ) => {
    const resolved = resolveDateRange(nextPreset, data.dateIST, nextMonth, nextFrom, nextTo);
    const isPureToday =
      resolved.dateFrom === data.dateIST && resolved.dateTo === data.dateIST;
    if (isPureToday) {
      setDateOrders(null);
      return;
    }
    if (!onFetchOrdersByDate) return;
    setLoadingDate(true);
    setErrorMsg(null);
    try {
      const query: DeliveryFetchQuery =
        resolved.dateFrom === resolved.dateTo
          ? resolved.dateFrom
          : { dateFrom: resolved.dateFrom, dateTo: resolved.dateTo };
      const list = await onFetchOrdersByDate(query);
      setDateOrders(list);
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not load orders for ${resolved.label}.`);
    } finally {
      setLoadingDate(false);
    }
  };

  const reloadCurrentPeriod = async () => {
    if (activeRange.dateFrom === data.dateIST && activeRange.dateTo === data.dateIST) {
      return;
    }
    await fetchActiveRange(rangePreset, rangeMonthStr, rangeCustomFrom, rangeCustomTo);
  };

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';
  const canMarkDispatched =
    !isReadOnlyMonitor &&
    ['dispatch', 'superadmin', 'marketing_coordinator'].includes(activeRole);
  const canMarkDelivered =
    !isReadOnlyMonitor && ['delivery', 'superadmin', 'marketing_coordinator'].includes(activeRole);
  const canCancelOrReschedule =
    !isReadOnlyMonitor && ['delivery', 'superadmin', 'marketing_coordinator'].includes(activeRole);
  const canReschedule =
    canCancelOrReschedule ||
    (activeRole === 'owner' && ['owner', 'superadmin'].includes(actualRole));
  const canReopenCancelledToReschedule =
    (activeRole === 'superadmin' || activeRole === 'owner') &&
    ['superadmin', 'owner'].includes(actualRole);
  const canReverseDelivered = !isReadOnlyMonitor && actualRole === 'superadmin';
  const canSuperOverrideDelivered =
    !isReadOnlyMonitor &&
    ['superadmin', 'marketing_coordinator'].includes(actualRole) &&
    ['superadmin', 'marketing_coordinator'].includes(activeRole);
  const canReviewRates =
    (activeRole === 'owner' || !isReadOnlyMonitor) &&
    [
      'superadmin',
      'marketing_coordinator',
      'marketing_manager',
      'marketing_manager_2',
      'sales_manager',
      'accountant',
      'owner',
    ].includes(activeRole);
  const showActionColumn =
    canMarkDispatched ||
    canMarkDelivered ||
    canCancelOrReschedule ||
    canReschedule ||
    canSuperOverrideDelivered ||
    canReviewRates;

  const baseOrders = useMemo(() => {
    if (activeRange.dateFrom !== activeRange.dateTo) {
      return dateOrders ?? [];
    }
    const target = activeRange.dateTo;
    if (target !== data.dateIST && dateOrders !== null) {
      return dateOrders.filter(
        (o) =>
          o.orderDate === target ||
          (o.dispatchStatus === 'Rescheduled' && o.rescheduledDate === target)
      );
    }
    if (data.deliveryOrders && data.deliveryOrders.length > 0) {
      return data.deliveryOrders.filter(
        (o) =>
          o.orderDate === target ||
          (o.dispatchStatus === 'Rescheduled' && o.rescheduledDate === target)
      );
    }
    return data.orders.filter(
      (o) =>
        o.visitOutcome === 'Order Booked' &&
        (o.orderDate === target ||
          (o.dispatchStatus === 'Rescheduled' && o.rescheduledDate === target))
    );
  }, [activeRange.dateFrom, activeRange.dateTo, data.dateIST, data.deliveryOrders, data.orders, dateOrders]);

  const zones = useMemo(() => {
    const s = new Set<string>(['All']);
    baseOrders.forEach((o) => {
      if (o.accountZone) s.add(o.accountZone);
    });
    return Array.from(s);
  }, [baseOrders]);

  const repsInOrders = useMemo(() => {
    const map = new Map<string, string>();
    baseOrders.forEach((o) => {
      if (o.salesRepId) map.set(o.salesRepId, o.repName);
    });
    return Array.from(map.entries());
  }, [baseOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = baseOrders.filter((o) => {
      if (zoneFilter !== 'All' && o.accountZone !== zoneFilter) return false;
      if (statusFilter !== 'All' && o.dispatchStatus !== statusFilter) return false;
      if (repFilter !== 'All' && o.salesRepId !== repFilter) return false;
      if (q) {
        const itemsText = o.items
          .map((i) => `${i.productName || ''} ${i.fragrance}`)
          .join(' ')
          .toLowerCase();
        return (
          o.accountName.toLowerCase().includes(q) ||
          (o.accountContactPerson || '').toLowerCase().includes(q) ||
          (o.accountAddress || '').toLowerCase().includes(q) ||
          o.accountZone.toLowerCase().includes(q) ||
          o.accountPhone.toLowerCase().includes(q) ||
          o.repName.toLowerCase().includes(q) ||
          itemsText.includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'shop') {
        const cmp = a.accountName.localeCompare(b.accountName);
        if (cmp !== 0) return cmp;
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (sortBy === 'address') {
        const zCmp = a.accountZone.localeCompare(b.accountZone);
        if (zCmp !== 0) return zCmp;
        const addrCmp = (a.accountAddress || '').localeCompare(b.accountAddress || '');
        if (addrCmp !== 0) return addrCmp;
        return a.accountName.localeCompare(b.accountName);
      }
      if (sortBy === 'date_desc') {
        const dCmp = b.orderDate.localeCompare(a.orderDate);
        if (dCmp !== 0) return dCmp;
        return b.createdAt.localeCompare(a.createdAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [baseOrders, zoneFilter, statusFilter, repFilter, searchQuery, sortBy]);

  const cancelledOrRescheduledOrders = useMemo(
    () =>
      baseOrders.filter(
        (o) => o.dispatchStatus === 'Cancelled' || o.dispatchStatus === 'Rescheduled'
      ),
    [baseOrders]
  );

  const totalOuters = useMemo(
    () =>
      filteredOrders.reduce(
        (sum, o) => sum + o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0),
        0
      ),
    [filteredOrders]
  );

  const totalAmount = useMemo(
    () =>
      filteredOrders
        .filter((o) => o.dispatchStatus !== 'Cancelled')
        .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0),
    [filteredOrders]
  );

  const cashTally = useMemo(() => {
    let deliveredValue = 0;
    let cashCollected = 0;
    let upiCollected = 0;
    let chequeCollected = 0;
    let otherCollected = 0;
    let cancelledValue = 0;
    let rescheduledValue = 0;
    let rateVariance = 0;
    for (const o of filteredOrders) {
      const amt = Number(o.totalAmount || 0);
      const orig = Number(o.originalTotalAmount ?? o.totalAmount ?? 0);
      if (o.dispatchStatus === 'Cancelled') {
        cancelledValue += amt;
        continue;
      }
      rateVariance += amt - orig;
      if (o.dispatchStatus === 'Rescheduled') {
        rescheduledValue += amt;
        continue;
      }
      if (o.dispatchStatus === 'Delivered') {
        deliveredValue += amt;
        const paid = Number(o.collectedAmount || 0);
        const mode = (o.collectedMode || '').toLowerCase();
        if (paid > 0) {
          if (mode.includes('upi')) upiCollected += paid;
          else if (mode.includes('cheque')) chequeCollected += paid;
          else if (mode.includes('cash')) cashCollected += paid;
          else otherCollected += paid;
        }
      }
    }
    const totalCollected = cashCollected + upiCollected + chequeCollected + otherCollected;
    const creditOrPending = Math.max(0, deliveredValue - totalCollected);
    return {
      deliveredValue,
      cashCollected,
      upiCollected,
      chequeCollected,
      totalCollected,
      creditOrPending,
      cancelledValue,
      rescheduledValue,
      rateVariance,
    };
  }, [filteredOrders]);

  const readyCount = filteredOrders.filter(
    (o) =>
      o.dispatchStatus === 'Pending' ||
      o.dispatchStatus === 'Dispatched' ||
      o.dispatchStatus === 'Rescheduled'
  ).length;
  const deliveredCount = filteredOrders.filter((o) => o.dispatchStatus === 'Delivered').length;

  useEffect(() => {
    setOrderPage(1);
  }, [zoneFilter, statusFilter, repFilter, searchQuery, sortBy, activeRange.dateFrom, activeRange.dateTo]);

  const DELIVERY_PAGE_SIZE = 15;
  const paginatedOrders = useMemo(
    () =>
      filteredOrders.slice(
        (orderPage - 1) * DELIVERY_PAGE_SIZE,
        orderPage * DELIVERY_PAGE_SIZE
      ),
    [filteredOrders, orderPage]
  );

  const packingSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        skuName: string;
        fragrance: string;
        pendingOuters: number;
        dispatchedOuters: number;
        deliveredOuters: number;
        totalOuters: number;
        totalAmount: number;
      }
    >();
    for (const o of filteredOrders) {
      if (o.dispatchStatus === 'Cancelled') continue;
      for (const it of o.items) {
        const skuName = it.productName || `SKU #${it.productId}`;
        const frag = it.fragrance || 'Standard';
        const qty = Number(it.qtyOuters || 0);
        const amt = Number(it.lineTotal || 0);
        const key = `${skuName}|||${frag}`;
        const row = map.get(key) || {
          skuName,
          fragrance: frag,
          pendingOuters: 0,
          dispatchedOuters: 0,
          deliveredOuters: 0,
          totalOuters: 0,
          totalAmount: 0,
        };
        if (o.dispatchStatus === 'Pending') row.pendingOuters += qty;
        else if (o.dispatchStatus === 'Dispatched') row.dispatchedOuters += qty;
        else if (o.dispatchStatus === 'Delivered') row.deliveredOuters += qty;
        row.totalOuters += qty;
        row.totalAmount += amt;
        map.set(key, row);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.skuName.localeCompare(b.skuName) || a.fragrance.localeCompare(b.fragrance)
    );
  }, [filteredOrders]);

  const packingTotals = useMemo(() => {
    const base = packingSummary.reduce(
      (acc, p) => ({
        pending: acc.pending + p.pendingOuters,
        dispatched: acc.dispatched + p.dispatchedOuters,
        delivered: acc.delivered + p.deliveredOuters,
        totalOuters: acc.totalOuters + p.totalOuters,
        totalAmount: acc.totalAmount + p.totalAmount,
      }),
      { pending: 0, dispatched: 0, delivered: 0, totalOuters: 0, totalAmount: 0 }
    );
    const sankrantiEnabled = data.sankrantiOfferEnabled !== false;
    const totalFreeLatkanPcs = filteredOrders.reduce((sum, o) => {
      if (o.dispatchStatus === 'Cancelled') return sum;
      return (
        sum +
        calculateSankrantiOffer(
          o.accountType,
          o.orderDate,
          o.items,
          resolveOrderSankrantiEnabled(o.applySankrantiOffer, sankrantiEnabled)
        ).totalFreeLatkanPcs
      );
    }, 0);
    return { ...base, totalFreeLatkanPcs };
  }, [packingSummary, filteredOrders, data.sankrantiOfferEnabled]);

  const handleDownloadPackingExcel = async () => {
    if (packingSummary.length === 0 || exporting) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };
      const totalStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#fef3c7',
        textColor: '#18181b',
      };
      const headers: Row = [
        { value: 'Date (IST)', type: String, ...headerStyle },
        { value: 'Product / SKU Name', type: String, ...headerStyle },
        { value: 'Fragrance', type: String, ...headerStyle },
        { value: 'Pending to Load (Outers)', type: String, ...headerStyle },
        { value: 'Dispatched (Outers)', type: String, ...headerStyle },
        { value: 'Delivered (Outers)', type: String, ...headerStyle },
        { value: 'Total Outers', type: String, ...headerStyle },
        { value: 'Total Value (INR)', type: String, ...headerStyle },
      ];
      const rows: Row[] = packingSummary.map((p) => [
        { value: selectedDate, type: String },
        { value: p.skuName, type: String, fontWeight: 'bold' as const },
        { value: p.fragrance, type: String },
        { value: p.pendingOuters, type: Number },
        { value: p.dispatchedOuters, type: Number },
        { value: p.deliveredOuters, type: Number },
        { value: p.totalOuters, type: Number, fontWeight: 'bold' as const },
        { value: p.totalAmount, type: Number, format: '#,##0.00' },
      ]);
      const grandRow: Row = [
        { value: 'GRAND TOTAL', type: String, ...totalStyle },
        { value: `${packingSummary.length} Item Variants`, type: String, ...totalStyle },
        { value: '', type: String, ...totalStyle },
        { value: packingTotals.pending, type: Number, ...totalStyle },
        { value: packingTotals.dispatched, type: Number, ...totalStyle },
        { value: packingTotals.delivered, type: Number, ...totalStyle },
        { value: packingTotals.totalOuters, type: Number, ...totalStyle },
        { value: packingTotals.totalAmount, type: Number, format: '#,##0.00', ...totalStyle },
      ];
      const bonusRows: Row[] =
        packingTotals.totalFreeLatkanPcs > 0
          ? [
              [
                { value: selectedDate, type: String, backgroundColor: '#ecfdf5' },
                {
                  value: 'FREE BONUS: 20g Latkan Pieces (Makar Sankranti Offer)',
                  type: String,
                  fontWeight: 'bold' as const,
                  backgroundColor: '#ecfdf5',
                  textColor: '#065f46',
                },
                {
                  value: 'Pack Extra Loose Pcs',
                  type: String,
                  backgroundColor: '#ecfdf5',
                  textColor: '#065f46',
                },
                { value: '', type: String, backgroundColor: '#ecfdf5' },
                { value: '', type: String, backgroundColor: '#ecfdf5' },
                { value: '', type: String, backgroundColor: '#ecfdf5' },
                {
                  value: `${packingTotals.totalFreeLatkanPcs} Pcs FREE`,
                  type: String,
                  fontWeight: 'bold' as const,
                  backgroundColor: '#ecfdf5',
                  textColor: '#065f46',
                },
                { value: 0, type: Number, format: '#,##0.00', backgroundColor: '#ecfdf5' },
              ],
            ]
          : [];
      const sheets: Sheet<File>[] = [
        {
          sheet: 'Total Items to Dispatch',
          data: [headers, ...rows, ...bonusRows, grandRow],
          stickyRowsCount: 1,
          columns: [
            { width: 14 },
            { width: 28 },
            { width: 22 },
            { width: 22 },
            { width: 18 },
            { width: 18 },
            { width: 14 },
            { width: 18 },
          ],
        },
      ];
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets).toFile(`bliss-total-items-to-dispatch-${selectedDate}.xlsx`);
      setNotice(
        `Downloaded Total Items to Dispatch Excel for ${selectedDate} (${packingSummary.length} variants, ${packingTotals.totalOuters} total outers).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate Packing Summary Excel.');
    } finally {
      setExporting(false);
    }
  };

  const getMapUrl = (o: OrderRecord): string | null => {
    const lat = o.accountLat ?? o.checkinLat;
    const lng = o.accountLng ?? o.checkinLng;
    if (lat !== null && lng !== null) {
      return buildGoogleMapsNavUrl(lat, lng);
    }
    return null;
  };

  const getAltOrderMapLink = (o: OrderRecord): { url: string; distMeters: number } | null => {
    if (
      o.accountLat === null ||
      o.accountLng === null ||
      o.checkinLat === null ||
      o.checkinLng === null
    ) {
      return null;
    }
    const dist = Math.round(haversineMeters(o.accountLat, o.accountLng, o.checkinLat, o.checkinLng));
    if (dist <= 150) return null;
    return { url: buildGoogleMapsNavUrl(o.checkinLat, o.checkinLng), distMeters: dist };
  };

  const handleStatusUpdate = async (
    order: OrderRecord,
    status: 'Dispatched' | 'Delivered' | 'Rescheduled' | 'Cancelled',
    collection?: {
      collectedAmount?: number;
      collectedMode?: 'Cash' | 'UPI' | 'Cheque';
      collectionNote?: string;
      proofDataUrl?: string;
      reason?: string;
      rescheduledDate?: string;
      cancelLinkedInvoice?: boolean;
      customerAskedGstBill?: boolean;
      billGivenAtDelivery?: boolean;
      returnedItems?: Array<{ productId: number; fragrance: string; returnedQty: number }>;
      returnReason?: string;
    },
    fixPinOnDeliver = false
  ) => {
    setBusyId(order.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onUpdateDeliveryStatus(order.id, status, collection);
      let pinNote = '';
      if (status === 'Delivered' && fixPinOnDeliver && onUpdateAccountLocation) {
        try {
          const pin = await acquireAccurateGps({ targetAccuracyMeters: 25, maxWaitMs: 4500 });
          await onUpdateAccountLocation(order.accountId, pin.lat, pin.lng);
          pinNote = ` · Shop GPS updated (±${pin.accuracyMeters}m).`;
        } catch {
          pinNote = ' · Could not update shop GPS (weak GPS signal).';
        }
      }
      await reloadCurrentPeriod();
      setNotice(
        (collection?.collectedAmount && collection.collectedAmount > 0
          ? `Order for "${order.accountName}" marked Delivered (${collection.collectedMode} ${formatINR(collection.collectedAmount)} logged for Accountant verification).`
          : status === 'Rescheduled'
          ? `Order for "${order.accountName}" rescheduled to ${collection?.rescheduledDate || 'next route'} (${collection?.reason}).`
          : status === 'Cancelled'
          ? `Order for "${order.accountName}" cancelled (${collection?.reason}).`
          : `Order for "${order.accountName}" marked as ${status}.`) + pinNote
      );
      setDeliverModalOrder(null);
      setDispatchModalOrder(null);
      setCancelReschedTarget(null);
      setCollectedAmount('');
      setCollectedMode('Cash');
      setCollectionNote('');
      setUpiProof(null);
      setUpdateShopPin(false);
      setAskedGstBill(null);
      setBillGiven(null);
      setActionReason('');
      setCancelLinkedInvoice(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update delivery status.');
    } finally {
      setBusyId(null);
    }
  };

  const openDispatchChecklist = (order: OrderRecord) => {
    setDispatchModalOrder(order);
    setDispatchChecked(false);
    setDispatchNote('');
    setErrorMsg(null);
  };

  const openDeliverPrompt = (order: OrderRecord) => {
    setDeliverModalOrder(order);
    setCollectionChoice('paid');
    setCollectedAmount(String(Math.round(Number(order.totalAmount || 0)) || ''));
    setCollectedMode('Cash');
    setCollectionNote('');
    setUpiProof(null);
    setShowUpiQr(false);
    setReturnedQtyMap({});
    setReturnReason('');
    setUpdateShopPin(false);
    setAskedGstBill(null);
    setBillGiven(null);
    setErrorMsg(null);
  };

  const openCancelOrReschedule = (order: OrderRecord, mode: 'Cancelled' | 'Rescheduled') => {
    setCancelReschedTarget({ order, mode });
    setActionReason('');
    setCancelLinkedInvoice(false);
    setRescheduledDateInput(shiftISTDate(data.dateIST, 1));
    setErrorMsg(null);
  };

  const handleDownloadExcel = async (mode: 'shop' | 'address') => {
    if (filteredOrders.length === 0 || exporting) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const sortedForExport = [...filteredOrders].sort((a, b) => {
        if (mode === 'address') {
          const z = a.accountZone.localeCompare(b.accountZone);
          if (z !== 0) return z;
          const ad = (a.accountAddress || '').localeCompare(b.accountAddress || '');
          if (ad !== 0) return ad;
          return a.accountName.localeCompare(b.accountName);
        }
        const s = a.accountName.localeCompare(b.accountName);
        if (s !== 0) return s;
        return a.accountZone.localeCompare(b.accountZone);
      });

      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };

      const orderHeaders: Row = [
        { value: 'Order Date (IST)', type: String, ...headerStyle },
        { value: 'Status', type: String, ...headerStyle },
        { value: 'Shop / Outlet Name', type: String, ...headerStyle },
        { value: 'Tier', type: String, ...headerStyle },
        { value: 'Contact Person', type: String, ...headerStyle },
        { value: 'Phone', type: String, ...headerStyle },
        { value: 'Zone / Area', type: String, ...headerStyle },
        { value: 'Full Shop Address', type: String, ...headerStyle },
        { value: 'GPS Coordinates', type: String, ...headerStyle },
        { value: 'Booked By (Rep)', type: String, ...headerStyle },
        { value: 'Total Outers', type: String, ...headerStyle },
        { value: 'Free Latkan Pcs (Sankranti)', type: String, ...headerStyle },
        { value: 'Ordered Items', type: String, ...headerStyle },
        { value: 'Order Amount (INR)', type: String, ...headerStyle },
        { value: 'Remarks', type: String, ...headerStyle },
      ];

      const orderRows: Row[] = sortedForExport.map((o) => {
        const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
        const sankrantiEnabled = data.sankrantiOfferEnabled !== false;
        const freeLatkan = calculateSankrantiOffer(
          o.accountType,
          o.orderDate,
          o.items,
          resolveOrderSankrantiEnabled(o.applySankrantiOffer, sankrantiEnabled)
        ).totalFreeLatkanPcs;
        const itemsSummary = o.items
          .map((it) => `${it.productName || `SKU #${it.productId}`} (${it.fragrance}) x ${it.qtyOuters}`)
          .join('; ');
        const lat = o.accountLat ?? o.checkinLat;
        const lng = o.accountLng ?? o.checkinLng;
        const gpsStr = lat !== null && lng !== null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : '';
        return [
          { value: o.orderDate, type: String },
          { value: o.dispatchStatus, type: String },
          { value: o.accountName, type: String },
          { value: o.accountType.toUpperCase(), type: String },
          { value: o.accountContactPerson || '', type: String },
          { value: o.accountPhone, type: String },
          { value: o.accountZone, type: String },
          { value: o.accountAddress || '', type: String, wrap: true },
          { value: gpsStr, type: String },
          { value: o.repName, type: String },
          { value: outers, type: Number },
          { value: freeLatkan, type: Number },
          { value: itemsSummary, type: String, wrap: true },
          { value: Number(o.totalAmount || 0), type: Number, format: '#,##0.00' },
          { value: o.remarks || '', type: String, wrap: true },
        ];
      });

      const totalOrderOutersAll = sortedForExport.reduce(
        (sum, o) => sum + o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0),
        0
      );
      const totalFreeLatkanAll = sortedForExport.reduce(
        (sum, o) =>
          o.dispatchStatus === 'Cancelled'
            ? sum
            : sum +
              calculateSankrantiOffer(
                o.accountType,
                o.orderDate,
                o.items,
                resolveOrderSankrantiEnabled(o.applySankrantiOffer, data.sankrantiOfferEnabled !== false)
              ).totalFreeLatkanPcs,
        0
      );
      const totalOrderAmountAll = sortedForExport.reduce(
        (sum, o) => sum + Number(o.totalAmount || 0),
        0
      );
      const orderTotalStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#fef3c7',
        textColor: '#18181b',
      };
      const orderTotalRow: Row = [
        { value: `TOTAL (${sortedForExport.length} Orders)`, type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
        { value: totalOrderOutersAll, type: Number, ...orderTotalStyle },
        { value: totalFreeLatkanAll, type: Number, ...orderTotalStyle },
        { value: 'ALL ITEMS TOTAL', type: String, ...orderTotalStyle },
        { value: totalOrderAmountAll, type: Number, format: '#,##0.00', ...orderTotalStyle },
        { value: '', type: String, ...orderTotalStyle },
      ];

      const itemHeaders: Row = [
        { value: 'Order Date (IST)', type: String, ...headerStyle },
        { value: 'Shop / Outlet Name', type: String, ...headerStyle },
        { value: 'Zone / Area', type: String, ...headerStyle },
        { value: 'Full Shop Address', type: String, ...headerStyle },
        { value: 'Phone', type: String, ...headerStyle },
        { value: 'SKU Name', type: String, ...headerStyle },
        { value: 'Fragrance', type: String, ...headerStyle },
        { value: 'Qty Outers', type: String, ...headerStyle },
        { value: 'Rate (INR)', type: String, ...headerStyle },
        { value: 'Scheme', type: String, ...headerStyle },
        { value: 'Line Total (INR)', type: String, ...headerStyle },
        { value: 'Status', type: String, ...headerStyle },
      ];

      const itemRows: Row[] = [];
      const packingSummary = new Map<
        string,
        { skuName: string; fragrance: string; totalOuters: number; totalValue: number }
      >();
      for (const o of sortedForExport) {
        for (const it of o.items) {
          const skuName = it.productName || `SKU #${it.productId}`;
          const qty = Number(it.qtyOuters || 0);
          const lineTot = Number(it.lineTotal || 0);
          itemRows.push([
            { value: o.orderDate, type: String },
            { value: o.accountName, type: String },
            { value: o.accountZone, type: String },
            { value: o.accountAddress || '', type: String, wrap: true },
            { value: o.accountPhone, type: String },
            { value: skuName, type: String },
            { value: it.fragrance, type: String },
            { value: qty, type: Number },
            { value: Number(it.appliedRate || 0), type: Number, format: '#,##0.00' },
            { value: it.schemeApplied || 'Standard', type: String },
            { value: lineTot, type: Number, format: '#,##0.00' },
            { value: o.dispatchStatus, type: String },
          ]);

          const key = `${skuName}|||${it.fragrance}`;
          const cur = packingSummary.get(key) || {
            skuName,
            fragrance: it.fragrance,
            totalOuters: 0,
            totalValue: 0,
          };
          cur.totalOuters += qty;
          cur.totalValue += lineTot;
          packingSummary.set(key, cur);
        }
      }

      const packingRows: Row[] = [];
      if (packingSummary.size > 0) {
        packingRows.push([{ value: '', type: String }]);
        packingRows.push([
          { value: 'DISPATCH PACKING TOTALS (PRODUCT-WISE OUTERS)', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: 'SKU Name', type: String, ...orderTotalStyle },
          { value: 'Fragrance', type: String, ...orderTotalStyle },
          { value: 'Total Outers', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: 'Total Amount (INR)', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
        ]);
        const sortedSummary = Array.from(packingSummary.values()).sort(
          (a, b) => a.skuName.localeCompare(b.skuName) || a.fragrance.localeCompare(b.fragrance)
        );
        let grandPackOuters = 0;
        let grandPackAmount = 0;
        for (const p of sortedSummary) {
          grandPackOuters += p.totalOuters;
          grandPackAmount += p.totalValue;
          packingRows.push([
            { value: selectedDate, type: String },
            { value: '', type: String },
            { value: '', type: String },
            { value: '', type: String },
            { value: '', type: String },
            { value: p.skuName, type: String, fontWeight: 'bold' as const },
            { value: p.fragrance, type: String },
            { value: p.totalOuters, type: Number, fontWeight: 'bold' as const },
            { value: '', type: String },
            { value: '', type: String },
            { value: p.totalValue, type: Number, format: '#,##0.00' },
            { value: 'Pack Total', type: String },
          ]);
        }
        packingRows.push([
          { value: 'GRAND TOTAL TO DISPATCH', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: `${sortedSummary.length} Product Variants`, type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: grandPackOuters, type: Number, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
          { value: grandPackAmount, type: Number, format: '#,##0.00', ...orderTotalStyle },
          { value: '', type: String, ...orderTotalStyle },
        ]);
        if (totalFreeLatkanAll > 0) {
          packingRows.push([
            { value: 'MAKAR SANKRANTI BONUS', type: String, backgroundColor: '#ecfdf5', textColor: '#065f46', fontWeight: 'bold' as const },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: 'FREE 20g Latkan Pieces (Retailers)', type: String, backgroundColor: '#ecfdf5', textColor: '#065f46', fontWeight: 'bold' as const },
            { value: 'Assorted / Scheme', type: String, backgroundColor: '#ecfdf5', textColor: '#065f46' },
            { value: `${totalFreeLatkanAll} Pcs FREE`, type: String, backgroundColor: '#ecfdf5', textColor: '#065f46', fontWeight: 'bold' as const },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: '', type: String, backgroundColor: '#ecfdf5' },
            { value: 0, type: Number, format: '#,##0.00', backgroundColor: '#ecfdf5' },
            { value: 'Pack Loose Extra', type: String, backgroundColor: '#ecfdf5', textColor: '#065f46' },
          ]);
        }
      }

      const sheets: Sheet<File>[] = [
        {
          sheet: mode === 'address' ? 'Address-Wise Orders' : 'Shop-Wise Orders',
          data: [orderHeaders, ...orderRows, orderTotalRow],
          stickyRowsCount: 1,
          columns: [
            { width: 14 },
            { width: 12 },
            { width: 28 },
            { width: 13 },
            { width: 18 },
            { width: 14 },
            { width: 18 },
            { width: 38 },
            { width: 20 },
            { width: 22 },
            { width: 12 },
            { width: 22 },
            { width: 42 },
            { width: 16 },
            { width: 28 },
          ],
        },
        {
          sheet: 'SKU Item Breakdown',
          data: [itemHeaders, ...itemRows, ...packingRows],
          stickyRowsCount: 1,
          columns: [
            { width: 14 },
            { width: 28 },
            { width: 18 },
            { width: 36 },
            { width: 14 },
            { width: 24 },
            { width: 22 },
            { width: 11 },
            { width: 12 },
            { width: 24 },
            { width: 15 },
            { width: 12 },
          ],
        },
      ];

      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const suffix = mode === 'address' ? 'address-wise' : 'shop-wise';
      const fileLabel = selectedDate;
      await writeXlsxFile(sheets).toFile(`bliss-delivery-orders-${fileLabel}-${suffix}.xlsx`);
      setNotice(`Downloaded ${suffix} Excel sheet for ${activeRangeLabel} (${sortedForExport.length} orders, ${totalOrderOutersAll} outers).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate Excel file.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Language Selector Banner (English / मराठी) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-amber-950">
          <Languages className="w-4 h-4 text-amber-800 shrink-0" />
          <span className="font-semibold">
            {mt('Delivery Sheet Language / डिलिव्हरी पेज भाषा:', 'डिलिव्हरी पेज भाषा (मराठी मोड चालू):')}
          </span>
          <span className="hidden sm:inline text-amber-800">
            {mt('Switch to Marathi for shop names & all buttons', 'सर्व दुकानांची नावे, पत्ता व बटणे मराठीत दिसत आहेत')}
          </span>
        </div>
        <div className="inline-flex rounded-xl bg-white border border-amber-200 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => toggleMarathiMode(false)}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
              !mr ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => toggleMarathiMode(true)}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
              mr ? 'bg-amber-800 text-white' : 'text-zinc-700 hover:bg-amber-50'
            }`}
          >
            मराठी
          </button>
        </div>
      </div>

      {/* Top Delivery Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">{mt('Orders in Route List', 'यादीतील एकूण ऑर्डर्स')}</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-zinc-900">
            {filteredOrders.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {totalOuters} {mt('total outers', 'एकूण आउटर')}
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">{mt('Pending / Out for Delivery', 'डिलिव्हरी बाकी / रवाना')}</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-amber-800">
            {readyCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{mt('Awaiting delivery completion', 'डिलिव्हरी पूर्ण होणे बाकी')}</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">{mt('Delivered', 'डिलिव्हर झाल्या')}</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-emerald-700">
            {deliveredCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{mt('Completed shop drops', 'दुकानात माल पोहोचला')}</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">{mt('Total Order Value', 'एकूण ऑर्डर रक्कम')}</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-zinc-900">
            {formatINR(totalAmount)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{mt('Excludes Cancelled orders', 'रद्द ऑर्डर्स वगळून')}</p>
        </div>
      </section>

      {/* Delivery Cash & Rate/Cancel Reconciliation Bar */}
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-bold text-emerald-950">
            {mt('Delivery Cash & Collection Tally', 'डिलिव्हरी कॅश व वसुली हिशोब')} ({activeRangeLabel})
          </p>
          <p className="text-[11px] text-zinc-600">
            {mt('Uses finalized Manager rates; Cancelled & Rescheduled orders are excluded from cash expected.', 'अंतिम मंजूर रेटनुसार; रद्द व पुढच्या तारखेच्या ऑर्डर्स हिशोबातून वगळल्या आहेत.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 font-mono-num">
          <div>
            <span className="text-[10px] uppercase text-zinc-500 block">{mt('Delivered Value', 'डिलिव्हर रक्कम')}</span>
            <strong className="text-zinc-900">{formatINR(cashTally.deliveredValue)}</strong>
          </div>
          <div>
            <span className="text-[10px] uppercase text-zinc-500 block">{mt('Cash', 'रोख (Cash)')}</span>
            <strong className="text-emerald-800">{formatINR(cashTally.cashCollected)}</strong>
          </div>
          <div>
            <span className="text-[10px] uppercase text-zinc-500 block">UPI</span>
            <strong className="text-blue-800">{formatINR(cashTally.upiCollected)}</strong>
          </div>
          {cashTally.chequeCollected > 0 && (
            <div>
              <span className="text-[10px] uppercase text-zinc-500 block">{mt('Cheque', 'चेक')}</span>
              <strong className="text-zinc-800">{formatINR(cashTally.chequeCollected)}</strong>
            </div>
          )}
          <div>
            <span className="text-[10px] uppercase text-zinc-500 block">{mt('Credit / Udhar', 'उधार / बाकी')}</span>
            <strong className="text-amber-800">{formatINR(cashTally.creditOrPending)}</strong>
          </div>
          {cashTally.cancelledValue > 0 && (
            <div>
              <span className="text-[10px] uppercase text-zinc-500 block">{mt('Cancelled (-)', 'रद्द (-)')}</span>
              <strong className="text-red-700">-{formatINR(cashTally.cancelledValue)}</strong>
            </div>
          )}
          {cashTally.rescheduledValue > 0 && (
            <div>
              <span className="text-[10px] uppercase text-zinc-500 block">{mt('Rescheduled', 'पुढची तारीख')}</span>
              <strong className="text-purple-800">{formatINR(cashTally.rescheduledValue)}</strong>
            </div>
          )}
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {rangePreset === 'today' && (data.deliveryBacklogCount || 0) > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{data.deliveryBacklogCount} earlier Approved order(s)</strong> from the last 14 days are still Pending / Dispatched / Rescheduled.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setRangePreset('7_days');
              fetchActiveRange('7_days');
            }}
            className="px-3 py-1 rounded-lg bg-amber-800 hover:bg-amber-900 text-white font-semibold text-[11px] cursor-pointer"
          >
            View Last 7 Days
          </button>
        </div>
      )}

      {cancelledOrRescheduledOrders.length > 0 && (
        <section className="bg-white border border-red-200/80 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-red-900 flex items-center gap-1.5">
                <XCircle className="w-4 h-4 text-red-700" />
                {mt('Cancelled & Rescheduled Orders', 'रद्द व पुढच्या तारखेच्या ऑर्डर्स')} ({cancelledOrRescheduledOrders.length}) — {mt('Cash & Stock Reconciliation', 'रोख व स्टॉक हिशोब')}
              </h3>
              <p className="text-[11px] text-zinc-500">
                {mt('Shows every cancelled or rescheduled order with its mandatory reason for cash tallying.', 'कॅश हिशोबासाठी सर्व रद्द आणि पुढील तारखेच्या ऑर्डर्स कारणासह दाखवल्या आहेत.')}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {cancelledOrRescheduledOrders.map((co) => (
              <div
                key={`cr-${co.id}`}
                className={`rounded-xl border p-3 text-xs space-y-1 ${
                  co.dispatchStatus === 'Rescheduled'
                    ? 'border-purple-200 bg-purple-50/60'
                    : 'border-red-200 bg-red-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-zinc-900">
                      {mDyn(co.accountName)}{' '}
                      <span className="font-normal text-zinc-500">({mDyn(co.accountZone)})</span>
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {mt('Booked', 'बुक तारीख')} {co.orderDate} · {mt('Rep:', 'प्रतिनिधी:')} {mDyn(co.repName)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-block px-2 py-0.5 rounded font-semibold text-[11px] ${
                        co.dispatchStatus === 'Rescheduled'
                          ? 'bg-purple-100 text-purple-900'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {co.dispatchStatus === 'Rescheduled'
                        ? `${mt('Rescheduled', 'पुढची तारीख')}${co.rescheduledDate ? ` → ${co.rescheduledDate}` : ''}`
                        : mt('Cancelled', 'रद्द')}
                    </span>
                    <p className="font-mono-num font-bold text-zinc-800 mt-0.5">
                      {formatINR(co.totalAmount)}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-700 bg-white/80 rounded-lg px-2.5 py-1.5 border border-zinc-200/70">
                  <strong>{mt('Reason:', 'कारण:')}</strong> {mDyn(co.dispatchReason || mt('Reason recorded in audit log', 'कारण लॉगमध्ये नोंदवले आहे'))}
                </p>
                {co.dispatchStatus === 'Cancelled' && canReopenCancelledToReschedule && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      disabled={busyId === co.id}
                      onClick={() => openCancelOrReschedule(co, 'Rescheduled')}
                      className="px-2.5 py-1 rounded-lg border border-purple-300 bg-white hover:bg-purple-100 text-purple-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CalendarClock className="w-3 h-3" />
                      Re-open &amp; Reschedule
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter, Sort & Excel Download Toolbar */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900">
              {mt('Shop-Wise & Address-Wise Delivery Orders', 'दुकान-निहाय व पत्ता-निहाय डिलिव्हरी ऑर्डर्स')}
            </h2>
            <p className="text-xs text-zinc-500">
              {mt('Showing bookings for', 'ऑर्डर तारीख:')} <strong>{activeRangeLabel}</strong> · {mt('Includes full address, phone, GPS & SKU totals', 'पूर्ण पत्ता, फोन, मॅप लोकेशन आणि एकूण माल')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={packingSummary.length === 0 || exporting}
              onClick={handleDownloadPackingExcel}
              title={
                packingSummary.length === 0
                  ? 'No items to dispatch for current selection'
                  : 'Download SKU + Fragrance total outers packing sheet'
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-4 h-4" />
              {mt('Excel (Total Items)', 'एक्सेल (एकूण माल)')}
            </button>
            <button
              type="button"
              disabled={filteredOrders.length === 0 || exporting}
              onClick={() => handleDownloadExcel('shop')}
              title={filteredOrders.length === 0 ? 'No booked orders match current filters' : 'Download Shop-Wise Excel route sheet'}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {mt('Excel (Shop-Wise)', 'एक्सेल (दुकान-निहाय)')}
            </button>
            <button
              type="button"
              disabled={filteredOrders.length === 0 || exporting}
              onClick={() => handleDownloadExcel('address')}
              title={filteredOrders.length === 0 ? 'No booked orders match current filters' : 'Download Address-Wise Excel route sheet'}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {mt('Excel (Address-Wise)', 'एक्सेल (पत्ता-निहाय)')}
            </button>
          </div>
        </div>

        {((data.deliveryTrips || []).length > 0 || (canMarkDispatched && onCreateTrip)) && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-950 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-indigo-700" />
                  Route Trip Batches &amp; EOD Cash Handover ({(data.deliveryTrips || []).length})
                </h3>
                <p className="text-[11px] text-indigo-900/75">
                  Group approved orders by driver/vehicle and reconcile end-of-day cash handover.
                </p>
              </div>
              {canMarkDispatched && onCreateTrip && (
                <button
                  type="button"
                  onClick={() => {
                    const eligible = baseOrders.filter(
                      (o) =>
                        o.dispatchStatus !== 'Cancelled' &&
                        o.approvalStatus !== 'Pending Approval' &&
                        !o.deliveryTripId
                    );
                    setSelectedTripOrderIds(eligible.map((o) => o.id));
                    setTripForm({
                      zoneName: zoneFilter,
                      driverId: data.users.find((u) => u.role === 'delivery' && u.isActive)?.id || '',
                      vehicleNo: '',
                    });
                    setShowTripModal(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-semibold cursor-pointer"
                >
                  + Create Route Batch
                </button>
              )}
            </div>
            {(data.deliveryTrips || []).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {(data.deliveryTrips || []).map((tr) => {
                  const draft = handoverDrafts[tr.id] || {
                    cash: tr.actualCashHanded !== null ? String(tr.actualCashHanded) : String(tr.expectedCash || ''),
                    notes: tr.handoverNotes || '',
                  };
                  const canVerifyTrip = ['superadmin', 'marketing_coordinator', 'accountant', 'owner'].includes(activeRole);
                  return (
                    <div key={tr.id} className="rounded-xl border border-indigo-200/80 bg-white p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-num font-bold text-zinc-900">{tr.tripCode}</span>
                          <span className="ml-1.5 text-[11px] text-zinc-600">
                            · {tr.driverName} {tr.vehicleNo ? `(${tr.vehicleNo})` : ''} · {tr.zoneName}
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          tr.status === 'Handed Over'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}>
                          {tr.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-600 font-mono-num">
                        Trip Value: <strong>{formatINR(tr.expectedCash)}</strong>
                        {tr.actualCashHanded !== null ? ` · Handed Over: ${formatINR(tr.actualCashHanded)}` : ''}
                        {tr.verifiedByName ? ` · Verified by ${maskSuperadminDisplay(tr.verifiedByName, activeRole)}` : ''}
                      </p>
                      {tr.status !== 'Handed Over' && onHandoverTrip && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <input
                            value={draft.cash}
                            onChange={(e) =>
                              setHandoverDrafts((prev) => ({ ...prev, [tr.id]: { ...draft, cash: e.target.value } }))
                            }
                            placeholder="Cash handed ₹"
                            className="w-28 min-h-[32px] border border-zinc-200 rounded-lg px-2 text-xs font-mono-num"
                          />
                          <input
                            value={draft.notes}
                            onChange={(e) =>
                              setHandoverDrafts((prev) => ({ ...prev, [tr.id]: { ...draft, notes: e.target.value } }))
                            }
                            placeholder="Return cartons / EOD note"
                            className="flex-1 min-w-[120px] min-h-[32px] border border-zinc-200 rounded-lg px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await onHandoverTrip(tr.id, {
                                actualCashHanded: Number(draft.cash || 0),
                                handoverNotes: draft.notes,
                                verify: canVerifyTrip,
                              });
                              setNotice(canVerifyTrip ? `Verified EOD handover for ${tr.tripCode}.` : `Submitted cash handover for ${tr.tripCode}.`);
                            }}
                            className="px-2.5 min-h-[32px] rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            {canVerifyTrip ? 'Verify EOD' : 'Submit EOD'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {packingSummary.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-amber-950 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-amber-800" />
                  {mt('Total Items to Be Dispatched', 'डिस्पॅचसाठी एकूण माल')} ({packingTotals.totalOuters} {mt('Outers', 'आउटर')} · {packingSummary.length} {mt('Variants', 'प्रकार')}
                  {packingTotals.totalFreeLatkanPcs > 0
                    ? ` · +${packingTotals.totalFreeLatkanPcs} ${mt('FREE Latkan Pcs', 'मोफत लटकन पीस')}`
                    : ''}
                  )
                </h3>
                <p className="text-[11px] text-amber-900/80">
                  {mt('Combined product-wise totals across filtered shops so Dispatch can pull exact stock at once.', 'सर्व दुकानांचा एकत्रित माल हिशोब — गोदामातून एकाच वेळी काढण्यासाठी.')}
                </p>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownloadPackingExcel}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {mt('Download Items Excel', 'माल एक्सेल डाउनलोड')}
              </button>
            </div>

            <div className="overflow-x-auto bg-white rounded-lg border border-amber-200/80 px-3">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2 pr-3 font-medium">{mt('Product / SKU', 'प्रॉडक्ट / प्रकार')}</th>
                    <th className="py-2 pr-3 font-medium">{mt('Fragrance', 'सुगंध')}</th>
                    <th className="py-2 pr-3 font-medium text-right">{mt('Pending to Load', 'लोडिंग बाकी')}</th>
                    <th className="py-2 pr-3 font-medium text-right">{mt('Dispatched', 'डिस्पॅच झाले')}</th>
                    <th className="py-2 pr-3 font-medium text-right">{mt('Delivered', 'डिलिव्हर झाले')}</th>
                    <th className="py-2 font-medium text-right">{mt('Total Outers', 'एकूण आउटर')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {packingSummary.map((p) => (
                    <tr key={`${p.skuName}-${p.fragrance}`} className="hover:bg-zinc-50/60">
                      <td className="py-2 pr-3 font-semibold text-zinc-900">{mDyn(p.skuName)}</td>
                      <td className="py-2 pr-3 text-zinc-700">{mDyn(p.fragrance)}</td>
                      <td className="py-2 pr-3 text-right font-mono-num font-bold text-amber-800">
                        {p.pendingOuters}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num text-blue-700">
                        {p.dispatchedOuters}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num text-emerald-700">
                        {p.deliveredOuters}
                      </td>
                      <td className="py-2 text-right font-mono-num font-bold text-zinc-900">
                        {p.totalOuters} {mt('outers', 'आउटर')}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {packingTotals.totalFreeLatkanPcs > 0 && (
                    <tr className="border-t border-emerald-200 bg-emerald-50 font-semibold text-emerald-900">
                      <td colSpan={5} className="py-2 pr-3">
                        {mt('Makar Sankranti Offer Bonus (20g Latkan Pieces — pack extra for retailers)', 'मकर संक्रांती ऑफर बोनस (२० ग्रॅम लटकन पीस — रिटेलरसाठी वेगळे पॅक करा)')}
                      </td>
                      <td className="py-2 text-right font-mono-num font-bold text-emerald-800">
                        +{packingTotals.totalFreeLatkanPcs} {mt('Pcs FREE', 'पीस मोफत')}
                      </td>
                    </tr>
                  )}
                  <tr className="border-t border-zinc-200 bg-zinc-50 font-bold text-zinc-900">
                    <td colSpan={2} className="py-2 pr-3">
                      {mt('Grand Total', 'एकूण')} ({packingSummary.length} {mt('Items', 'प्रकार')})
                    </td>
                    <td className="py-2 pr-3 text-right font-mono-num text-amber-900">
                      {packingTotals.pending}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono-num text-blue-800">
                      {packingTotals.dispatched}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono-num text-emerald-800">
                      {packingTotals.delivered}
                    </td>
                    <td className="py-2 text-right font-mono-num">
                      {packingTotals.totalOuters} {mt('outers', 'आउटर')}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={mt('Search shop, zone, phone, SKU...', 'दुकान, परिसर, फोन किंवा माल शोधा...')}
              className="w-full min-h-[40px] pl-9 pr-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:bg-white focus:outline-none focus:border-amber-700"
            />
          </div>

          <div className="lg:col-span-4 flex flex-wrap items-center gap-1.5">
            <DateRangeBar
              preset={rangePreset}
              monthStr={rangeMonthStr}
              customFrom={rangeCustomFrom}
              customTo={rangeCustomTo}
              maxDate={data.dateIST}
              loading={loadingDate}
              onChange={({ preset, monthStr, customFrom, customTo }) => {
                const nm = monthStr ?? rangeMonthStr;
                const nf = customFrom ?? rangeCustomFrom;
                const nt = customTo ?? rangeCustomTo;
                setRangePreset(preset);
                if (monthStr !== undefined) setRangeMonthStr(monthStr);
                if (customFrom !== undefined) setRangeCustomFrom(customFrom);
                if (customTo !== undefined) setRangeCustomTo(customTo);
                fetchActiveRange(preset, nm, nf, nt);
              }}
            />
          </div>

          <select
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
            aria-label="Filter by sales rep"
          >
            <option value="All">{mt('All Sales Reps', 'सर्व सेल्स प्रतिनिधी')}</option>
            {repsInOrders.map(([id, name]) => (
              <option key={id} value={id}>
                {mDyn(name)}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortMode)}
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
            aria-label="Sort orders"
          >
            <option value="shop">{mt('Sort: Shop Name (A-Z)', 'क्रम: दुकानाचे नाव')}</option>
            <option value="address">{mt('Sort: Zone & Address', 'क्रम: परिसर व पत्ता')}</option>
            <option value="date_desc">{mt('Sort: Order Date (Latest)', 'क्रम: नवीन तारीख')}</option>
            <option value="recent">{mt('Sort: Newest First', 'क्रम: ताजी ऑर्डर आधी')}</option>
          </select>

          <div className="lg:col-span-2 inline-flex p-1 bg-zinc-100 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              {mt('Table', 'तक्ता')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'cards' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              {mt('Cards', 'कार्ड्स')}
            </button>
          </div>
        </div>

        {/* Zone & Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-zinc-100">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-medium text-zinc-500 mr-1">{mt('Zone:', 'परिसर:')}</span>
            {zones.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoneFilter(z)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  zoneFilter === z
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {z === 'All' ? mt('All', 'सर्व') : mDyn(z)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {['All', 'Pending', 'Dispatched', 'Delivered', 'Rescheduled', 'Cancelled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-amber-800 text-white'
                    : 'bg-zinc-50 border border-zinc-200 text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {translateDeliveryStatusMr(st, mr)}
              </button>
            ))}
          </div>
        </div>

        {/* Orders List: Table or Cards */}
        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            {mt('No booked orders match your filters.', 'निवडलेल्या फिल्टरनुसार कोणतीही ऑर्डर सापडली नाही.')}
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">{mt('Shop & Contact', 'दुकान व संपर्क')}</th>
                  <th className="py-2.5 pr-4 font-medium">{mt('Zone & Full Address', 'परिसर व पूर्ण पत्ता')}</th>
                  <th className="py-2.5 pr-4 font-medium">{mt('Items & Rep', 'माल व सेल्स प्रतिनिधी')}</th>
                  <th className="py-2.5 pr-4 font-medium text-right">{mt('Amount', 'रक्कम')}</th>
                  <th className="py-2.5 pr-4 font-medium">{mt('Status', 'स्थिती')}</th>
                  {showActionColumn && <th className="py-2.5 font-medium text-right">{mt('Action', 'कृती')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {loadingDate ? (
                  <tr>
                    <td colSpan={showActionColumn ? 6 : 5} className="py-8 text-center text-zinc-500">
                      Loading route orders for {activeRangeLabel}...
                    </td>
                  </tr>
                ) : paginatedOrders.map((o) => {
                  const mapUrl = getMapUrl(o);
                  const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
                  const isExpanded = expandedOrderId === o.id;
                  const isPendingApproval =
                    o.approvalStatus === 'Pending Approval' && o.dispatchStatus !== 'Cancelled';
                  const roleCanAdjustOrder =
                    (activeRole !== 'marketing_manager' && activeRole !== 'marketing_manager_2') ||
                    o.accountType === 'wholesaler' ||
                    o.accountType === 'distributor';
                  const canAdjustThisOrder =
                    (canReviewRates &&
                      roleCanAdjustOrder &&
                      (o.dispatchStatus === 'Pending' ||
                        o.dispatchStatus === 'Dispatched' ||
                        o.dispatchStatus === 'Rescheduled')) ||
                    (canSuperOverrideDelivered && o.dispatchStatus === 'Delivered');
                  return (
                    <React.Fragment key={o.id}>
                      <tr className="hover:bg-zinc-50/70 align-top">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-zinc-900">{mDyn(o.accountName)}</p>
                          <p className="text-zinc-500 capitalize">
                            {translateTierMr(o.accountType, mr)}
                            {o.accountContactPerson ? ` · ${mDyn(o.accountContactPerson)}` : ''}
                          </p>
                          {o.accountPhone && o.accountPhone !== '0000000000' && (
                            <a
                              href={`tel:${o.accountPhone}`}
                              className="inline-flex items-center gap-1 font-mono-num text-amber-800 hover:underline mt-0.5"
                            >
                              <Phone className="w-3 h-3" />
                              {o.accountPhone}
                            </a>
                          )}
                        </td>
                        <td className="py-3 pr-4 max-w-[280px]">
                          <p className="font-medium text-zinc-800">{mDyn(o.accountZone)}</p>
                          <p className="text-zinc-600 leading-relaxed">
                            {o.accountAddress ? mDyn(o.accountAddress) : mt('Address not entered', 'पत्ता नोंदवलेला नाही')}
                          </p>
                          {mapUrl && (
                            <a
                              href={mapUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline mt-0.5"
                            >
                              <MapPin className="w-3 h-3" />
                              {mt('Navigate to Shop', 'दुकानाचा रस्ता पहा (Map)')}
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                          {(() => {
                            const alt = getAltOrderMapLink(o);
                            return alt ? (
                              <a
                                href={alt.url}
                                target="_blank"
                                rel="noreferrer"
                                className="block text-[10px] font-medium text-blue-700 hover:underline mt-0.5"
                              >
                                {mt('Alt: Rep Order Pin', 'पर्यायी: ऑर्डर लोकेशन')} ({alt.distMeters}m)
                              </a>
                            ) : null;
                          })()}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-semibold text-zinc-800">
                              {outers} {mt('outers', 'आउटर')} ({o.items.length} {mt(`SKU${o.items.length === 1 ? '' : 's'}`, 'प्रकार')})
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                              className="inline-flex items-center gap-0.5 text-amber-800 underline cursor-pointer"
                            >
                              {isExpanded ? (
                                <>
                                  {mt('Hide', 'लपवा')} <ChevronUp className="w-3 h-3" />
                                </>
                              ) : (
                                <>
                                  {mt('Items', 'माल पहा')} <ChevronDown className="w-3 h-3" />
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-zinc-500 mt-0.5">
                            {mt('Rep:', 'प्रतिनिधी:')} {mDyn(o.repName)} · {o.orderDate} ({formatTimeIST(o.createdAt)})
                            {o.invoiceNumber && (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono-num text-[10px] font-semibold">
                                {o.invoiceNumber}
                              </span>
                            )}
                          </p>
                          {(() => {
                            const sk = calculateSankrantiOffer(
                              o.accountType,
                              o.orderDate,
                              o.items,
                              resolveOrderSankrantiEnabled(o.applySankrantiOffer, data.sankrantiOfferEnabled !== false)
                            );
                            return sk.totalFreeLatkanPcs > 0 ? (
                              <span className="mt-1 inline-block px-2 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-bold">
                                +{sk.totalFreeLatkanPcs} {mt('FREE Latkan Pcs (Sankranti Offer)', 'मोफत लटकन पीस (संक्रांती ऑफर)')}
                              </span>
                            ) : null;
                          })()}
                          {o.remarks && (
                            <p className="mt-1 px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-950 text-[11px]">
                              <strong>{mt('Remarks:', 'सूचना:')}</strong> {mDyn(o.remarks)}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono-num font-bold text-zinc-900 whitespace-nowrap">
                          <p>{formatINR(o.totalAmount)}</p>
                          {Math.abs(Number(o.totalAmount) - Number(o.originalTotalAmount ?? o.totalAmount)) > 0.01 && (
                            <p className="text-[10px] font-normal text-amber-800 line-through">
                              {formatINR(o.originalTotalAmount ?? o.totalAmount)}
                            </p>
                          )}
                          {o.dispatchStatus === 'Delivered' && (
                            <p className="text-[10px] font-semibold mt-0.5 text-emerald-700">
                              {Number(o.collectedAmount || 0) > 0
                                ? `${translateModeMr(o.collectedMode || 'Paid', mr)} ${formatINR(o.collectedAmount || 0)}`
                                : mt('Credit / Udhar', 'उधार / बाकी')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap space-y-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                              o.dispatchStatus === 'Delivered'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : o.dispatchStatus === 'Dispatched'
                                ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                : o.dispatchStatus === 'Rescheduled'
                                ? 'bg-purple-50 text-purple-900 border border-purple-200'
                                : o.dispatchStatus === 'Cancelled'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-amber-50 text-amber-900 border border-amber-200'
                            }`}
                          >
                            {o.dispatchStatus === 'Rescheduled' && o.rescheduledDate
                              ? `${translateDeliveryStatusMr('Rescheduled', mr)} → ${o.rescheduledDate}`
                              : translateDeliveryStatusMr(o.dispatchStatus, mr)}
                          </span>
                          {o.dispatchReason &&
                            (o.dispatchStatus === 'Cancelled' || o.dispatchStatus === 'Rescheduled') && (
                              <p className="text-[11px] text-red-800 max-w-[200px] whitespace-normal">
                                {mDyn(o.dispatchReason)}
                              </p>
                            )}
                          {o.dispatchStatus !== 'Cancelled' && (
                            <div>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                                  isPendingApproval
                                    ? 'bg-amber-100 text-amber-950 border border-amber-300'
                                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                }`}
                              >
                                {isPendingApproval ? (
                                  <>
                                    <Lock className="w-2.5 h-2.5" />
                                    {mt('Approval Pending by Sales Manager', 'सेल्स मॅनेजर मंजुरी बाकी')}
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                    {mt('Approved', 'मंजूर')}
                                  </>
                                )}
                              </span>
                            </div>
                          )}
                        </td>
                        {showActionColumn && (
                          <td className="py-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              {canAdjustThisOrder && onEditOrder && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingOrderTarget({
                                      orderId: o.id,
                                      orderDate: o.orderDate,
                                      accountName: o.accountName,
                                      accountZone: o.accountZone,
                                      accountType: o.accountType,
                                      repName: o.repName,
                                      dispatchStatus: o.dispatchStatus,
                                      approvalStatus: o.approvalStatus,
                                      remarks: o.remarks || '',
                                      originalTotalAmount: Number(o.originalTotalAmount ?? o.totalAmount),
                                      currentTotalAmount: Number(o.totalAmount),
                                      alreadyCollectedAmount: Number(o.collectedAmount || 0),
                                      rateChangeReason: o.rateChangeReason || '',
                                      invoiceNumber: o.invoiceNumber || null,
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
                                  className="px-2 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  {o.dispatchStatus === 'Delivered'
                                    ? mt('Override Qty / Cash', 'संख्या / कॅश दुरुस्त करा')
                                    : isPendingApproval
                                    ? mt('Rates / Approve', 'दर / मंजूर करा')
                                    : mt('Edit Rates', 'दर बदला')}
                                </button>
                              )}
                              {isPendingApproval && canAdjustThisOrder && onApproveOrder && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id}
                                  onClick={async () => {
                                    setBusyId(o.id);
                                    try {
                                      await onApproveOrder(o.id);
                                      await reloadCurrentPeriod();
                                      setNotice(`Approved order rates for ${o.accountName}.`);
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                                >
                                  {mt('Approve', 'मंजूर करा')}
                                </button>
                              )}
                              {canMarkDispatched &&
                                (o.dispatchStatus === 'Pending' ||
                                  o.dispatchStatus === 'Rescheduled') && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id || isPendingApproval}
                                  onClick={() => openDispatchChecklist(o)}
                                  title={
                                    isPendingApproval
                                      ? 'Locked: Approval Pending by Sales Manager'
                                      : 'Verify packing/remarks & mark Dispatched'
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 disabled:bg-zinc-100 disabled:text-zinc-500 disabled:border-zinc-200 text-zinc-800 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  {isPendingApproval ? (
                                    <>
                                      <Lock className="w-3 h-3" />
                                      {mt('Approval Pending', 'मंजुरी बाकी')}
                                    </>
                                  ) : o.dispatchStatus === 'Rescheduled' ? (
                                    mt('Re-Dispatch', 'पुन्हा डिस्पॅच')
                                  ) : (
                                    mt('Dispatch', 'डिस्पॅच करा')
                                  )}
                                </button>
                              )}
                              {canMarkDelivered &&
                                (o.dispatchStatus === 'Pending' ||
                                  o.dispatchStatus === 'Rescheduled') &&
                                !canMarkDispatched && (
                                  <span className="px-2 py-1 rounded-md bg-zinc-100 text-zinc-500 text-[11px] font-medium">
                                    {mt('Wait Dispatch', 'डिस्पॅच बाकी')}
                                  </span>
                                )}
                              {canMarkDelivered && o.dispatchStatus === 'Dispatched' && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id || isPendingApproval}
                                  onClick={() => openDeliverPrompt(o)}
                                  title={
                                    isPendingApproval
                                      ? 'Locked: Approval Pending by Sales Manager'
                                      : 'Mark order Delivered & record collection'
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-300 disabled:text-zinc-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  {isPendingApproval ? (
                                    <>
                                      <Lock className="w-3.5 h-3.5" />
                                      {mt('Approval Pending', 'मंजुरी बाकी')}
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {mt('Delivered', 'डिलिव्हर करा')}
                                    </>
                                  )}
                                </button>
                              )}
                              {canReschedule &&
                                ((o.dispatchStatus === 'Dispatched' ||
                                  o.dispatchStatus === 'Pending') ||
                                  (o.dispatchStatus === 'Cancelled' &&
                                    canReopenCancelledToReschedule)) && (
                                  <button
                                    type="button"
                                    disabled={busyId === o.id}
                                    onClick={() => openCancelOrReschedule(o, 'Rescheduled')}
                                    className="px-2 py-1.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    title={
                                      o.dispatchStatus === 'Cancelled'
                                        ? 'Re-open cancelled order & reschedule'
                                        : 'Reschedule delivery with reason'
                                    }
                                  >
                                    <CalendarClock className="w-3 h-3" />
                                    {o.dispatchStatus === 'Cancelled'
                                      ? mt('Re-open & Reschedule', 'पुन्हा उघडा / रिशेड्यूल')
                                      : mt('Reschedule', 'पुढची तारीख')}
                                  </button>
                                )}
                              {canCancelOrReschedule &&
                                (o.dispatchStatus === 'Dispatched' ||
                                  o.dispatchStatus === 'Pending') && (
                                  <button
                                    type="button"
                                    disabled={busyId === o.id}
                                    onClick={() => openCancelOrReschedule(o, 'Cancelled')}
                                    className="px-2 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    title="Cancel order with reason"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    {mt('Cancel', 'रद्द करा')}
                                  </button>
                                )}
                              {canReverseDelivered && o.dispatchStatus === 'Delivered' && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id}
                                  onClick={() => openCancelOrReschedule(o, 'Cancelled')}
                                  className="px-2 py-1.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  title="Super Admin: Reverse accidental Delivered mark"
                                >
                                  {mt('Reverse', 'मागे घ्या')}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                      {isExpanded && (
                        <tr className="bg-zinc-50/80">
                          <td colSpan={showActionColumn ? 6 : 5} className="px-4 py-3 space-y-1.5">
                            {o.items.map((it) => (
                              <div
                                key={it.id}
                                className="flex items-center justify-between gap-2 text-zinc-700"
                              >
                                <span>
                                  {mDyn(it.productName)} ({mDyn(it.fragrance)}) ·{' '}
                                  <span className="font-mono-num">
                                    {it.qtyOuters} {mt('outers', 'आउटर')} × {formatINR(it.appliedRate)}
                                  </span>{' '}
                                  [{mDyn(it.schemeApplied || 'Standard')}]
                                </span>
                                <span className="font-mono-num font-semibold text-zinc-900">
                                  {formatINR(it.lineTotal)}
                                </span>
                              </div>
                            ))}
                            {o.remarks && (
                              <p className="text-zinc-600 pt-1 border-t border-zinc-200/60">
                                <strong>{mt('Remarks:', 'सूचना:')}</strong> {mDyn(o.remarks)}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {paginatedOrders.map((o) => {
              const mapUrl = getMapUrl(o);
              const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
              return (
                <div
                  key={o.id}
                  className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-zinc-900 truncate">{mDyn(o.accountName)}</p>
                      <p className="text-zinc-500 capitalize">
                        {mDyn(o.accountZone)} · {translateTierMr(o.accountType, mr)}
                        {o.accountContactPerson ? ` · ${mDyn(o.accountContactPerson)}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          o.dispatchStatus === 'Delivered'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : o.dispatchStatus === 'Dispatched'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : o.dispatchStatus === 'Rescheduled'
                            ? 'bg-purple-50 text-purple-900 border border-purple-200'
                            : o.dispatchStatus === 'Cancelled'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-amber-50 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {o.dispatchStatus === 'Rescheduled' && o.rescheduledDate
                          ? `${translateDeliveryStatusMr('Rescheduled', mr)} → ${o.rescheduledDate}`
                          : translateDeliveryStatusMr(o.dispatchStatus, mr)}
                      </span>
                      {o.dispatchStatus !== 'Cancelled' && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            o.approvalStatus === 'Pending Approval'
                              ? 'bg-amber-100 text-amber-950 border border-amber-300'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {o.approvalStatus === 'Pending Approval' ? (
                            <>
                              <Lock className="w-2.5 h-2.5" />
                              {mt('Approval Pending by Sales Manager', 'सेल्स मॅनेजर मंजुरी बाकी')}
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                              {mt('Approved', 'मंजूर')}
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-white border border-zinc-200/80 space-y-1">
                    <p className="text-zinc-800 font-medium flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-amber-800 shrink-0 mt-0.5" />
                      <span>{o.accountAddress ? mDyn(o.accountAddress) : mt('Address not entered', 'पत्ता नोंदवलेला नाही')}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {o.accountPhone && o.accountPhone !== '0000000000' && (
                        <a
                          href={`tel:${o.accountPhone}`}
                          className="inline-flex items-center gap-1 font-mono-num text-amber-800 font-semibold hover:underline"
                        >
                          <Phone className="w-3 h-3" />
                          {o.accountPhone}
                        </a>
                      )}
                      {mapUrl && (
                        <a
                          href={mapUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-amber-800 hover:underline"
                        >
                          {mt('Navigate to Shop', 'दुकानाचा रस्ता पहा (Map)')}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {(() => {
                        const alt = getAltOrderMapLink(o);
                        return alt ? (
                          <a
                            href={alt.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                          >
                            {mt('Rep Order Pin', 'ऑर्डर लोकेशन')} ({alt.distMeters}m)
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : null;
                      })()}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="font-semibold text-zinc-700 flex items-center gap-1">
                      <Package className="w-3.5 h-3.5 text-zinc-500" />
                      {outers} {mt('Outers', 'आउटर')} · {mt('Booked by', 'ऑर्डर:')} {mDyn(o.repName)} ({o.orderDate})
                    </p>
                    {o.items.map((it) => (
                      <div key={it.id} className="flex justify-between text-zinc-600 pl-4">
                        <span>
                          {mDyn(it.productName)} ({mDyn(it.fragrance)}) × {it.qtyOuters}
                        </span>
                        <span className="font-mono-num font-semibold text-zinc-900">
                          {formatINR(it.lineTotal)}
                        </span>
                      </div>
                    ))}
                    {(() => {
                      const sk = calculateSankrantiOffer(
                        o.accountType,
                        o.orderDate,
                        o.items,
                        resolveOrderSankrantiEnabled(o.applySankrantiOffer, data.sankrantiOfferEnabled !== false)
                      );
                      return sk.totalFreeLatkanPcs > 0 ? (
                        <p className="text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg px-2.5 py-1.5 font-semibold">
                          {mDyn(sk.summaryLabel)}
                        </p>
                      ) : null;
                    })()}
                    {o.remarks && (
                      <p className="text-amber-950 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                        <strong>{mt('Remarks:', 'सूचना:')}</strong> {mDyn(o.remarks)}
                      </p>
                    )}
                    {o.dispatchReason &&
                      (o.dispatchStatus === 'Cancelled' || o.dispatchStatus === 'Rescheduled') && (
                        <p className="text-red-800 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 mt-1">
                          <strong>{translateDeliveryStatusMr(o.dispatchStatus, mr)} {mt('Reason:', 'कारण:')}</strong> {mDyn(o.dispatchReason)}
                        </p>
                      )}
                  </div>

                  <div className="pt-2 border-t border-zinc-200 flex items-center justify-between gap-2">
                    <span className="font-mono-num text-base font-bold text-zinc-900">
                      {formatINR(o.totalAmount)}
                    </span>
                    {showActionColumn && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {((canReviewRates &&
                          (o.dispatchStatus === 'Pending' ||
                            o.dispatchStatus === 'Dispatched' ||
                            o.dispatchStatus === 'Rescheduled')) ||
                          (canSuperOverrideDelivered && o.dispatchStatus === 'Delivered')) &&
                          onEditOrder && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingOrderTarget({
                                  orderId: o.id,
                                  orderDate: o.orderDate,
                                  accountName: o.accountName,
                                  accountZone: o.accountZone,
                                  accountType: o.accountType,
                                  repName: o.repName,
                                  dispatchStatus: o.dispatchStatus,
                                  approvalStatus: o.approvalStatus,
                                  remarks: o.remarks || '',
                                  originalTotalAmount: Number(o.originalTotalAmount ?? o.totalAmount),
                                  currentTotalAmount: Number(o.totalAmount),
                                  alreadyCollectedAmount: Number(o.collectedAmount || 0),
                                  rateChangeReason: o.rateChangeReason || '',
                                  invoiceNumber: o.invoiceNumber || null,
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
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              {o.dispatchStatus === 'Delivered' ? mt('Override Qty / Cash', 'संख्या / कॅश दुरुस्त करा') : mt('Rates', 'दर बदला')}
                            </button>
                          )}
                        {canMarkDispatched &&
                          (o.dispatchStatus === 'Pending' ||
                            o.dispatchStatus === 'Rescheduled') && (
                          <button
                            type="button"
                            disabled={busyId === o.id || o.approvalStatus === 'Pending Approval'}
                            onClick={() => openDispatchChecklist(o)}
                            title={
                              o.approvalStatus === 'Pending Approval'
                                ? 'Locked: Approval Pending by Sales Manager'
                                : 'Verify packing/remarks & mark Dispatched'
                            }
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 disabled:bg-zinc-100 disabled:text-zinc-500 text-zinc-800 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          >
                            {o.approvalStatus === 'Pending Approval' ? (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                {mt('Approval Pending', 'मंजुरी बाकी')}
                              </>
                            ) : (
                              <>
                                <Truck className="w-3.5 h-3.5" />
                                {o.dispatchStatus === 'Rescheduled' ? mt('Re-Dispatch', 'पुन्हा डिस्पॅच') : mt('Dispatch', 'डिस्पॅच करा')}
                              </>
                            )}
                          </button>
                        )}
                        {canMarkDelivered &&
                          (o.dispatchStatus === 'Pending' ||
                            o.dispatchStatus === 'Rescheduled') &&
                          !canMarkDispatched && (
                            <span className="px-2.5 py-1 rounded-lg bg-zinc-100 text-zinc-500 text-[11px] font-medium">
                              {mt('Wait Dispatch', 'डिस्पॅच बाकी')}
                            </span>
                          )}
                        {canMarkDelivered && o.dispatchStatus === 'Dispatched' && (
                          <button
                            type="button"
                            disabled={busyId === o.id || o.approvalStatus === 'Pending Approval'}
                            onClick={() => openDeliverPrompt(o)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-300 disabled:text-zinc-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          >
                            {o.approvalStatus === 'Pending Approval' ? (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                {mt('Approval Pending', 'मंजुरी बाकी')}
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {mt('Mark Delivered', 'डिलिव्हर मार्क करा')}
                              </>
                            )}
                          </button>
                        )}
                        {canReschedule &&
                          ((o.dispatchStatus === 'Dispatched' ||
                            o.dispatchStatus === 'Pending') ||
                            (o.dispatchStatus === 'Cancelled' &&
                              canReopenCancelledToReschedule)) && (
                            <button
                              type="button"
                              disabled={busyId === o.id}
                              onClick={() => openCancelOrReschedule(o, 'Rescheduled')}
                              className="px-2.5 py-1.5 rounded-lg border border-purple-200 bg-purple-50 text-purple-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CalendarClock className="w-3.5 h-3.5" />
                              {o.dispatchStatus === 'Cancelled'
                                ? mt('Re-open & Reschedule', 'पुन्हा उघडा / रिशेड्यूल')
                                : mt('Reschedule', 'पुढची तारीख')}
                            </button>
                          )}
                        {canCancelOrReschedule &&
                          (o.dispatchStatus === 'Dispatched' ||
                            o.dispatchStatus === 'Pending') && (
                            <button
                              type="button"
                              disabled={busyId === o.id}
                              onClick={() => openCancelOrReschedule(o, 'Cancelled')}
                              className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              {mt('Cancel', 'रद्द करा')}
                            </button>
                          )}
                        {canReverseDelivered && o.dispatchStatus === 'Delivered' && (
                          <button
                            type="button"
                            disabled={busyId === o.id}
                            onClick={() => openCancelOrReschedule(o, 'Cancelled')}
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-900 font-semibold cursor-pointer"
                          >
                            {mt('Reverse', 'मागे घ्या')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <PaginationBar
          page={orderPage}
          pageSize={DELIVERY_PAGE_SIZE}
          totalItems={filteredOrders.length}
          onPageChange={setOrderPage}
          label="orders"
        />
      </section>

      {dispatchModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setDispatchModalOrder(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (!dispatchChecked) {
                setErrorMsg('Please confirm that you checked custom requirements and packing.');
                return;
              }
              handleStatusUpdate(dispatchModalOrder, 'Dispatched', {
                reason: dispatchNote.trim() || undefined,
              });
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  {mt('Dispatch Packing Check', 'डिस्पॅच पॅकिंग तपासणी')} — {mDyn(dispatchModalOrder.accountName)}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {mDyn(dispatchModalOrder.accountZone)} · {mt('Rep:', 'प्रतिनिधी:')} {mDyn(dispatchModalOrder.repName)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDispatchModalOrder(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-1.5 text-xs">
              <p className="font-bold text-amber-950 uppercase tracking-wide text-[11px]">
                {mt('Order Remarks & Custom Requirements', 'ऑर्डर सूचना व खास पॅकिंग माहिती')}
              </p>
              <p className="text-zinc-900 leading-relaxed">
                {dispatchModalOrder.remarks
                  ? mDyn(dispatchModalOrder.remarks)
                  : mt('No special remarks added by sales rep — check standard items & fragrances below.', 'कोणत्याही विशेष सूचना नाहीत — खालील माल व सुगंध तपासा.')}
              </p>
              {dispatchModalOrder.rateChangeReason && (
                <p className="text-[11px] text-amber-900 pt-1 border-t border-amber-200">
                  <strong>{mt('Rate Note:', 'दर टीप:')}</strong> {mDyn(dispatchModalOrder.rateChangeReason)}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3 space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-800">{mt('Items to Pack:', 'पॅक करण्याचा माल:')}</p>
              {dispatchModalOrder.items.map((it) => (
                <div key={it.id} className="flex justify-between text-zinc-700 font-mono-num">
                  <span>
                    {mDyn(it.productName)} ({mDyn(it.fragrance)})
                  </span>
                  <span className="font-bold">{it.qtyOuters} {mt('Outers', 'आउटर')}</span>
                </div>
              ))}
              {(() => {
                const sk = calculateSankrantiOffer(
                  dispatchModalOrder.accountType,
                  dispatchModalOrder.orderDate,
                  dispatchModalOrder.items,
                  resolveOrderSankrantiEnabled(
                    dispatchModalOrder.applySankrantiOffer,
                    data.sankrantiOfferEnabled !== false
                  )
                );
                return sk.totalFreeLatkanPcs > 0 ? (
                  <div className="mt-1.5 pt-1.5 border-t border-emerald-200 bg-emerald-50 rounded-lg px-2.5 py-1.5 text-emerald-900 font-semibold">
                    {mt('Pack Extra Free Bonus:', 'जादा मोफत बोनस पॅक करा:')} +{sk.totalFreeLatkanPcs} {mt('Latkan 20g Pieces', 'लटकन २० ग्रॅम पीस')} ({mDyn(sk.summaryLabel)})
                  </div>
                ) : null;
              })()}
            </div>

            <input
              type="text"
              value={dispatchNote}
              onChange={(e) => setDispatchNote(e.target.value)}
              placeholder={mt('Optional packing / vehicle note (e.g. Loaded on Tempo #2)', 'पॅकिंग किंवा गाडी नंबर (ऐच्छिक, उदा. टेम्पो #2)')}
              className="w-full min-h-[38px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
            />

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-white cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={dispatchChecked}
                onChange={(e) => setDispatchChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-700"
              />
              <span className="text-zinc-800 font-medium">
                {mt('I have checked the remarks, custom requirements, fragrances, and packing outers before dispatching.', 'डिस्पॅच करण्यापूर्वी मी सर्व सूचना, सुगंध आणि एकूण आउटर तपासले आहेत.')}
              </span>
            </label>

            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDispatchModalOrder(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                {mt('Cancel', 'बंद करा')}
              </button>
              <button
                type="submit"
                disabled={!dispatchChecked || busyId === dispatchModalOrder.id}
                className="flex-1 min-h-[42px] rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-4 h-4" />
                {busyId === dispatchModalOrder.id ? mt('Dispatching...', 'सेव्ह होत आहे...') : mt('Confirm Dispatched', 'डिस्पॅच पक्के करा')}
              </button>
            </div>
          </form>
        </div>
      )}

      {cancelReschedTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setCancelReschedTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (actionReason.trim().length < 3) {
                setErrorMsg('Please enter a clear reason (at least 3 characters).');
                return;
              }
              handleStatusUpdate(cancelReschedTarget.order, cancelReschedTarget.mode, {
                reason: actionReason.trim(),
                rescheduledDate:
                  cancelReschedTarget.mode === 'Rescheduled' ? rescheduledDateInput : undefined,
                ...(cancelReschedTarget.mode === 'Cancelled' && cancelLinkedInvoice
                  ? { cancelLinkedInvoice: true }
                  : {}),
              });
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  {cancelReschedTarget.mode === 'Rescheduled'
                    ? mt('Reschedule Order', 'ऑर्डर पुढच्या तारखेवर ढकला')
                    : mt('Cancel Order', 'ऑर्डर रद्द करा')}{' '}
                  — {mDyn(cancelReschedTarget.order.accountName)}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {mt('Order Value:', 'ऑर्डर रक्कम:')} <strong className="font-mono-num">{formatINR(cancelReschedTarget.order.totalAmount)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelReschedTarget(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cancelReschedTarget.mode === 'Rescheduled' && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  {mt('Reschedule To Date', 'पुढची डिलिव्हरी तारीख')}
                </label>
                <input
                  type="date"
                  value={rescheduledDateInput}
                  onChange={(e) => setRescheduledDateInput(e.target.value)}
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs font-mono-num bg-white"
                  required
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                {mt('Reason (Mandatory)', 'कारण लिहा (आवश्यक)')}
              </label>
              <textarea
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  cancelReschedTarget.mode === 'Rescheduled'
                    ? mt('e.g. Shop closed / owner asked to deliver tomorrow morning', 'उदा. दुकान बंद होते / मालकाने उद्या डिलिव्हरी मागितली')
                    : mt('e.g. Customer refused stock / duplicate order / wrong rate', 'उदा. ग्राहकाने माल नाकारला / चुकीचा दर')
                }
                className="w-full border border-zinc-200 rounded-xl p-3 text-xs bg-white focus:outline-none focus:border-amber-700"
                required
              />
            </div>

            {cancelReschedTarget.mode === 'Cancelled' &&
              cancelReschedTarget.order.invoiceNumber &&
              actualRole === 'superadmin' &&
              activeRole === 'superadmin' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-300 bg-amber-50/80 text-xs text-amber-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cancelLinkedInvoice}
                    onChange={(e) => setCancelLinkedInvoice(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-red-700"
                  />
                  <span>
                    Also cancel linked Tax Invoice{' '}
                    <strong className="font-mono-num">{cancelReschedTarget.order.invoiceNumber}</strong>{' '}
                    in Billing &amp; Accounts so this reversal completes cleanly.
                  </span>
                </label>
              )}

            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCancelReschedTarget(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                {mt('Back', 'मागे जा')}
              </button>
              <button
                type="submit"
                disabled={actionReason.trim().length < 3 || busyId === cancelReschedTarget.order.id}
                className={`flex-1 min-h-[42px] rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  cancelReschedTarget.mode === 'Rescheduled'
                    ? 'bg-purple-700 hover:bg-purple-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {busyId === cancelReschedTarget.order.id
                  ? mt('Saving...', 'सेव्ह होत आहे...')
                  : cancelReschedTarget.mode === 'Rescheduled'
                  ? mt('Confirm Reschedule', 'पुढची तारीख पक्की करा')
                  : mt('Confirm Cancel', 'रद्द करणे पक्के करा')}
              </button>
            </div>
          </form>
        </div>
      )}

      {deliverModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => {
            setDeliverModalOrder(null);
            setShowUpiQr(false);
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (askedGstBill === null || billGiven === null) {
                setErrorMsg(
                  'Please answer Yes or No for both GST Bill questions before confirming delivery.'
                );
                return;
              }
              const returnedItemsPayload = deliverModalOrder.items
                .map((it) => {
                  const key = `${it.productId}::${it.fragrance}`;
                  const rq = Math.min(it.qtyOuters, Math.max(0, Number(returnedQtyMap[key] || 0)));
                  return rq > 0 ? { productId: it.productId, fragrance: it.fragrance, returnedQty: rq } : null;
                })
                .filter((x): x is { productId: number; fragrance: string; returnedQty: number } => x !== null);
              if (returnedItemsPayload.length > 0 && returnReason.trim().length < 3) {
                setErrorMsg('Please enter a brief reason (e.g. Budget short / Damaged) for returned cartons.');
                return;
              }
              if (collectionChoice === 'credit') {
                handleStatusUpdate(
                  deliverModalOrder,
                  'Delivered',
                  {
                    customerAskedGstBill: askedGstBill,
                    billGivenAtDelivery: billGiven,
                    returnedItems: returnedItemsPayload.length > 0 ? returnedItemsPayload : undefined,
                    returnReason: returnedItemsPayload.length > 0 ? returnReason.trim() : undefined,
                  },
                  updateShopPin
                );
                return;
              }
              const amt = Math.max(0, Number(collectedAmount) || 0);
              if (amt <= 0) {
                setErrorMsg('Enter collected amount (> ₹0) or select Credit / Udhar.');
                return;
              }
              if (collectedMode === 'UPI' && !upiProof?.dataUrl) {
                setErrorMsg('UPI payment receipt screenshot is mandatory for UPI collections.');
                return;
              }
              handleStatusUpdate(
                deliverModalOrder,
                'Delivered',
                {
                  collectedAmount: amt,
                  collectedMode,
                  collectionNote: collectionNote.trim() || undefined,
                  proofDataUrl: collectedMode === 'UPI' ? upiProof?.dataUrl : undefined,
                  customerAskedGstBill: askedGstBill,
                  billGivenAtDelivery: billGiven,
                  returnedItems: returnedItemsPayload.length > 0 ? returnedItemsPayload : undefined,
                  returnReason: returnedItemsPayload.length > 0 ? returnReason.trim() : undefined,
                },
                updateShopPin
              );
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  {mt('Confirm Delivery', 'डिलिव्हरी पूर्ण करा')} — {mDyn(deliverModalOrder.accountName)}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {mt('Order Total:', 'एकूण बिल रक्कम:')} <strong className="font-mono-num">{formatINR(deliverModalOrder.totalAmount)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeliverModalOrder(null);
                  setShowUpiQr(false);
                }}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deliverModalOrder.items.length > 0 && (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2 text-xs">
                <p className="font-semibold text-zinc-800">
                  {mt('Doorstep Partial Return (Optional — Auto-restocks Warehouse)', 'माल परत आला का? (ऐच्छिक — परत आलेले आउटर लिहा)')}
                </p>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {deliverModalOrder.items.map((it) => {
                    const key = `${it.productId}::${it.fragrance}`;
                    const rq = returnedQtyMap[key] || 0;
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 bg-white border border-zinc-200 rounded-lg px-2.5 py-1.5">
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-900 truncate">{mDyn(it.productName || `SKU #${it.productId}`)}</p>
                          <p className="text-[10px] text-zinc-500">{mDyn(it.fragrance)} · {mt('Ordered:', 'ऑर्डर:')} {it.qtyOuters}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] text-zinc-500">{mt('Ret Qty:', 'परत:')}</span>
                          <input
                            type="number"
                            min={0}
                            max={it.qtyOuters}
                            value={rq}
                            onChange={(e) => {
                              const nextRq = Math.max(0, Math.min(it.qtyOuters, Math.floor(Number(e.target.value) || 0)));
                              const nextMap = { ...returnedQtyMap, [key]: nextRq };
                              setReturnedQtyMap(nextMap);
                              const adjusted = deliverModalOrder.items.reduce((sum, x) => {
                                const k2 = `${x.productId}::${x.fragrance}`;
                                const ret = nextMap[k2] || 0;
                                return sum + Math.max(0, x.qtyOuters - ret) * Number(x.appliedRate || 0);
                              }, 0);
                              setCollectedAmount(String(Math.round(adjusted)));
                            }}
                            className="w-14 min-h-[30px] border border-zinc-200 rounded px-1.5 text-center font-mono-num"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {Object.values(returnedQtyMap).some((v) => v > 0) && (
                  <input
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder={mt('Reason for partial return (e.g. Shop short on cash / 1 outer damaged) *', 'माल परत येण्याचे कारण लिहा (आवश्यक) *')}
                    className="w-full min-h-[34px] border border-amber-300 bg-white rounded-lg px-2.5 text-xs"
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCollectionChoice('paid')}
                className={`min-h-[40px] px-3 py-2 rounded-xl border font-semibold cursor-pointer ${
                  collectionChoice === 'paid'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                }`}
              >
                {mt('Payment Collected', 'पैसे मिळाले (Paid)')}
              </button>
              <button
                type="button"
                onClick={() => setCollectionChoice('credit')}
                className={`min-h-[40px] px-3 py-2 rounded-xl border font-semibold cursor-pointer ${
                  collectionChoice === 'credit'
                    ? 'bg-amber-800 text-white border-amber-800'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                }`}
              >
                {mt('Credit / Udhar (₹0)', 'उधार / बाकी (₹0)')}
              </button>
            </div>

            {collectionChoice === 'credit' ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950">
                {mt('Order will be marked Delivered on Credit / Udhar with ₹0 collected now. Ensure Accountant converts this order into a Bill so Party Udhar updates.', 'ही ऑर्डर उधार (₹० जमा) म्हणून नोंदवली जाईल.')}
              </div>
            ) : (
            <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 space-y-3 text-xs">
              <p className="font-semibold text-zinc-800">
                {mt('Enter Payment Collected at Shop', 'दुकानात मिळालेली रक्कम टाका')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-zinc-600 mb-1">
                    {mt('Amount Collected (₹)', 'मिळालेली रक्कम (₹)')}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={collectedAmount}
                    onChange={(e) => {
                      if (isValidNumericDraft(e.target.value, true)) {
                        setCollectedAmount(e.target.value);
                      }
                    }}
                    placeholder={mt('Enter amount (e.g. 540)', 'रक्कम टाका (उदा. 540)')}
                    className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-white font-mono-num text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-600 mb-1">
                    {mt('Collection Mode', 'पैसे कसे मिळाले?')}
                  </label>
                  <select
                    value={collectedMode}
                    onChange={(e) => setCollectedMode(e.target.value as 'Cash' | 'UPI' | 'Cheque')}
                    className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2.5 bg-white text-xs"
                  >
                    <option value="Cash">{mt('Cash', 'रोख (Cash)')}</option>
                    <option value="UPI">{mt('UPI (Screenshot Mandatory)', 'UPI (स्क्रीनशॉट आवश्यक)')}</option>
                    <option value="Cheque">{mt('Cheque', 'चेक')}</option>
                  </select>
                </div>
              </div>
              <input
                value={collectionNote}
                onChange={(e) => setCollectionNote(e.target.value)}
                placeholder={mt('Receipt / UPI ref / note (optional)', 'पावती / UPI नंबर / टीप (ऐच्छिक)')}
                className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 bg-white text-xs"
              />
              {collectedMode === 'UPI' && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowUpiQr((v) => !v)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-950 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4 text-amber-800" />
                    {showUpiQr ? mt('Hide Payment QR Code', 'QR कोड लपवा') : mt('View A I Enterprises UPI QR Code', 'पेमेंटसाठी QR कोड पहा')}
                  </button>
                  {showUpiQr && (
                    <div className="rounded-xl border border-zinc-200 bg-white p-3 text-center space-y-1.5">
                      <p className="text-[11px] font-bold text-zinc-900">
                        A I Enterprises · Bliss Premium Agarbatti
                      </p>
                      <img
                        src={upiQrUrl}
                        alt="A I Enterprises UPI Payment QR"
                        className="w-44 h-44 mx-auto object-contain rounded-lg border border-zinc-100"
                      />
                      <p className="text-[11px] text-zinc-600 font-mono-num">
                        {mt('Collect:', 'रक्कम घ्या:')} <strong>{formatINR(deliverModalOrder.totalAmount)}</strong> · {mt('Ask shopkeeper to scan & pay', 'दुकानदाराला हा QR स्कॅन करायला सांगा')}
                      </p>
                    </div>
                  )}
                  <label className={`w-full min-h-[40px] px-3 rounded-lg border border-dashed text-xs font-medium flex items-center justify-center gap-2 cursor-pointer ${
                    upiProof
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-red-300 bg-white hover:bg-amber-50/40 text-zinc-800'
                  }`}>
                    <Camera className="w-4 h-4 text-amber-800" />
                    <span>
                      {compressingProof
                        ? mt('Compressing UPI screenshot...', 'फोटो सेव्ह होत आहे...')
                        : upiProof
                        ? `${mt('UPI Screenshot Attached', 'UPI स्क्रीनशॉट जोडला')} (${upiProof.compressedKB} KB)`
                        : mt('Upload UPI Payment Screenshot (Mandatory)', 'UPI पेमेंट स्क्रीनशॉट अपलोड करा (आवश्यक)')}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setCompressingProof(true);
                        setErrorMsg(null);
                        try {
                          const res = await compressStorefrontPhoto(f);
                          setUpiProof({ dataUrl: res.dataUrl, compressedKB: res.compressedKB });
                        } catch (err: any) {
                          setErrorMsg(err?.message || 'Could not process screenshot.');
                        } finally {
                          setCompressingProof(false);
                        }
                      }}
                    />
                  </label>
                  {upiProof && (
                    <div className="flex items-center justify-between gap-2 bg-white border border-zinc-200 rounded-lg p-2">
                      <img
                        src={upiProof.dataUrl}
                        alt="UPI Receipt Preview"
                        className="h-12 w-12 object-cover rounded border border-zinc-200"
                      />
                      <span className="text-[11px] text-emerald-800 font-medium flex-1">
                        {mt('Ready to send to Accountant', 'अकाउंटंटकडे पाठवण्यासाठी तयार')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setUpiProof(null)}
                        className="text-[11px] text-red-700 underline cursor-pointer"
                      >
                        {mt('Remove', 'काढून टाका')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            )}

            {onUpdateAccountLocation && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-zinc-50 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={updateShopPin}
                  onChange={(e) => setUpdateShopPin(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                />
                <span>
                  {mt('Shop map pin was wrong — save my current GPS location as the accurate shop pin for future deliveries.', 'दुकानाचा मॅप पिन चुकीचा असल्यास माझे सध्याचे अचूक GPS लोकेशन सेव्ह करा.')}
                </span>
              </label>
            )}

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-3 text-xs">
              <p className="font-semibold text-amber-950">{mt('GST Bill Check (Mandatory)', 'GST बिल तपासणी (आवश्यक)')}</p>
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-zinc-800">
                  {mt('1. Did customer ask for GST Bill?', '१. ग्राहकाने GST बिल मागितले का?')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAskedGstBill(true)}
                    className={`min-h-[36px] rounded-lg border font-semibold cursor-pointer ${
                      askedGstBill === true
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-zinc-700 border-zinc-200'
                    }`}
                  >
                    {mt('Yes', 'होय')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAskedGstBill(false)}
                    className={`min-h-[36px] rounded-lg border font-semibold cursor-pointer ${
                      askedGstBill === false
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-200'
                    }`}
                  >
                    {mt('No', 'नाही')}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-zinc-800">
                  {mt('2. Is Bill given to customer?', '२. ग्राहकाला बिल दिले का?')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBillGiven(true)}
                    className={`min-h-[36px] rounded-lg border font-semibold cursor-pointer ${
                      billGiven === true
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-zinc-700 border-zinc-200'
                    }`}
                  >
                    {mt('Yes', 'होय')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillGiven(false)}
                    className={`min-h-[36px] rounded-lg border font-semibold cursor-pointer ${
                      billGiven === false
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-200'
                    }`}
                  >
                    {mt('No', 'नाही')}
                  </button>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeliverModalOrder(null);
                  setShowUpiQr(false);
                }}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                {mt('Cancel', 'रद्द करा')}
              </button>
              <button
                type="submit"
                disabled={
                  busyId === deliverModalOrder.id ||
                  askedGstBill === null ||
                  billGiven === null ||
                  (collectionChoice === 'paid' &&
                    (Number(collectedAmount || 0) <= 0 ||
                      (collectedMode === 'UPI' && !upiProof?.dataUrl)))
                }
                className="flex-1 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {busyId === deliverModalOrder.id ? mt('Saving...', 'सेव्ह होत आहे...') : mt('Confirm Delivered', 'डिलिव्हरी पक्की करा')}
              </button>
            </div>
          </form>
        </div>
      )}
      {showTripModal && onCreateTrip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setShowTripModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (creatingTrip || selectedTripOrderIds.length === 0) return;
              setCreatingTrip(true);
              try {
                const res = await onCreateTrip({
                  tripDate: data.dateIST,
                  zoneName: tripForm.zoneName,
                  driverId: tripForm.driverId || undefined,
                  vehicleNo: tripForm.vehicleNo.trim() || undefined,
                  orderIds: selectedTripOrderIds,
                });
                setShowTripModal(false);
                setNotice(`Created Route Trip ${res?.tripCode || ''} with ${selectedTripOrderIds.length} orders.`);
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not create route trip.');
              } finally {
                setCreatingTrip(false);
              }
            }}
            className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 p-5 space-y-3.5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900">
                Create Delivery Route Trip Batch
              </h3>
              <button type="button" onClick={() => setShowTripModal(false)} className="p-1 text-zinc-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <select
                value={tripForm.driverId}
                onChange={(e) => setTripForm({ ...tripForm, driverId: e.target.value })}
                className="min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-white"
              >
                <option value="">Any Driver</option>
                {data.users.filter((u) => u.role === 'delivery' && u.isActive).map((d) => (
                  <option key={d.id} value={d.id}>{d.fullName}</option>
                ))}
              </select>
              <input
                value={tripForm.zoneName}
                onChange={(e) => setTripForm({ ...tripForm, zoneName: e.target.value })}
                placeholder="Zone / Beat Name"
                className="min-h-[38px] border border-zinc-200 rounded-lg px-2.5"
              />
              <input
                value={tripForm.vehicleNo}
                onChange={(e) => setTripForm({ ...tripForm, vehicleNo: e.target.value })}
                placeholder="Vehicle No (e.g. MH-20)"
                className="min-h-[38px] border border-zinc-200 rounded-lg px-2.5"
              />
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 border border-zinc-200 rounded-xl p-2.5 bg-zinc-50 text-xs">
              {baseOrders
                .filter((o) => o.dispatchStatus !== 'Cancelled' && o.approvalStatus !== 'Pending Approval' && !o.deliveryTripId)
                .map((o) => (
                  <label key={o.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-zinc-100 cursor-pointer">
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedTripOrderIds.includes(o.id)}
                        onChange={(e) =>
                          setSelectedTripOrderIds((prev) =>
                            e.target.checked ? [...prev, o.id] : prev.filter((id) => id !== o.id)
                          )
                        }
                        className="accent-indigo-700"
                      />
                      <span className="truncate font-medium">{o.accountName} ({o.accountZone})</span>
                    </span>
                    <span className="font-mono-num font-semibold shrink-0">{formatINR(o.totalAmount)}</span>
                  </label>
                ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowTripModal(false)} className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingTrip || selectedTripOrderIds.length === 0}
                className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                {creatingTrip ? 'Creating...' : `Create Trip (${selectedTripOrderIds.length} Orders)`}
              </button>
            </div>
          </form>
        </div>
      )}
      {editingOrderTarget && onEditOrder && (
        <OrderRateApprovalModal
          order={editingOrderTarget}
          products={data.products}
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
            await onEditOrder(orderId, {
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
            await reloadCurrentPeriod();
            setNotice(
              editingOrderTarget.dispatchStatus === 'Delivered'
                ? `Post-Delivery Override saved for ${editingOrderTarget.accountName}.`
                : approve
                ? `Updated & approved rates for ${editingOrderTarget.accountName}.`
                : `Saved updated rates for ${editingOrderTarget.accountName}.`
            );
          }}
        />
      )}
    </div>
  );
};
