import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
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
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import { BootstrapPayload, OrderRecord, UserRole } from '../types';
import { compressStorefrontPhoto } from '../utils/imageCompress';
import { formatINR, formatTimeIST } from '../utils/istDate';
import upiQrUrl from '../assets/upi-qr.jpg';
import { isValidNumericDraft } from './NumInput';
import { PaginationBar } from './PaginationBar';
import { EditableOrderTarget, OrderRateApprovalModal } from './OrderRateApprovalModal';

interface DeliveryViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onFetchOrdersByDate?: (dateIST: string) => Promise<OrderRecord[]>;
  onEditOrder?: (orderId: string, payload: any) => Promise<void>;
  onApproveOrder?: (orderId: string) => Promise<void>;
  onUpdateDeliveryStatus: (
    orderId: string,
    status: 'Dispatched' | 'Delivered',
    collection?: {
      collectedAmount?: number;
      collectedMode?: 'Cash' | 'UPI' | 'Cheque';
      collectionNote?: string;
      proofDataUrl?: string;
    }
  ) => Promise<void>;
}

type SortMode = 'shop' | 'address' | 'recent';

export const DeliveryView: React.FC<DeliveryViewProps> = ({
  data,
  activeRole,
  actualRole,
  onFetchOrdersByDate,
  onEditOrder,
  onApproveOrder,
  onUpdateDeliveryStatus,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [repFilter, setRepFilter] = useState('All');
  const [selectedDate, setSelectedDate] = useState<string>(() => data.dateIST);
  const [dateOrders, setDateOrders] = useState<OrderRecord[] | null>(null);
  const [loadingDate, setLoadingDate] = useState(false);
  const [sortBy, setSortBy] = useState<SortMode>('shop');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deliverModalOrder, setDeliverModalOrder] = useState<OrderRecord | null>(null);
  const [collectedAmount, setCollectedAmount] = useState<string>('');
  const [collectedMode, setCollectedMode] = useState<'Cash' | 'UPI' | 'Cheque'>('Cash');
  const [collectionNote, setCollectionNote] = useState<string>('');
  const [upiProof, setUpiProof] = useState<{ dataUrl: string; compressedKB: number } | null>(null);
  const [compressingProof, setCompressingProof] = useState(false);
  const [editingOrderTarget, setEditingOrderTarget] = useState<EditableOrderTarget | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showUpiQr, setShowUpiQr] = useState(false);
  const [orderPage, setOrderPage] = useState(1);

  useEffect(() => {
    setSelectedDate(data.dateIST);
    setDateOrders(null);
  }, [data.dateIST]);

  const reloadSelectedDate = async (targetDate: string) => {
    if (!targetDate) return;
    setSelectedDate(targetDate);
    if (targetDate === data.dateIST) {
      setDateOrders(null);
      return;
    }
    if (!onFetchOrdersByDate) return;
    setLoadingDate(true);
    setErrorMsg(null);
    try {
      const list = await onFetchOrdersByDate(targetDate);
      setDateOrders(list);
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not load orders for ${targetDate}.`);
    } finally {
      setLoadingDate(false);
    }
  };

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';
  const canMarkDispatched =
    !isReadOnlyMonitor &&
    ['delivery', 'dispatch', 'superadmin', 'marketing_coordinator'].includes(activeRole);
  const canMarkDelivered =
    !isReadOnlyMonitor && ['delivery', 'superadmin', 'marketing_coordinator'].includes(activeRole);
  const canReviewRates =
    (activeRole === 'owner' || !isReadOnlyMonitor) &&
    ['superadmin', 'marketing_coordinator', 'sales_manager', 'accountant', 'owner'].includes(
      activeRole
    );
  const showActionColumn = canMarkDispatched || canMarkDelivered || canReviewRates;

  const baseOrders = useMemo(() => {
    if (selectedDate !== data.dateIST && dateOrders !== null) {
      return dateOrders.filter((o) => o.orderDate === selectedDate);
    }
    if (data.deliveryOrders && data.deliveryOrders.length > 0) {
      return data.deliveryOrders.filter((o) => o.orderDate === selectedDate);
    }
    return data.orders.filter(
      (o) => o.visitOutcome === 'Order Booked' && o.orderDate === selectedDate
    );
  }, [selectedDate, data.dateIST, data.deliveryOrders, data.orders, dateOrders]);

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
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [baseOrders, zoneFilter, statusFilter, repFilter, searchQuery, sortBy]);

  const totalOuters = useMemo(
    () =>
      filteredOrders.reduce(
        (sum, o) => sum + o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0),
        0
      ),
    [filteredOrders]
  );

  const totalAmount = useMemo(
    () => filteredOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0),
    [filteredOrders]
  );

  const readyCount = filteredOrders.filter(
    (o) => o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Dispatched'
  ).length;
  const deliveredCount = filteredOrders.filter((o) => o.dispatchStatus === 'Delivered').length;

  useEffect(() => {
    setOrderPage(1);
  }, [zoneFilter, statusFilter, repFilter, searchQuery, sortBy, selectedDate]);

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

  const packingTotals = useMemo(
    () =>
      packingSummary.reduce(
        (acc, p) => ({
          pending: acc.pending + p.pendingOuters,
          dispatched: acc.dispatched + p.dispatchedOuters,
          delivered: acc.delivered + p.deliveredOuters,
          totalOuters: acc.totalOuters + p.totalOuters,
          totalAmount: acc.totalAmount + p.totalAmount,
        }),
        { pending: 0, dispatched: 0, delivered: 0, totalOuters: 0, totalAmount: 0 }
      ),
    [packingSummary]
  );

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
      const sheets: Sheet<File>[] = [
        {
          sheet: 'Total Items to Dispatch',
          data: [headers, ...rows, grandRow],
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
      return `https://www.google.com/maps?q=${lat},${lng}`;
    }
    return null;
  };

  const handleStatusUpdate = async (
    order: OrderRecord,
    status: 'Dispatched' | 'Delivered',
    collection?: {
      collectedAmount?: number;
      collectedMode?: 'Cash' | 'UPI' | 'Cheque';
      collectionNote?: string;
      proofDataUrl?: string;
    }
  ) => {
    setBusyId(order.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onUpdateDeliveryStatus(order.id, status, collection);
      if (selectedDate !== data.dateIST) {
        await reloadSelectedDate(selectedDate);
      }
      setNotice(
        collection?.collectedAmount && collection.collectedAmount > 0
          ? `Order for "${order.accountName}" marked Delivered (${collection.collectedMode} ${formatINR(collection.collectedAmount)} logged for Accountant verification).`
          : `Order for "${order.accountName}" marked as ${status}.`
      );
      setDeliverModalOrder(null);
      setCollectedAmount('');
      setCollectedMode('Cash');
      setCollectionNote('');
      setUpiProof(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update delivery status.');
    } finally {
      setBusyId(null);
    }
  };

  const openDeliverPrompt = (order: OrderRecord) => {
    setDeliverModalOrder(order);
    setCollectedAmount('');
    setCollectedMode('Cash');
    setCollectionNote('');
    setUpiProof(null);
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
        { value: 'Ordered Items', type: String, ...headerStyle },
        { value: 'Order Amount (INR)', type: String, ...headerStyle },
        { value: 'Remarks', type: String, ...headerStyle },
      ];

      const orderRows: Row[] = sortedForExport.map((o) => {
        const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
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
          { value: itemsSummary, type: String, wrap: true },
          { value: Number(o.totalAmount || 0), type: Number, format: '#,##0.00' },
          { value: o.remarks || '', type: String, wrap: true },
        ];
      });

      const totalOrderOutersAll = sortedForExport.reduce(
        (sum, o) => sum + o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0),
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
      await writeXlsxFile(sheets).toFile(`bliss-delivery-orders-${selectedDate}-${suffix}.xlsx`);
      setNotice(`Downloaded ${suffix} Excel sheet for ${selectedDate} (${sortedForExport.length} orders, ${totalOrderOutersAll} outers).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate Excel file.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Delivery Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Orders in Route List</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-zinc-900">
            {filteredOrders.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {totalOuters} total outers
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Pending / Out for Delivery</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-amber-800">
            {readyCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Awaiting delivery completion</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Delivered</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-emerald-700">
            {deliveredCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Completed shop drops</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Total Order Value</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-zinc-900">
            {formatINR(totalAmount)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Across filtered outlets</p>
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

      {/* Filter, Sort & Excel Download Toolbar */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900">
              Shop-Wise &amp; Address-Wise Delivery Orders
            </h2>
            <p className="text-xs text-zinc-500">
              Showing bookings for <strong>{selectedDate}</strong> · Includes full address, phone, GPS &amp; SKU totals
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
              Excel (Total Items)
            </button>
            <button
              type="button"
              disabled={filteredOrders.length === 0 || exporting}
              onClick={() => handleDownloadExcel('shop')}
              title={filteredOrders.length === 0 ? 'No booked orders match current filters' : 'Download Shop-Wise Excel route sheet'}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (Shop-Wise)
            </button>
            <button
              type="button"
              disabled={filteredOrders.length === 0 || exporting}
              onClick={() => handleDownloadExcel('address')}
              title={filteredOrders.length === 0 ? 'No booked orders match current filters' : 'Download Address-Wise Excel route sheet'}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (Address-Wise)
            </button>
          </div>
        </div>

        {packingSummary.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-amber-950 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-amber-800" />
                  Total Items to Be Dispatched ({packingTotals.totalOuters} Outers · {packingSummary.length} Variants)
                </h3>
                <p className="text-[11px] text-amber-900/80">
                  Combined product-wise totals across filtered shops so Dispatch can pull exact stock at once.
                </p>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownloadPackingExcel}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Download Items Excel
              </button>
            </div>

            <div className="overflow-x-auto bg-white rounded-lg border border-amber-200/80 px-3">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2 pr-3 font-medium">Product / SKU</th>
                    <th className="py-2 pr-3 font-medium">Fragrance</th>
                    <th className="py-2 pr-3 font-medium text-right">Pending to Load</th>
                    <th className="py-2 pr-3 font-medium text-right">Dispatched</th>
                    <th className="py-2 pr-3 font-medium text-right">Delivered</th>
                    <th className="py-2 font-medium text-right">Total Outers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {packingSummary.map((p) => (
                    <tr key={`${p.skuName}-${p.fragrance}`} className="hover:bg-zinc-50/60">
                      <td className="py-2 pr-3 font-semibold text-zinc-900">{p.skuName}</td>
                      <td className="py-2 pr-3 text-zinc-700">{p.fragrance}</td>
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
                        {p.totalOuters} outers
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-zinc-200 bg-zinc-50 font-bold text-zinc-900">
                    <td colSpan={2} className="py-2 pr-3">
                      Grand Total ({packingSummary.length} Items)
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
                      {packingTotals.totalOuters} outers
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="relative lg:col-span-4">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search shop, address, zone, phone, rep, or SKU..."
              className="w-full min-h-[40px] pl-9 pr-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:bg-white focus:outline-none focus:border-amber-700"
            />
          </div>

          <div className="lg:col-span-2 flex items-center gap-1.5">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => reloadSelectedDate(e.target.value || data.dateIST)}
              aria-label="Select order date"
              className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2.5 text-xs bg-white font-mono-num"
            />
            {selectedDate !== data.dateIST && (
              <button
                type="button"
                onClick={() => reloadSelectedDate(data.dateIST)}
                className="px-2 py-2 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-700 cursor-pointer whitespace-nowrap"
                title="Jump back to today IST"
              >
                Today
              </button>
            )}
          </div>

          <select
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
            aria-label="Filter by sales rep"
          >
            <option value="All">All Sales Reps</option>
            {repsInOrders.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortMode)}
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
            aria-label="Sort orders"
          >
            <option value="shop">Sort: Shop Name (A-Z)</option>
            <option value="address">Sort: Zone &amp; Address</option>
            <option value="recent">Sort: Newest First</option>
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
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'cards' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              Cards
            </button>
          </div>
        </div>

        {/* Zone & Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-zinc-100">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-medium text-zinc-500 mr-1">Zone:</span>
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
                {z}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {['All', 'Pending', 'Dispatched', 'Delivered', 'Cancelled'].map((st) => (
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
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Orders List: Table or Cards */}
        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            No booked orders match your filters.
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Shop &amp; Contact</th>
                  <th className="py-2.5 pr-4 font-medium">Zone &amp; Full Address</th>
                  <th className="py-2.5 pr-4 font-medium">Items &amp; Rep</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  {showActionColumn && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {loadingDate ? (
                  <tr>
                    <td colSpan={showActionColumn ? 6 : 5} className="py-8 text-center text-zinc-500">
                      Loading route orders for {selectedDate}...
                    </td>
                  </tr>
                ) : paginatedOrders.map((o) => {
                  const mapUrl = getMapUrl(o);
                  const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
                  const isExpanded = expandedOrderId === o.id;
                  const isPendingApproval =
                    o.approvalStatus === 'Pending Approval' && o.dispatchStatus !== 'Cancelled';
                  const canAdjustThisOrder =
                    canReviewRates &&
                    (o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Dispatched');
                  return (
                    <React.Fragment key={o.id}>
                      <tr className="hover:bg-zinc-50/70 align-top">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-zinc-900">{o.accountName}</p>
                          <p className="text-zinc-500 capitalize">
                            {o.accountType}
                            {o.accountContactPerson ? ` · ${o.accountContactPerson}` : ''}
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
                          <p className="font-medium text-zinc-800">{o.accountZone}</p>
                          <p className="text-zinc-600 leading-relaxed">
                            {o.accountAddress || 'Address not entered'}
                          </p>
                          {mapUrl && (
                            <a
                              href={mapUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline mt-0.5"
                            >
                              <MapPin className="w-3 h-3" />
                              Open in Maps
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-semibold text-zinc-800">
                              {outers} outers ({o.items.length} SKU{o.items.length === 1 ? '' : 's'})
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                              className="inline-flex items-center gap-0.5 text-amber-800 underline cursor-pointer"
                            >
                              {isExpanded ? (
                                <>
                                  Hide <ChevronUp className="w-3 h-3" />
                                </>
                              ) : (
                                <>
                                  Items <ChevronDown className="w-3 h-3" />
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-zinc-500 mt-0.5">
                            Rep: {o.repName} · {o.orderDate} ({formatTimeIST(o.createdAt)})
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-right font-mono-num font-bold text-zinc-900 whitespace-nowrap">
                          {formatINR(o.totalAmount)}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap space-y-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                              o.dispatchStatus === 'Delivered'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : o.dispatchStatus === 'Dispatched'
                                ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                : o.dispatchStatus === 'Cancelled'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-amber-50 text-amber-900 border border-amber-200'
                            }`}
                          >
                            {o.dispatchStatus}
                          </span>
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
                                    Approval Pending by Sales Manager
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                    Approved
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
                                  className="px-2 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  {isPendingApproval ? 'Rates / Approve' : 'Edit Rates'}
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
                                      if (selectedDate !== data.dateIST) {
                                        await reloadSelectedDate(selectedDate);
                                      }
                                      setNotice(`Approved order rates for ${o.accountName}.`);
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                              )}
                              {canMarkDispatched && o.dispatchStatus === 'Pending' && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id || isPendingApproval}
                                  onClick={() => handleStatusUpdate(o, 'Dispatched')}
                                  title={
                                    isPendingApproval
                                      ? 'Locked: Approval Pending by Sales Manager'
                                      : 'Mark order Dispatched'
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 disabled:bg-zinc-100 disabled:text-zinc-500 disabled:border-zinc-200 text-zinc-800 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  {isPendingApproval ? (
                                    <>
                                      <Lock className="w-3 h-3" />
                                      Approval Pending
                                    </>
                                  ) : (
                                    'Dispatch'
                                  )}
                                </button>
                              )}
                              {canMarkDelivered &&
                                (o.dispatchStatus === 'Pending' ||
                                  o.dispatchStatus === 'Dispatched') && (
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
                                        Approval Pending
                                      </>
                                    ) : (
                                      <>
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Delivered
                                      </>
                                    )}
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
                                  {it.productName} ({it.fragrance}) ·{' '}
                                  <span className="font-mono-num">
                                    {it.qtyOuters} outers × {formatINR(it.appliedRate)}
                                  </span>{' '}
                                  [{it.schemeApplied || 'Standard'}]
                                </span>
                                <span className="font-mono-num font-semibold text-zinc-900">
                                  {formatINR(it.lineTotal)}
                                </span>
                              </div>
                            ))}
                            {o.remarks && (
                              <p className="text-zinc-600 pt-1 border-t border-zinc-200/60">
                                <strong>Remarks:</strong> {o.remarks}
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
                      <p className="text-sm font-bold text-zinc-900 truncate">{o.accountName}</p>
                      <p className="text-zinc-500 capitalize">
                        {o.accountZone} · {o.accountType}
                        {o.accountContactPerson ? ` · ${o.accountContactPerson}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          o.dispatchStatus === 'Delivered'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : o.dispatchStatus === 'Dispatched'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : o.dispatchStatus === 'Cancelled'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-amber-50 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {o.dispatchStatus}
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
                              Approval Pending by Sales Manager
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                              Approved
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-white border border-zinc-200/80 space-y-1">
                    <p className="text-zinc-800 font-medium flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-amber-800 shrink-0 mt-0.5" />
                      <span>{o.accountAddress || 'Address not entered'}</span>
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
                          Open in Maps
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="font-semibold text-zinc-700 flex items-center gap-1">
                      <Package className="w-3.5 h-3.5 text-zinc-500" />
                      {outers} Outers · Booked by {o.repName} ({o.orderDate})
                    </p>
                    {o.items.map((it) => (
                      <div key={it.id} className="flex justify-between text-zinc-600 pl-4">
                        <span>
                          {it.productName} ({it.fragrance}) × {it.qtyOuters}
                        </span>
                        <span className="font-mono-num font-semibold text-zinc-900">
                          {formatINR(it.lineTotal)}
                        </span>
                      </div>
                    ))}
                    {o.remarks && (
                      <p className="text-zinc-600 pt-1">
                        <strong>Remarks:</strong> {o.remarks}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-zinc-200 flex items-center justify-between gap-2">
                    <span className="font-mono-num text-base font-bold text-zinc-900">
                      {formatINR(o.totalAmount)}
                    </span>
                    {showActionColumn && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canReviewRates &&
                          onEditOrder &&
                          (o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Dispatched') && (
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
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Rates
                            </button>
                          )}
                        {canMarkDispatched && o.dispatchStatus === 'Pending' && (
                          <button
                            type="button"
                            disabled={busyId === o.id || o.approvalStatus === 'Pending Approval'}
                            onClick={() => handleStatusUpdate(o, 'Dispatched')}
                            title={
                              o.approvalStatus === 'Pending Approval'
                                ? 'Locked: Approval Pending by Sales Manager'
                                : 'Mark order Dispatched'
                            }
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 disabled:bg-zinc-100 disabled:text-zinc-500 text-zinc-800 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          >
                            {o.approvalStatus === 'Pending Approval' ? (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                Approval Pending
                              </>
                            ) : (
                              <>
                                <Truck className="w-3.5 h-3.5" />
                                Dispatch
                              </>
                            )}
                          </button>
                        )}
                        {canMarkDelivered &&
                          (o.dispatchStatus === 'Pending' ||
                            o.dispatchStatus === 'Dispatched') && (
                            <button
                              type="button"
                              disabled={
                                busyId === o.id || o.approvalStatus === 'Pending Approval'
                              }
                              onClick={() => openDeliverPrompt(o)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-300 disabled:text-zinc-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                            >
                              {o.approvalStatus === 'Pending Approval' ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  Approval Pending
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Mark Delivered
                                </>
                              )}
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
              const amt = Math.max(0, Number(collectedAmount) || 0);
              handleStatusUpdate(
                deliverModalOrder,
                'Delivered',
                amt > 0
                  ? {
                      collectedAmount: amt,
                      collectedMode,
                      collectionNote: collectionNote.trim() || undefined,
                      proofDataUrl:
                        collectedMode === 'UPI' ? upiProof?.dataUrl || undefined : undefined,
                    }
                  : undefined
              );
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  Confirm Delivery — {deliverModalOrder.accountName}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Order Total: <strong className="font-mono-num">{formatINR(deliverModalOrder.totalAmount)}</strong>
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

            <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 space-y-3 text-xs">
              <p className="font-semibold text-zinc-800">
                Payment Collected at Shop (Optional — leave blank if on Credit / Udhar)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-zinc-600 mb-1">
                    Amount Collected (₹)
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
                    placeholder="0 (Credit / Udhar)"
                    className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 bg-white font-mono-num text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-600 mb-1">
                    Collection Mode
                  </label>
                  <select
                    value={collectedMode}
                    onChange={(e) => setCollectedMode(e.target.value as 'Cash' | 'UPI' | 'Cheque')}
                    className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2.5 bg-white text-xs"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <input
                value={collectionNote}
                onChange={(e) => setCollectionNote(e.target.value)}
                placeholder="Receipt / UPI ref / note (optional)"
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
                    {showUpiQr ? 'Hide Payment QR Code' : 'View A I Enterprises UPI QR Code'}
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
                        Collect: <strong>{formatINR(deliverModalOrder.totalAmount)}</strong> · Ask shopkeeper to scan &amp; pay
                      </p>
                    </div>
                  )}
                  <label className="w-full min-h-[38px] px-3 rounded-lg border border-dashed border-amber-300 bg-white hover:bg-amber-50/40 text-xs font-medium text-zinc-700 flex items-center justify-center gap-2 cursor-pointer">
                    <Camera className="w-4 h-4 text-amber-800" />
                    <span>
                      {compressingProof
                        ? 'Compressing UPI screenshot...'
                        : upiProof
                        ? `UPI Screenshot Attached (${upiProof.compressedKB} KB)`
                        : 'Upload UPI Payment Screenshot (Optional)'}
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
                        Ready to send to Accountant
                      </span>
                      <button
                        type="button"
                        onClick={() => setUpiProof(null)}
                        className="text-[11px] text-red-700 underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeliverModalOrder(null);
                  setShowUpiQr(false);
                }}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === deliverModalOrder.id}
                className="flex-1 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {busyId === deliverModalOrder.id ? 'Saving...' : 'Confirm Delivered'}
              </button>
            </div>
          </form>
        </div>
      )}
      {editingOrderTarget && onEditOrder && (
        <OrderRateApprovalModal
          order={editingOrderTarget}
          products={data.products}
          onClose={() => setEditingOrderTarget(null)}
          onSave={async ({ orderId, items, remarks, rateChangeReason, approve }) => {
            await onEditOrder(orderId, { items, remarks, rateChangeReason, approve });
            if (selectedDate !== data.dateIST) {
              await reloadSelectedDate(selectedDate);
            }
            setNotice(
              approve
                ? `Updated & approved rates for ${editingOrderTarget.accountName}.`
                : `Saved updated rates for ${editingOrderTarget.accountName}.`
            );
          }}
        />
      )}
    </div>
  );
};
