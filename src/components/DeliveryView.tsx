import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  LayoutList,
  MapPin,
  Package,
  Phone,
  Search,
  Table2,
  Truck,
  X,
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import { BootstrapPayload, OrderRecord, UserRole } from '../types';
import { formatINR, formatTimeIST } from '../utils/istDate';
import { isValidNumericDraft } from './NumInput';

interface DeliveryViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onUpdateDeliveryStatus: (
    orderId: string,
    status: 'Dispatched' | 'Delivered',
    collection?: {
      collectedAmount?: number;
      collectedMode?: 'Cash' | 'UPI' | 'Cheque';
      collectionNote?: string;
    }
  ) => Promise<void>;
}

type SortMode = 'shop' | 'address' | 'recent';

export const DeliveryView: React.FC<DeliveryViewProps> = ({
  data,
  activeRole,
  actualRole,
  onUpdateDeliveryStatus,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [repFilter, setRepFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All');
  const [sortBy, setSortBy] = useState<SortMode>('shop');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deliverModalOrder, setDeliverModalOrder] = useState<OrderRecord | null>(null);
  const [collectedAmount, setCollectedAmount] = useState<string>('');
  const [collectedMode, setCollectedMode] = useState<'Cash' | 'UPI' | 'Cheque'>('Cash');
  const [collectionNote, setCollectionNote] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';
  const canUpdateStatus =
    !isReadOnlyMonitor &&
    ['delivery', 'superadmin', 'marketing_coordinator', 'sales_manager'].includes(
      activeRole
    );

  const baseOrders = useMemo(() => {
    if (data.deliveryOrders && data.deliveryOrders.length > 0) {
      return data.deliveryOrders;
    }
    return data.orders.filter((o) => o.visitOutcome === 'Order Booked');
  }, [data.deliveryOrders, data.orders]);

  const zones = useMemo(() => {
    const s = new Set<string>(['All']);
    baseOrders.forEach((o) => {
      if (o.accountZone) s.add(o.accountZone);
    });
    return Array.from(s);
  }, [baseOrders]);

  const dates = useMemo(() => {
    const s = new Set<string>();
    baseOrders.forEach((o) => {
      if (o.orderDate) s.add(o.orderDate);
    });
    return Array.from(s).sort((a, b) => b.localeCompare(a));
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
      if (dateFilter !== 'All' && o.orderDate !== dateFilter) return false;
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
  }, [baseOrders, zoneFilter, statusFilter, repFilter, dateFilter, searchQuery, sortBy]);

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
    }
  ) => {
    setBusyId(order.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onUpdateDeliveryStatus(order.id, status, collection);
      setNotice(
        collection?.collectedAmount && collection.collectedAmount > 0
          ? `Order for "${order.accountName}" marked Delivered (${collection.collectedMode} ${formatINR(collection.collectedAmount)} logged for Accountant verification).`
          : `Order for "${order.accountName}" marked as ${status}.`
      );
      setDeliverModalOrder(null);
      setCollectedAmount('');
      setCollectedMode('Cash');
      setCollectionNote('');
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
      for (const o of sortedForExport) {
        for (const it of o.items) {
          itemRows.push([
            { value: o.orderDate, type: String },
            { value: o.accountName, type: String },
            { value: o.accountZone, type: String },
            { value: o.accountAddress || '', type: String, wrap: true },
            { value: o.accountPhone, type: String },
            { value: it.productName || `SKU #${it.productId}`, type: String },
            { value: it.fragrance, type: String },
            { value: Number(it.qtyOuters || 0), type: Number },
            { value: Number(it.appliedRate || 0), type: Number, format: '#,##0.00' },
            { value: it.schemeApplied || 'Standard', type: String },
            { value: Number(it.lineTotal || 0), type: Number, format: '#,##0.00' },
            { value: o.dispatchStatus, type: String },
          ]);
        }
      }

      const sheets: Sheet<File>[] = [
        {
          sheet: mode === 'address' ? 'Address-Wise Orders' : 'Shop-Wise Orders',
          data: [orderHeaders, ...orderRows],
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
          data: [itemHeaders, ...itemRows],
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
      await writeXlsxFile(sheets).toFile(`bliss-delivery-orders-${data.dateIST}-${suffix}.xlsx`);
      setNotice(`Downloaded ${suffix} Excel sheet (${sortedForExport.length} orders).`);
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
              Orders booked by field representatives · Includes full address, phone, GPS &amp; SKU items
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white font-mono-num"
            aria-label="Filter by order date"
          >
            <option value="All">Recent 14 Days &amp; Active</option>
            {dates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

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
                  {canUpdateStatus && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredOrders.map((o) => {
                  const mapUrl = getMapUrl(o);
                  const outers = o.items.reduce((s, it) => s + Number(it.qtyOuters || 0), 0);
                  const isExpanded = expandedOrderId === o.id;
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
                        <td className="py-3 pr-4 whitespace-nowrap">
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
                        </td>
                        {canUpdateStatus && (
                          <td className="py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {o.dispatchStatus === 'Pending' && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id}
                                  onClick={() => handleStatusUpdate(o, 'Dispatched')}
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-50 text-zinc-800 font-semibold cursor-pointer"
                                >
                                  Dispatch
                                </button>
                              )}
                              {(o.dispatchStatus === 'Pending' ||
                                o.dispatchStatus === 'Dispatched') && (
                                <button
                                  type="button"
                                  disabled={busyId === o.id}
                                  onClick={() => openDeliverPrompt(o)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Delivered
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                      {isExpanded && (
                        <tr className="bg-zinc-50/80">
                          <td colSpan={canUpdateStatus ? 6 : 5} className="px-4 py-3 space-y-1.5">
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
            {filteredOrders.map((o) => {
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
                    <span
                      className={`px-2 py-0.5 rounded-md font-semibold shrink-0 ${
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
                    {canUpdateStatus && (
                      <div className="flex items-center gap-2">
                        {o.dispatchStatus === 'Pending' && (
                          <button
                            type="button"
                            disabled={busyId === o.id}
                            onClick={() => handleStatusUpdate(o, 'Dispatched')}
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Dispatch
                          </button>
                        )}
                        {(o.dispatchStatus === 'Pending' ||
                          o.dispatchStatus === 'Dispatched') && (
                          <button
                            type="button"
                            disabled={busyId === o.id}
                            onClick={() => openDeliverPrompt(o)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark Delivered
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
      </section>

      {deliverModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setDeliverModalOrder(null)}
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
                    }
                  : undefined
              );
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl"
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
                onClick={() => setDeliverModalOrder(null)}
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
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeliverModalOrder(null)}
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
    </div>
  );
};
