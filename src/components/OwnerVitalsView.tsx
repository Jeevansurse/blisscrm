import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Lock,
  MapPin,
  MessageSquare,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import { BootstrapPayload, RangeReportPayload, UserRole } from '../types';
import {
  buildEODWhatsAppReport,
  buildRepDailyReports,
  DateRangePreset,
  formatINR,
  formatTimeIST,
  resolveDateRange,
} from '../utils/istDate';
import { DateRangeBar } from './DateRangeBar';
import { NumInput } from './NumInput';
import { PaginationBar } from './PaginationBar';
import { EditableOrderTarget, OrderRateApprovalModal } from './OrderRateApprovalModal';
import { UserAvatar } from './UserAvatar';
import { isMarketingManagerRole, maskSuperadminDisplay, sanitizeCsvCell } from '../utils/crmLogic';
const LiveRepMap = lazy(() =>
  import('./LiveRepMap').then((m) => ({ default: m.LiveRepMap }))
);
const RepActivityBarChart = lazy(() =>
  import('./RepActivityBarChart').then((m) => ({ default: m.RepActivityBarChart }))
);

interface OwnerVitalsViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onSaveBeat: (payload: any) => Promise<void>;
  onUploadRepBeatShops?: (payload: {
    salesRepId: string;
    beatDate: string;
    mode: 'replace' | 'append';
    shops: Array<{
      shopName: string;
      phone?: string;
      zoneName?: string;
      accountTier?: string;
      notes?: string;
    }>;
  }) => Promise<any>;
  onClearRepBeatShops?: (salesRepId: string, beatDate: string) => Promise<any>;
  onApproveOrder?: (orderId: string) => Promise<void>;
  onEditOrder?: (orderId: string, payload: any) => Promise<void>;
  onReviewB2BApplication?: (
    appId: string,
    payload: { action: 'Approve' | 'Reject'; reviewNotes?: string }
  ) => Promise<void>;
  onFetchRangeReport?: (dateFrom: string, dateTo: string) => Promise<RangeReportPayload>;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export const OwnerVitalsView: React.FC<OwnerVitalsViewProps> = ({
  data,
  activeRole,
  actualRole,
  onSaveBeat,
  onUploadRepBeatShops,
  onClearRepBeatShops,
  onApproveOrder,
  onEditOrder,
  onReviewB2BApplication,
  onFetchRangeReport,
  onRefresh,
  refreshing,
}) => {
  const [copiedEOD, setCopiedEOD] = useState(false);
  const [selectedRepReportId, setSelectedRepReportId] = useState<string>('ALL');
  const [copiedRepReport, setCopiedRepReport] = useState(false);
  const [inspectPhoto, setInspectPhoto] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [activityPage, setActivityPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [editingOrderTarget, setEditingOrderTarget] = useState<EditableOrderTarget | null>(null);
  const [approvingOrderId, setApprovingOrderId] = useState<string | null>(null);
  const [sampleDateFilter, setSampleDateFilter] = useState<'today' | 'all'>('today');
  const [sampleRepFilter, setSampleRepFilter] = useState<string>('All');
  const [samplePage, setSamplePage] = useState(1);
  const [exportingSamples, setExportingSamples] = useState(false);
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('today');
  const [rangeMonthStr, setRangeMonthStr] = useState<string>(() => data.dateIST.slice(0, 7));
  const [rangeCustomFrom, setRangeCustomFrom] = useState<string>(() => data.dateIST);
  const [rangeCustomTo, setRangeCustomTo] = useState<string>(() => data.dateIST);
  const [rangeReport, setRangeReport] = useState<RangeReportPayload | null>(null);
  const [loadingRange, setLoadingRange] = useState(false);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [exportingRangeXlsx, setExportingRangeXlsx] = useState(false);
  const [attendanceRepFilter, setAttendanceRepFilter] = useState<string>('ALL');
  const [attendancePage, setAttendancePage] = useState(1);
  const [beatError, setBeatError] = useState<string | null>(null);
  const [excelBeatMode, setExcelBeatMode] = useState<'replace' | 'append'>('replace');
  const [parsedBeatShops, setParsedBeatShops] = useState<
    Array<{ shopName: string; phone: string; zoneName: string; accountTier: string; notes: string }>
  >([]);
  const [parsedFileName, setParsedFileName] = useState<string>('');
  const [uploadingBeatExcel, setUploadingBeatExcel] = useState(false);
  const [fbCategoryFilter, setFbCategoryFilter] = useState<string>('ALL');
  const [fbAuthorFilter, setFbAuthorFilter] = useState<string>('ALL');
  const [fbPage, setFbPage] = useState(1);
  const [reviewingAppId, setReviewingAppId] = useState<string | null>(null);
  const [b2bReviewNotes, setB2bReviewNotes] = useState<Record<string, string>>({});
  const [b2bNotice, setB2bNotice] = useState<string | null>(null);
  const [b2bError, setB2bError] = useState<string | null>(null);

  const canAccessRangeReports = actualRole === 'superadmin' && activeRole === 'superadmin';

  const activeRange = useMemo(
    () =>
      resolveDateRange(rangePreset, data.dateIST, rangeMonthStr, rangeCustomFrom, rangeCustomTo),
    [rangePreset, data.dateIST, rangeMonthStr, rangeCustomFrom, rangeCustomTo]
  );

  useEffect(() => {
    if (!canAccessRangeReports || !onFetchRangeReport) {
      setRangeReport(null);
      setRangeError(null);
      return;
    }
    let cancelled = false;
    setLoadingRange(true);
    setRangeError(null);
    onFetchRangeReport(activeRange.dateFrom, activeRange.dateTo)
      .then((res) => {
        if (!cancelled) setRangeReport(res);
      })
      .catch((err: any) => {
        if (!cancelled) setRangeError(err?.message || 'Could not load range report.');
      })
      .finally(() => {
        if (!cancelled) setLoadingRange(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canAccessRangeReports, onFetchRangeReport, activeRange.dateFrom, activeRange.dateTo, data.orders.length, data.dailyBeats.length]);
  const [beatNotice, setBeatNotice] = useState<string | null>(null);
  const [beatForm, setBeatForm] = useState(() => {
    const firstRep = data.users.find((u) => u.role === 'sales_rep' && u.isActive);
    const existingBeat = firstRep
      ? data.dailyBeats.find((b) => b.salesRepId === firstRep.id)
      : undefined;
    return {
      beatDate: data.dateIST,
      salesRepId: firstRep?.id || '',
      zoneName: existingBeat?.zoneName || firstRep?.assignedZone || 'Badnapur & Karmad',
      targetVisits: existingBeat?.targetVisits ?? 45,
      targetConversions: existingBeat?.targetConversions ?? 25,
      targetNewShops: existingBeat?.targetNewShops ?? 10,
      targetRevenue: existingBeat?.targetRevenue ?? 18450,
      status: existingBeat?.status === 'Pending' ? 'Pending' : 'Approved',
    };
  });
  const [savingBeat, setSavingBeat] = useState(false);

  const sortedActivityOrders = useMemo(
    () => [...data.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.orders]
  );
  const paginatedActivityOrders = sortedActivityOrders.slice(
    (activityPage - 1) * 10,
    activityPage * 10
  );
  const canEditOrderRates =
    (activeRole === 'owner' ||
      (activeRole !== 'admin' &&
        !isMarketingManagerRole(activeRole) &&
        actualRole !== 'owner' &&
        actualRole !== 'admin' &&
        !isMarketingManagerRole(actualRole))) &&
    ['superadmin', 'marketing_coordinator', 'sales_manager', 'accountant', 'owner'].includes(
      activeRole
    );
  const canViewGovernance =
    (activeRole === 'owner' ||
      activeRole === 'admin' ||
      activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator') &&
    !isMarketingManagerRole(actualRole);

  const orderAuditLogs = data.orderAuditLogs || [];
  const paginatedAuditLogs = orderAuditLogs.slice((auditPage - 1) * 10, auditPage * 10);

  const governanceMetrics = useMemo(() => {
    const bookedToday = data.orders.filter(
      (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
    );
    const pendingApprovals = bookedToday.filter((o) => o.approvalStatus === 'Pending Approval').length;
    const approvedToday = bookedToday.filter((o) => o.approvalStatus === 'Approved');
    let totalTurnaroundMins = 0;
    let turnaroundCount = 0;
    for (const o of approvedToday) {
      if (o.approvedAt && o.createdAt) {
        const diffMs = new Date(o.approvedAt).getTime() - new Date(o.createdAt).getTime();
        if (Number.isFinite(diffMs) && diffMs >= 0) {
          totalTurnaroundMins += diffMs / 60000;
          turnaroundCount += 1;
        }
      }
    }
    const avgTurnaroundMin =
      turnaroundCount > 0 ? Math.round(totalTurnaroundMins / turnaroundCount) : null;
    const assignedRepsSet = new Set(data.dailyBeats.map((b) => b.salesRepId));
    const rateChangeAudits = orderAuditLogs.filter(
      (l) => Math.abs(l.afterTotal - l.beforeTotal) > 0.01 && l.actionType !== 'CANCELLED'
    );
    const beforeSum = rateChangeAudits.reduce((s, l) => s + l.beforeTotal, 0);
    const afterSum = rateChangeAudits.reduce((s, l) => s + l.afterTotal, 0);
    return {
      assignedBeatsCount: assignedRepsSet.size,
      pendingApprovals,
      approvedTodayCount: approvedToday.length,
      avgTurnaroundMin,
      rateChangeCount: rateChangeAudits.length,
      netVariance: afterSum - beforeSum,
    };
  }, [data.orders, data.dailyBeats, orderAuditLogs]);

  useEffect(() => {
    setActivityPage(1);
  }, [data.dateIST]);

  const loadRepIntoBeatForm = (repId: string, targetDate = data.dateIST) => {
    const rep = data.users.find((u) => u.id === repId);
    const existing = data.dailyBeats.find(
      (b) => b.salesRepId === repId && b.beatDate === targetDate
    );
    setBeatForm({
      beatDate: targetDate,
      salesRepId: repId,
      zoneName: existing?.zoneName || rep?.assignedZone || '',
      targetVisits: existing?.targetVisits ?? 45,
      targetConversions: existing?.targetConversions ?? 25,
      targetNewShops: existing?.targetNewShops ?? 10,
      targetRevenue: existing?.targetRevenue ?? 18450,
      status: existing?.status === 'Pending' ? 'Pending' : 'Approved',
    });
  };

  useEffect(() => {
    setBeatForm((prev) => {
      const existing = data.dailyBeats.find(
        (b) => b.salesRepId === prev.salesRepId && b.beatDate === data.dateIST
      );
      const rep = data.users.find((u) => u.id === prev.salesRepId);
      return {
        ...prev,
        beatDate: data.dateIST,
        zoneName: existing?.zoneName || rep?.assignedZone || prev.zoneName,
        targetVisits: existing?.targetVisits ?? 45,
        targetConversions: existing?.targetConversions ?? 25,
        targetNewShops: existing?.targetNewShops ?? 10,
        targetRevenue: existing?.targetRevenue ?? 18450,
        status: existing?.status === 'Pending' ? 'Pending' : 'Approved',
      };
    });
  }, [data.dateIST, data.dailyBeats, data.users]);

  const knownZones = useMemo(() => {
    const s = new Set<string>();
    data.accounts.forEach((a) => {
      if (a.zone) s.add(a.zone);
    });
    data.dailyBeats.forEach((b) => {
      if (b.zoneName) s.add(b.zoneName);
    });
    return Array.from(s).sort();
  }, [data.accounts, data.dailyBeats]);

  const totalVisits = data.orders.length;
  const bookedOrders = useMemo(
    () =>
      data.orders.filter(
        (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
      ),
    [data.orders]
  );
  const cancelledOrders = useMemo(
    () =>
      data.orders.filter(
        (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus === 'Cancelled'
      ),
    [data.orders]
  );
  const cancelledRevenue = cancelledOrders.reduce(
    (sum, o) => sum + Number(o.totalAmount || 0),
    0
  );
  const totalConversions = bookedOrders.length;
  const repeatCount = bookedOrders.filter((o) => o.isRepeatOrder).length;
  const repeatPct =
    totalConversions > 0 ? Math.round((repeatCount / totalConversions) * 100) : 0;
  const totalRevenue = bookedOrders.reduce(
    (sum, o) => sum + Number(o.totalAmount || 0),
    0
  );
  const rateVarianceToday = bookedOrders.reduce(
    (sum, o) =>
      sum + (Number(o.totalAmount || 0) - Number(o.originalTotalAmount ?? o.totalAmount ?? 0)),
    0
  );
  const newShopsToday = data.accounts.filter((a) =>
    a.createdAt?.startsWith(data.dateIST)
  ).length;
  const lowStockSkus = data.stockSummary.filter((s) => s.isLowStock);
  const salesReps = data.users.filter((u) => u.role === 'sales_rep' && u.isActive);

  const targetVisits =
    data.dailyBeats.length > 0
      ? data.dailyBeats.reduce((sum, b) => sum + b.targetVisits, 0)
      : 45;
  const targetConversions =
    data.dailyBeats.length > 0
      ? data.dailyBeats.reduce((sum, b) => sum + b.targetConversions, 0)
      : 25;
  const targetNewShops =
    data.dailyBeats.length > 0
      ? data.dailyBeats.reduce((sum, b) => sum + b.targetNewShops, 0)
      : 10;
  const targetRevenue = useMemo(() => {
    if (salesReps.length === 0) return 18450;
    return salesReps.reduce((sum, rep) => {
      const beat = data.dailyBeats.find((b) => b.salesRepId === rep.id);
      return sum + Number(beat?.targetRevenue ?? 18450);
    }, 0);
  }, [salesReps, data.dailyBeats]);

  const repChartData = useMemo(() => {
    return salesReps.map((rep) => {
      const repOrders = data.orders.filter((o) => o.salesRepId === rep.id);
      const booked = repOrders.filter(
        (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
      );
      const newShops = data.accounts.filter(
        (a) => a.createdAt?.startsWith(data.dateIST) && a.createdBy === rep.id
      ).length;
      return {
        name: rep.fullName.split(' ').slice(0, 2).join(' '),
        visits: repOrders.length,
        orders: booked.length,
        newShops,
        revenue: booked.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
      };
    });
  }, [salesReps, data.orders, data.accounts, data.dateIST]);

  const zonePerformance = useMemo(() => {
    const map = new Map<
      string,
      {
        zone: string;
        totalVisits: number;
        bookedOrders: number;
        newShops: number;
        repeatOrders: number;
        bookingValue: number;
      }
    >();
    const getOrCreateZone = (rawZone?: string | null) => {
      const zone = (rawZone || 'Unassigned').trim() || 'Unassigned';
      const existing = map.get(zone);
      if (existing) return existing;
      const created = {
        zone,
        totalVisits: 0,
        bookedOrders: 0,
        newShops: 0,
        repeatOrders: 0,
        bookingValue: 0,
      };
      map.set(zone, created);
      return created;
    };

    for (const o of data.orders) {
      const entry = getOrCreateZone(o.accountZone);
      entry.totalVisits += 1;
      if (o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled') {
        entry.bookedOrders += 1;
        entry.bookingValue += Number(o.totalAmount || 0);
        if (o.isRepeatOrder) {
          entry.repeatOrders += 1;
        }
      }
    }

    for (const acc of data.accounts) {
      if (!acc.createdAt?.startsWith(data.dateIST)) continue;
      const entry = getOrCreateZone(acc.zone);
      entry.newShops += 1;
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        b.bookingValue - a.bookingValue ||
        b.totalVisits - a.totalVisits ||
        b.newShops - a.newShops
    );
  }, [data.orders, data.accounts, data.dateIST]);

  const eodReportText = useMemo(
    () =>
      buildEODWhatsAppReport({
        dateIST: data.dateIST,
        totalVisits,
        totalConversions,
        newShopsToday,
        targetVisits,
        targetConversions,
        targetNewShops,
        targetRevenue,
        repeatPct,
        totalRevenue,
        activeLeads: data.leads.filter((l) => l.stage !== 'Lost' && l.stage !== 'Converted').length,
        lowStockCount: lowStockSkus.length,
        orders: data.orders,
        accounts: data.accounts,
        users: data.users,
        dailyBeats: data.dailyBeats,
        repLocations: data.repLocations,
      }),
    [
      data.dateIST,
      totalVisits,
      totalConversions,
      newShopsToday,
      targetVisits,
      targetConversions,
      targetNewShops,
      targetRevenue,
      repeatPct,
      totalRevenue,
      data.leads,
      lowStockSkus.length,
      data.orders,
      data.accounts,
      data.users,
      data.dailyBeats,
      data.repLocations,
    ]
  );

  const handleCopyEOD = () => {
    navigator.clipboard.writeText(eodReportText);
    setCopiedEOD(true);
    setTimeout(() => setCopiedEOD(false), 2500);
  };

  const repDailyReports = useMemo(
    () =>
      buildRepDailyReports({
        dateIST: data.dateIST,
        orders: data.orders,
        accounts: data.accounts,
        users: data.users,
        dailyBeats: data.dailyBeats,
        shopSamples: data.shopSamples,
        repLocations: data.repLocations,
      }),
    [
      data.dateIST,
      data.orders,
      data.accounts,
      data.users,
      data.dailyBeats,
      data.shopSamples,
      data.repLocations,
    ]
  );

  const selectedRepReportText = useMemo(() => {
    const filtered =
      selectedRepReportId === 'ALL'
        ? repDailyReports
        : repDailyReports.filter((r) => r.repId === selectedRepReportId);
    if (filtered.length === 0) return 'No rep activity logged yet today.';
    return filtered.map((r) => r.formattedText).join('\n\n────────────────\n\n');
  }, [repDailyReports, selectedRepReportId]);

  const handleCopyRepReport = () => {
    navigator.clipboard.writeText(selectedRepReportText);
    setCopiedRepReport(true);
    setTimeout(() => setCopiedRepReport(false), 2500);
  };

  const handleExportCSV = () => {
    const header = [
      'Date (IST)',
      'Time (IST)',
      'Sales Rep',
      'Outlet',
      'Zone',
      'Tier',
      'Outcome',
      'Repeat Order',
      'Booking Value (INR)',
      'Dispatch Status',
      'GPS Lat',
      'GPS Lng',
    ];
    const userById = new Map(
      data.users.map((u) => [u.id, maskSuperadminDisplay(u.fullName, activeRole)])
    );
    const rows = data.orders.map((o) => [
      o.orderDate,
      formatTimeIST(o.createdAt),
      maskSuperadminDisplay(o.repName, activeRole),
      o.accountName,
      o.accountZone,
      o.accountType,
      o.visitOutcome,
      o.isRepeatOrder ? 'Yes' : 'No',
      o.totalAmount,
      o.dispatchStatus,
      o.checkinLat ?? '',
      o.checkinLng ?? '',
    ]);
    const newShopRows = data.accounts
      .filter((a) => a.createdAt?.startsWith(data.dateIST))
      .map((a) => [
        data.dateIST,
        formatTimeIST(a.createdAt),
        (a.createdBy && userById.get(a.createdBy)) || 'Sales Team',
        a.businessName,
        a.zone,
        a.accountType,
        'New Shop Added',
        'No',
        0,
        '—',
        a.latitude ?? '',
        a.longitude ?? '',
      ]);
    const csv = [header, ...rows, ...newShopRows]
      .map((r) => r.map((v) => `"${sanitizeCsvCell(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bliss-crm-field-report-${data.dateIST}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredAttendanceRows = useMemo(() => {
    const rows = rangeReport?.dailyRows || [];
    if (attendanceRepFilter === 'ALL') return rows;
    return rows.filter((r) => r.repId === attendanceRepFilter);
  }, [rangeReport?.dailyRows, attendanceRepFilter]);

  useEffect(() => {
    setAttendancePage(1);
  }, [attendanceRepFilter, activeRange.dateFrom, activeRange.dateTo]);

  const paginatedAttendanceRows = useMemo(
    () => filteredAttendanceRows.slice((attendancePage - 1) * 10, attendancePage * 10),
    [filteredAttendanceRows, attendancePage]
  );

  const exportDetailedRangeExcel = async () => {
    if (!rangeReport || exportingRangeXlsx) return;
    setExportingRangeXlsx(true);
    setRangeError(null);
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

      // Sheet 1: Rep Summary
      const repHeaders: Row = [
        { value: 'Sales Rep', type: String, ...headerStyle },
        { value: 'Assigned Zone', type: String, ...headerStyle },
        { value: 'Days Present', type: String, ...headerStyle },
        { value: 'Visits', type: String, ...headerStyle },
        { value: 'Booked Orders', type: String, ...headerStyle },
        { value: 'New Counter', type: String, ...headerStyle },
        { value: 'Old Counter', type: String, ...headerStyle },
        { value: 'New Shops Added', type: String, ...headerStyle },
        { value: 'Samples (Pcs)', type: String, ...headerStyle },
        { value: 'Clicks After 1st Photo', type: String, ...headerStyle },
        { value: 'Total KM', type: String, ...headerStyle },
        { value: 'Target (INR)', type: String, ...headerStyle },
        { value: 'Booking Value (INR)', type: String, ...headerStyle },
        { value: 'Achievement %', type: String, ...headerStyle },
      ];
      const repRows: Row[] = rangeReport.repSummary.map((r) => {
        const ach = r.targetRevenue > 0 ? Math.round((r.achievedRevenue / r.targetRevenue) * 100) : 0;
        return [
          { value: r.repName, type: String, fontWeight: 'bold' as const },
          { value: r.zone || '', type: String },
          { value: r.daysPresent, type: Number },
          { value: r.visits, type: Number },
          { value: r.bookedOrders, type: Number },
          { value: r.newCounterOrders, type: Number },
          { value: r.oldCounterOrders, type: Number },
          { value: r.newShopsAdded, type: Number },
          { value: r.samplePieces, type: Number },
          { value: r.clicksAfterFirstPhoto, type: Number },
          { value: r.totalKm, type: Number, format: '0.0' },
          { value: r.targetRevenue, type: Number, format: '#,##0.00' },
          { value: r.achievedRevenue, type: Number, format: '#,##0.00' },
          { value: `${ach}%`, type: String },
        ];
      });
      const repTotalRow: Row = [
        { value: `TOTAL (${rangeReport.repSummary.length} Reps)`, type: String, ...totalStyle },
        { value: `${rangeReport.dateFrom} to ${rangeReport.dateTo}`, type: String, ...totalStyle },
        { value: rangeReport.repSummary.reduce((s, r) => s + r.daysPresent, 0), type: Number, ...totalStyle },
        { value: rangeReport.totals.visits, type: Number, ...totalStyle },
        { value: rangeReport.totals.bookedOrders, type: Number, ...totalStyle },
        { value: rangeReport.repSummary.reduce((s, r) => s + r.newCounterOrders, 0), type: Number, ...totalStyle },
        { value: rangeReport.repSummary.reduce((s, r) => s + r.oldCounterOrders, 0), type: Number, ...totalStyle },
        { value: rangeReport.totals.newShopsAdded, type: Number, ...totalStyle },
        { value: rangeReport.totals.samplePieces, type: Number, ...totalStyle },
        { value: rangeReport.repSummary.reduce((s, r) => s + r.clicksAfterFirstPhoto, 0), type: Number, ...totalStyle },
        { value: rangeReport.totals.totalKm, type: Number, format: '0.0', ...totalStyle },
        { value: rangeReport.repSummary.reduce((s, r) => s + r.targetRevenue, 0), type: Number, format: '#,##0.00', ...totalStyle },
        { value: rangeReport.totals.revenue, type: Number, format: '#,##0.00', ...totalStyle },
        { value: '', type: String, ...totalStyle },
      ];

      // Sheet 2: Attendance & Daily Activity
      const attHeaders: Row = [
        { value: 'Date (IST)', type: String, ...headerStyle },
        { value: 'Sales Rep', type: String, ...headerStyle },
        { value: 'Status', type: String, ...headerStyle },
        { value: 'App Login Time', type: String, ...headerStyle },
        { value: 'Last Active Time', type: String, ...headerStyle },
        { value: 'Active Span', type: String, ...headerStyle },
        { value: 'Check-In Time', type: String, ...headerStyle },
        { value: '1st Storefront Photo', type: String, ...headerStyle },
        { value: 'Clicks After 1st Photo', type: String, ...headerStyle },
        { value: 'Closing Time', type: String, ...headerStyle },
        { value: 'Field Working Hours', type: String, ...headerStyle },
        { value: 'Daily KM', type: String, ...headerStyle },
        { value: 'Visits', type: String, ...headerStyle },
        { value: 'Orders', type: String, ...headerStyle },
        { value: 'New Shops', type: String, ...headerStyle },
        { value: 'Samples (Pcs)', type: String, ...headerStyle },
        { value: 'Booking Value (INR)', type: String, ...headerStyle },
      ];
      const attRows: Row[] = rangeReport.dailyRows.map((d) => {
        const hrs = Math.floor((d.workingMinutes || 0) / 60);
        const mins = (d.workingMinutes || 0) % 60;
        const workStr = d.workingMinutes > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m` : '—';
        const aHrs = Math.floor((d.activeMinutes || 0) / 60);
        const aMins = (d.activeMinutes || 0) % 60;
        const activeStr = (d.activeMinutes || 0) > 0 ? `${aHrs}h ${String(aMins).padStart(2, '0')}m` : '—';
        return [
          { value: d.date, type: String },
          { value: d.repName, type: String, fontWeight: 'bold' as const },
          { value: d.attendanceNote || (d.isPresent ? 'Present' : 'Absent'), type: String },
          { value: d.firstLoginAt ? formatTimeIST(d.firstLoginAt) : '—', type: String },
          { value: d.lastActiveAt ? formatTimeIST(d.lastActiveAt) : '—', type: String },
          { value: activeStr, type: String },
          { value: d.reportingCheckinAt ? formatTimeIST(d.reportingCheckinAt) : '—', type: String },
          { value: d.firstOutletCheckinAt ? formatTimeIST(d.firstOutletCheckinAt) : '—', type: String },
          { value: d.clicksAfterFirstPhoto, type: Number },
          { value: d.closingAt ? formatTimeIST(d.closingAt) : '—', type: String },
          { value: workStr, type: String },
          { value: d.distanceKm, type: Number, format: '0.0' },
          { value: d.visits, type: Number },
          { value: d.bookedOrders, type: Number },
          { value: d.newShopsAdded, type: Number },
          { value: d.samplePieces, type: Number },
          { value: d.achievedRevenue, type: Number, format: '#,##0.00' },
        ];
      });

      // Sheet 3: Detailed Orders
      const ordHeaders: Row = [
        { value: 'Order Date', type: String, ...headerStyle },
        { value: 'Time (IST)', type: String, ...headerStyle },
        { value: 'Sales Rep', type: String, ...headerStyle },
        { value: 'Outlet / Shop', type: String, ...headerStyle },
        { value: 'Tier', type: String, ...headerStyle },
        { value: 'Zone', type: String, ...headerStyle },
        { value: 'Outcome', type: String, ...headerStyle },
        { value: 'Repeat Order', type: String, ...headerStyle },
        { value: 'Outers', type: String, ...headerStyle },
        { value: 'Items Summary', type: String, ...headerStyle },
        { value: 'Amount (INR)', type: String, ...headerStyle },
        { value: 'Dispatch Status', type: String, ...headerStyle },
        { value: 'Remarks', type: String, ...headerStyle },
      ];
      const ordRows: Row[] = rangeReport.orderRows.map((o) => [
        { value: o.orderDate, type: String },
        { value: formatTimeIST(o.createdAt), type: String },
        { value: o.repName, type: String },
        { value: o.accountName, type: String },
        { value: o.accountType.toUpperCase(), type: String },
        { value: o.zone, type: String },
        { value: o.visitOutcome, type: String },
        { value: o.isRepeatOrder ? 'Yes' : 'No', type: String },
        { value: o.outers, type: Number },
        { value: o.itemsSummary || '', type: String, wrap: true },
        { value: o.totalAmount, type: Number, format: '#,##0.00' },
        { value: o.dispatchStatus, type: String },
        { value: o.remarks || '', type: String, wrap: true },
      ]);

      // Sheet 4: Zone Summary
      const zHeaders: Row = [
        { value: 'Market Zone', type: String, ...headerStyle },
        { value: 'Total Visits', type: String, ...headerStyle },
        { value: 'Booked Orders', type: String, ...headerStyle },
        { value: 'New Shops Added', type: String, ...headerStyle },
        { value: 'Booking Value (INR)', type: String, ...headerStyle },
      ];
      const zRows: Row[] = rangeReport.zoneSummary.map((z) => [
        { value: z.zone, type: String, fontWeight: 'bold' as const },
        { value: z.visits, type: Number },
        { value: z.orders, type: Number },
        { value: z.newShops, type: Number },
        { value: z.revenue, type: Number, format: '#,##0.00' },
      ]);

      const sheets: Sheet<File>[] = [
        {
          sheet: 'Rep Summary',
          data: [repHeaders, ...repRows, repTotalRow],
          stickyRowsCount: 1,
          columns: [
            { width: 24 }, { width: 18 }, { width: 12 }, { width: 10 }, { width: 12 },
            { width: 12 }, { width: 12 }, { width: 14 }, { width: 12 }, { width: 18 },
            { width: 11 }, { width: 14 }, { width: 16 }, { width: 13 },
          ],
        },
        {
          sheet: 'Attendance & Activity',
          data: [attHeaders, ...attRows],
          stickyRowsCount: 1,
          columns: [
            { width: 13 }, { width: 22 }, { width: 24 }, { width: 14 }, { width: 14 },
            { width: 12 }, { width: 14 }, { width: 16 }, { width: 18 }, { width: 14 },
            { width: 14 }, { width: 11 }, { width: 9 }, { width: 9 }, { width: 11 },
            { width: 12 }, { width: 16 },
          ],
        },
        ...(rangeReport.staffAttendance && rangeReport.staffAttendance.length > 0
          ? [
              {
                sheet: 'Staff & Ops Attendance',
                stickyRowsCount: 1,
                data: [
                  [
                    { value: 'Date (IST)', type: String, ...headerStyle },
                    { value: 'Staff Name', type: String, ...headerStyle },
                    { value: 'Role', type: String, ...headerStyle },
                    { value: 'Status', type: String, ...headerStyle },
                    { value: 'First Login', type: String, ...headerStyle },
                    { value: 'Last Active', type: String, ...headerStyle },
                    { value: 'Active Hours', type: String, ...headerStyle },
                    { value: 'CRM Actions', type: String, ...headerStyle },
                    { value: 'Work Breakdown', type: String, ...headerStyle },
                  ],
                  ...rangeReport.staffAttendance.map((st) => {
                    const ah = Math.floor((st.activeMinutes || 0) / 60);
                    const am = (st.activeMinutes || 0) % 60;
                    return [
                      { value: st.date, type: String },
                      { value: maskSuperadminDisplay(st.staffName, activeRole), type: String, fontWeight: 'bold' as const },
                      { value: st.roleLabel, type: String },
                      { value: st.statusLabel, type: String },
                      { value: st.firstLoginAt ? formatTimeIST(st.firstLoginAt) : '—', type: String },
                      { value: st.lastActiveAt ? formatTimeIST(st.lastActiveAt) : '—', type: String },
                      { value: st.activeMinutes > 0 ? `${ah}h ${String(am).padStart(2, '0')}m` : '—', type: String },
                      { value: st.actionsCount, type: Number },
                      { value: st.actionSummary, type: String, wrap: true },
                    ];
                  }),
                ],
                columns: [
                  { width: 13 }, { width: 22 }, { width: 20 }, { width: 24 }, { width: 13 },
                  { width: 13 }, { width: 12 }, { width: 12 }, { width: 42 },
                ],
              },
            ]
          : []),
        {
          sheet: 'Detailed Orders',
          data: [ordHeaders, ...ordRows],
          stickyRowsCount: 1,
          columns: [
            { width: 13 }, { width: 12 }, { width: 22 }, { width: 26 }, { width: 12 },
            { width: 16 }, { width: 15 }, { width: 11 }, { width: 9 }, { width: 42 },
            { width: 15 }, { width: 14 }, { width: 28 },
          ],
        },
        {
          sheet: 'Zone Summary',
          data: [zHeaders, ...zRows],
          stickyRowsCount: 1,
          columns: [
            { width: 24 }, { width: 13 }, { width: 14 }, { width: 15 }, { width: 18 },
          ],
        },
      ];

      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const fileSlug =
        rangeReport.dateFrom === rangeReport.dateTo
          ? rangeReport.dateFrom
          : `${rangeReport.dateFrom}_to_${rangeReport.dateTo}`;
      await writeXlsxFile(sheets).toFile(`bliss-vitals-detailed-report-${fileSlug}.xlsx`);
    } catch (err: any) {
      setRangeError(err?.message || 'Could not export detailed Excel report.');
    } finally {
      setExportingRangeXlsx(false);
    }
  };

  const allShopSamples = data.shopSamples || [];
  const filteredShopSamples = useMemo(
    () =>
      allShopSamples.filter((s) => {
        if (sampleDateFilter === 'today' && s.sampleDate !== data.dateIST) return false;
        if (sampleRepFilter !== 'All' && s.salesRepId !== sampleRepFilter) return false;
        return true;
      }),
    [allShopSamples, sampleDateFilter, sampleRepFilter, data.dateIST]
  );

  useEffect(() => {
    setSamplePage(1);
  }, [sampleDateFilter, sampleRepFilter, allShopSamples.length]);

  const SAMPLE_PAGE_SIZE = 10;
  const paginatedShopSamples = useMemo(
    () =>
      filteredShopSamples.slice(
        (samplePage - 1) * SAMPLE_PAGE_SIZE,
        samplePage * SAMPLE_PAGE_SIZE
      ),
    [filteredShopSamples, samplePage]
  );

  const repSampleSummary = useMemo(() => {
    const map = new Map<string, { repId: string; repName: string; drops: number; totalPieces: number }>();
    for (const s of filteredShopSamples) {
      const cur = map.get(s.salesRepId) || {
        repId: s.salesRepId,
        repName: s.repName,
        drops: 0,
        totalPieces: 0,
      };
      cur.drops += 1;
      cur.totalPieces += Number(s.qtyPieces || 0);
      map.set(s.salesRepId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalPieces - a.totalPieces);
  }, [filteredShopSamples]);

  const buildSampleExportRows = () =>
    filteredShopSamples.map((s) => ({
      'Date (IST)': s.sampleDate,
      'Time (IST)': formatTimeIST(s.createdAt),
      'Sales Rep': s.repName,
      'Shop / Outlet': s.accountName,
      Zone: s.accountZone,
      Tier: s.accountType,
      Phone: s.accountPhone,
      'Single-Piece SKU': s.productName,
      Fragrance: s.fragrance,
      'Qty (Single Pcs)': s.qtyPieces,
      'GPS Lat': s.checkinLat ?? '',
      'GPS Lng': s.checkinLng ?? '',
      Notes: s.notes || '',
    }));

  const handleExportSamplesCSV = () => {
    const rows = buildSampleExportRows();
    const headers = rows.length
      ? Object.keys(rows[0])
      : [
          'Date (IST)',
          'Time (IST)',
          'Sales Rep',
          'Shop / Outlet',
          'Zone',
          'Tier',
          'Phone',
          'Single-Piece SKU',
          'Fragrance',
          'Qty (Single Pcs)',
          'GPS Lat',
          'GPS Lng',
          'Notes',
        ];
    const csv = [
      headers,
      ...rows.map((r) => headers.map((h) => (r as Record<string, unknown>)[h] ?? '')),
    ]
      .map((r) => r.map((v) => `"${sanitizeCsvCell(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bliss-shop-samples-${sampleDateFilter === 'today' ? data.dateIST : 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSamplesXLSX = async () => {
    if (exportingSamples) return;
    setExportingSamples(true);
    try {
      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };
      const headers: Row = [
        { value: 'Date (IST)', type: String, ...headerStyle },
        { value: 'Time (IST)', type: String, ...headerStyle },
        { value: 'Sales Rep', type: String, ...headerStyle },
        { value: 'Shop / Outlet', type: String, ...headerStyle },
        { value: 'Zone', type: String, ...headerStyle },
        { value: 'Tier', type: String, ...headerStyle },
        { value: 'Phone', type: String, ...headerStyle },
        { value: 'Single-Piece SKU', type: String, ...headerStyle },
        { value: 'Fragrance', type: String, ...headerStyle },
        { value: 'Qty (Single Pcs)', type: String, ...headerStyle },
        { value: 'GPS Lat', type: String, ...headerStyle },
        { value: 'GPS Lng', type: String, ...headerStyle },
        { value: 'Notes', type: String, ...headerStyle },
      ];
      const rows: Row[] = filteredShopSamples.map((s) => [
        { value: s.sampleDate, type: String },
        { value: formatTimeIST(s.createdAt), type: String },
        { value: s.repName, type: String },
        { value: s.accountName, type: String },
        { value: s.accountZone, type: String },
        { value: s.accountType.toUpperCase(), type: String },
        { value: s.accountPhone, type: String },
        { value: s.productName, type: String },
        { value: s.fragrance, type: String },
        { value: s.qtyPieces, type: Number },
        { value: s.checkinLat !== null ? String(s.checkinLat) : '', type: String },
        { value: s.checkinLng !== null ? String(s.checkinLng) : '', type: String },
        { value: s.notes || '', type: String, wrap: true },
      ]);
      const sheets: Sheet<File>[] = [
        {
          sheet: 'Shop Samples',
          data: [headers, ...rows],
          stickyRowsCount: 1,
          columns: [
            { width: 13 },
            { width: 12 },
            { width: 20 },
            { width: 28 },
            { width: 18 },
            { width: 13 },
            { width: 15 },
            { width: 24 },
            { width: 18 },
            { width: 15 },
            { width: 13 },
            { width: 13 },
            { width: 30 },
          ],
        },
      ];
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets).toFile(
        `bliss-shop-samples-${sampleDateFilter === 'today' ? data.dateIST : 'all'}.xlsx`
      );
    } finally {
      setExportingSamples(false);
    }
  };

  const handleAssignBeat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!beatForm.salesRepId || !beatForm.zoneName.trim() || savingBeat) return;
    setSavingBeat(true);
    setBeatError(null);
    setBeatNotice(null);
    try {
      await onSaveBeat({
        beatDate: beatForm.beatDate || data.dateIST,
        salesRepId: beatForm.salesRepId,
        zoneName: beatForm.zoneName.trim(),
        targetVisits: Number(beatForm.targetVisits) || 45,
        targetConversions: Number(beatForm.targetConversions) || 25,
        targetNewShops: Math.max(0, Number(beatForm.targetNewShops) || 0),
        targetRevenue: Math.max(1000, Number(beatForm.targetRevenue) || 18450),
        status: beatForm.status,
      });
      const repName =
        data.users.find((u) => u.id === beatForm.salesRepId)?.fullName || 'Sales Rep';
      setBeatNotice(
        `Saved beat plan for ${repName} on ${beatForm.beatDate || data.dateIST}: ${beatForm.zoneName} (${beatForm.targetVisits} visits / ${beatForm.targetConversions} orders / ${beatForm.targetNewShops} new shops).`
      );
    } catch (err: any) {
      setBeatError(err?.message || 'Could not assign daily beat plan.');
    } finally {
      setSavingBeat(false);
    }
  };

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    isMarketingManagerRole(activeRole) ||
    actualRole === 'owner' ||
    actualRole === 'admin' ||
    isMarketingManagerRole(actualRole);
  const canManageBeats =
    !isReadOnlyMonitor &&
    (activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator' ||
      activeRole === 'sales_manager');
  const canUploadBeatExcel =
    actualRole === 'superadmin' && activeRole === 'superadmin' && Boolean(onUploadRepBeatShops);
  const canViewPrivateFeedback =
    (activeRole === 'owner' || activeRole === 'superadmin') &&
    !['sales_manager', 'marketing_manager', 'marketing_manager_2', 'admin'].includes(actualRole);

  const handleDownloadSampleBeatExcel = async () => {
    const headerStyle = { fontWeight: 'bold' as const, backgroundColor: '#f4f4f5', textColor: '#18181b' };
    const headers: Row = [
      { value: 'Shop Name', type: String, ...headerStyle },
      { value: 'Phone', type: String, ...headerStyle },
      { value: 'Zone / Area', type: String, ...headerStyle },
      { value: 'Tier', type: String, ...headerStyle },
      { value: 'Notes', type: String, ...headerStyle },
    ];
    const sampleRows: Row[] = [
      [
        { value: 'Mahalaxmi Kirana', type: String },
        { value: '9822000001', type: String },
        { value: beatForm.zoneName || 'Badnapur', type: String },
        { value: 'retailer', type: String },
        { value: 'Pitch Mixed 20gm Latkan offer', type: String },
      ],
      [
        { value: 'Balaji Super Mart', type: String },
        { value: '9822000002', type: String },
        { value: beatForm.zoneName || 'Badnapur', type: String },
        { value: 'retailer', type: String },
        { value: 'Collect pending bill / repeat 100g Zipper', type: String },
      ],
    ];
    const sheets: Sheet<File>[] = [
      {
        sheet: 'Rep Beat Shops',
        data: [headers, ...sampleRows],
        columns: [{ width: 28 }, { width: 15 }, { width: 20 }, { width: 13 }, { width: 36 }],
      },
    ];
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    await writeXlsxFile(sheets).toFile('bliss-rep-beat-shops-template.xlsx');
  };

  const handleParseBeatExcelFile = async (file: File) => {
    setBeatError(null);
    setBeatNotice(null);
    try {
      let matrix: Array<Array<string | number | boolean | Date | null | undefined>> = [];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        matrix = text
          .split(/\r?\n/)
          .filter((ln) => ln.trim() !== '')
          .map((ln) => {
            const out: string[] = [];
            let cur = '';
            let inQuotes = false;
            for (let i = 0; i < ln.length; i++) {
              const ch = ln[i];
              if (ch === '"') {
                inQuotes = !inQuotes;
              } else if (ch === ',' && !inQuotes) {
                out.push(cur.trim());
                cur = '';
              } else {
                cur += ch;
              }
            }
            out.push(cur.trim());
            return out;
          });
      } else {
        const { readSheet } = await import('read-excel-file/browser');
        matrix = await readSheet(file);
      }

      if (!matrix || matrix.length === 0) {
        setBeatError('Uploaded sheet appears empty.');
        return;
      }

      const firstRowNorm = matrix[0].map((c) => String(c ?? '').trim().toLowerCase());
      const hasHeader = firstRowNorm.some(
        (h) =>
          h.includes('shop') ||
          h.includes('outlet') ||
          h.includes('party') ||
          h.includes('name') ||
          h.includes('phone')
      );
      const colIdx = (needles: string[], fallback: number) => {
        if (!hasHeader) return fallback;
        const found = firstRowNorm.findIndex((h) => needles.some((n) => h.includes(n)));
        return found >= 0 ? found : fallback;
      };
      const shopCol = colIdx(['shop', 'outlet', 'party', 'business', 'name'], 0);
      const phoneCol = colIdx(['phone', 'mobile', 'whatsapp', 'contact'], 1);
      const zoneCol = colIdx(['zone', 'area', 'market', 'beat'], 2);
      const tierCol = colIdx(['tier', 'type', 'segment'], 3);
      const notesCol = colIdx(['note', 'remark', 'instruction'], 4);

      const dataStart = hasHeader ? 1 : 0;
      const parsed: Array<{
        shopName: string;
        phone: string;
        zoneName: string;
        accountTier: string;
        notes: string;
      }> = [];
      for (let r = dataStart; r < matrix.length; r++) {
        const row = matrix[r];
        if (!row) continue;
        const shopName = String(row[shopCol] ?? '').trim();
        if (!shopName) continue;
        parsed.push({
          shopName,
          phone: String(row[phoneCol] ?? '').trim(),
          zoneName: String(row[zoneCol] ?? '').trim() || beatForm.zoneName.trim(),
          accountTier: String(row[tierCol] ?? '').trim().toLowerCase(),
          notes: String(row[notesCol] ?? '').trim(),
        });
      }
      if (parsed.length === 0) {
        setBeatError('Could not find valid shop names in the uploaded Excel/CSV file.');
        return;
      }
      setParsedBeatShops(parsed.slice(0, 300));
      setParsedFileName(file.name);
      setBeatNotice(`Parsed ${Math.min(300, parsed.length)} shop rows from "${file.name}". Review & click Upload to assign.`);
    } catch (err: any) {
      setBeatError(err?.message || 'Could not parse Excel file. Please use the sample .xlsx template.');
    }
  };
  const canViewLiveMap =
    activeRole === 'superadmin' ||
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    activeRole === 'marketing_coordinator' ||
    isMarketingManagerRole(activeRole) ||
    activeRole === 'sales_manager';

  return (
    <div className="space-y-6">
      {/* Global Vitals Date Range Filter & Detailed Excel Download (Super Admin only) */}
      {canAccessRangeReports && (
        <>
          <section className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-display text-sm font-semibold text-zinc-900">
                Performance, Attendance &amp; Date-Range Reports
              </h2>
              <DateRangeBar
                preset={rangePreset}
                monthStr={rangeMonthStr}
                customFrom={rangeCustomFrom}
                customTo={rangeCustomTo}
                maxDate={data.dateIST}
                loading={loadingRange}
                label={`Range: ${activeRange.label}`}
                onChange={({ preset, monthStr, customFrom, customTo }) => {
                  setRangePreset(preset);
                  if (monthStr !== undefined) setRangeMonthStr(monthStr);
                  if (customFrom !== undefined) setRangeCustomFrom(customFrom);
                  if (customTo !== undefined) setRangeCustomTo(customTo);
                }}
              />
            </div>
            {onFetchRangeReport && (
              <button
                type="button"
                disabled={!rangeReport || loadingRange || exportingRangeXlsx}
                onClick={exportDetailedRangeExcel}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {exportingRangeXlsx
                  ? 'Generating Excel...'
                  : 'Download Detailed Report (.xlsx)'}
              </button>
            )}
          </section>

          {rangeError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {rangeError}
            </div>
          )}

          {rangePreset !== 'today' && rangeReport && (
            <section className="bg-white border border-amber-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-zinc-900">
                    Rep-Wise Summary ({activeRange.label})
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Visits: <strong>{rangeReport.totals.visits}</strong> · Booked Orders:{' '}
                    <strong>{rangeReport.totals.bookedOrders}</strong> · New Shops:{' '}
                    <strong>{rangeReport.totals.newShopsAdded}</strong> · Samples:{' '}
                    <strong>{rangeReport.totals.samplePieces} pcs</strong> · Route KM:{' '}
                    <strong>{rangeReport.totals.totalKm.toFixed(1)} km</strong> · Booking Value:{' '}
                    <strong className="text-emerald-700">{formatINR(rangeReport.totals.revenue)}</strong>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Sales Rep</th>
                      <th className="py-2 pr-3 font-medium text-right">Days</th>
                      <th className="py-2 pr-3 font-medium text-right">Visits</th>
                      <th className="py-2 pr-3 font-medium text-right">Orders</th>
                      <th className="py-2 pr-3 font-medium text-right">New Shops</th>
                      <th className="py-2 pr-3 font-medium text-right">Samples</th>
                      <th className="py-2 pr-3 font-medium text-right">After 1st Photo</th>
                      <th className="py-2 pr-3 font-medium text-right">KM</th>
                      <th className="py-2 font-medium text-right">Booking / Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {rangeReport.repSummary.map((r) => {
                      const pct =
                        r.targetRevenue > 0 ? Math.round((r.achievedRevenue / r.targetRevenue) * 100) : 0;
                      return (
                        <tr key={r.repId} className="hover:bg-zinc-50/70">
                          <td className="py-2.5 pr-3 font-semibold text-zinc-900">
                            {maskSuperadminDisplay(r.repName, activeRole)}
                            {r.zone && <span className="block text-[10px] font-normal text-zinc-500">{r.zone}</span>}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num">{r.daysPresent}</td>
                          <td className="py-2.5 pr-3 text-right font-mono-num">{r.visits}</td>
                          <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-emerald-700">
                            {r.bookedOrders}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-violet-700 font-semibold">
                            {r.newShopsAdded}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num">{r.samplePieces} pcs</td>
                          <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-amber-800">
                            {r.clicksAfterFirstPhoto}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num">{r.totalKm.toFixed(1)}</td>
                          <td className="py-2.5 text-right font-mono-num whitespace-nowrap">
                            <strong>{formatINR(r.achievedRevenue)}</strong>{' '}
                            <span className="text-zinc-400">/ {formatINR(r.targetRevenue)}</span>{' '}
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              {pct}%
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {rangeReport.officeDeskSummary && rangeReport.officeDeskSummary.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2 text-xs">
                  <p className="font-semibold text-indigo-950">
                    Office / Digital Desk Bookings (No Personal Sales Rep Target)
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {rangeReport.officeDeskSummary.map((od) => (
                      <div key={od.userId} className="bg-white border border-indigo-200 rounded-lg px-3 py-2">
                        <span className="font-semibold text-zinc-900">
                          {maskSuperadminDisplay(od.staffName, activeRole)}
                        </span>
                        <span className="text-zinc-500"> · {od.roleLabel}</span>
                        <span className="ml-2 font-mono-num font-bold text-indigo-900">
                          {od.bookedOrders} orders ({formatINR(od.achievedRevenue)})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Executive 5-Column Vitals Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Today&apos;s Booking Value</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-zinc-900">
            {formatINR(totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {totalConversions} active order{totalConversions === 1 ? '' : 's'} ·{' '}
            {targetRevenue > 0 ? Math.round((totalRevenue / targetRevenue) * 100) : 0}% of {formatINR(targetRevenue)}
          </p>
          {(cancelledOrders.length > 0 || Math.abs(rateVarianceToday) > 0.01) && (
            <p className="mt-0.5 text-[11px] font-mono-num text-amber-800">
              {Math.abs(rateVarianceToday) > 0.01
                ? `Rate adj: ${rateVarianceToday >= 0 ? '+' : '-'}${formatINR(Math.abs(rateVarianceToday))}`
                : ''}
              {Math.abs(rateVarianceToday) > 0.01 && cancelledOrders.length > 0 ? ' · ' : ''}
              {cancelledOrders.length > 0
                ? `Cancelled: -${formatINR(cancelledRevenue)} (${cancelledOrders.length})`
                : ''}
            </p>
          )}
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Daily Shop Visits</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-zinc-900">
            {totalVisits} <span className="text-base font-normal text-zinc-400">/ {targetVisits}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {Math.round((totalVisits / targetVisits) * 100)}% of daily target
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Order Conversions</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-emerald-700">
            {totalConversions} <span className="text-base font-normal text-zinc-400">/ {targetConversions}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {totalVisits > 0 ? Math.round((totalConversions / totalVisits) * 100) : 0}% visit conversion rate
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">New Shops Added</p>
          <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-violet-700">
            {newShopsToday} <span className="text-base font-normal text-zinc-400">/ {targetNewShops}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {targetNewShops > 0 ? Math.round((newShopsToday / targetNewShops) * 100) : 0}% of daily target
          </p>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Repeat Order Rule</p>
          <p
            className={`mt-2 font-mono-num text-2xl sm:text-3xl font-bold ${
              repeatPct >= 60 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {repeatPct}%
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {repeatPct >= 60 ? 'Above >60% target' : 'Below >60% target'} · {repeatCount} repeat
          </p>
        </div>
      </section>

      {/* Low-Stock Reorder Alert Banner */}
      {lowStockSkus.length > 0 && (
        <section className="bg-red-50/70 border border-red-200 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <h3 className="text-sm font-semibold">
                Low-Stock Reorder Alerts ({lowStockSkus.length} SKUs below threshold)
              </h3>
            </div>
            <span className="text-xs text-red-700 font-medium">Factory batch priority</span>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {lowStockSkus.map((sku) => (
              <div
                key={sku.productId}
                className="bg-white border border-red-200/80 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900 truncate">{sku.productName}</p>
                  <p className="text-xs text-zinc-500">Min {sku.minStockOuters} outers</p>
                </div>
                <span className="font-mono-num text-sm font-bold text-red-700 shrink-0">
                  {sku.availableStock} left
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Sales Rep GPS Map (Chairman / Admin / Super Admin / Marketing Coordinator / Sales Manager) */}
      {canViewLiveMap && (
        <Suspense
          fallback={
            <div className="h-64 rounded-2xl bg-white border border-zinc-200 p-5 animate-pulse flex items-center justify-center text-xs text-zinc-500">
              Loading Live Rep Map &amp; Route Trail...
            </div>
          }
        >
          <LiveRepMap
            data={data}
            viewerRole={isMarketingManagerRole(actualRole) ? actualRole : activeRole}
            onRefresh={onRefresh}
            refreshing={refreshing}
          />
        </Suspense>
      )}

      {/* 7:00 PM EOD Summary & Rep Performance Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-zinc-200 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Field Rep Activity Comparison
              </h3>
              <p className="text-xs text-zinc-500">
                Visits, booked orders &amp; new shops added today (IST)
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-700 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
          <div className="flex-1 min-h-[240px]">
            <Suspense
              fallback={
                <div className="h-[240px] rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-center text-xs text-zinc-500">
                  Loading rep activity chart...
                </div>
              }
            >
              <RepActivityBarChart data={repChartData} />
            </Suspense>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              7:00 PM IST EOD Chairman Summary
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Ready for WhatsApp dispatch to Owner &amp; Sales Manager
            </p>
            <pre className="mt-3 p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-800 whitespace-pre-wrap font-mono leading-relaxed max-h-[195px] overflow-y-auto">
              {eodReportText}
            </pre>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyEOD}
              className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {copiedEOD ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedEOD ? 'Copied to Clipboard' : 'Copy EOD Report'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(eodReportText)}`}
              target="_blank"
              rel="noreferrer"
              className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Share on WhatsApp
            </a>
          </div>
        </div>
      </div>

      {/* Traditional Rep-by-Rep Daily Report (Sales Manager -> Chairman WhatsApp Format) */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Rep-by-Rep Daily Report (WhatsApp Format for Chairman)
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Auto-calculates Target Collection %, Order %, New vs. Old Counter, Retailers/Wholesalers Added, Opening/Closing Time &amp; Positive Working Hours
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedRepReportId}
              onChange={(e) => setSelectedRepReportId(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-800"
              aria-label="Filter rep report"
            >
              <option value="ALL">All Sales Reps ({repDailyReports.length})</option>
              {repDailyReports.map((r) => (
                <option key={r.repId} value={r.repId}>
                  {r.repName}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleCopyRepReport}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedRepReport ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedRepReport ? 'Copied Report' : 'Copy Rep Report'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(selectedRepReportText)}`}
              target="_blank"
              rel="noreferrer"
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          </div>
        </div>

        <pre className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-800 whitespace-pre-wrap font-mono leading-relaxed max-h-[320px] overflow-y-auto">
          {selectedRepReportText}
        </pre>
      </section>

      {/* Zone-Wise Performance Summary (Read-Only) */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Zone-Wise Performance ({data.dateIST})
            </h3>
            <p className="text-xs text-zinc-500">
              Total shop visits, booked orders, conversion rate, and booking value grouped by market zone
            </p>
          </div>
          <span className="text-xs font-mono-num text-zinc-500">
            {zonePerformance.length} active zone{zonePerformance.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-500">
                <th className="py-2.5 pr-4 font-medium">Zone</th>
                <th className="py-2.5 pr-4 font-medium text-right">Total Visits</th>
                <th className="py-2.5 pr-4 font-medium text-right">Booked Orders</th>
                <th className="py-2.5 pr-4 font-medium text-right">New Shops</th>
                <th className="py-2.5 pr-4 font-medium text-right">Conversion %</th>
                <th className="py-2.5 pr-4 font-medium text-right">Repeat Orders</th>
                <th className="py-2.5 font-medium text-right">Booking Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {zonePerformance.map((z) => {
                const convPct =
                  z.totalVisits > 0 ? Math.round((z.bookedOrders / z.totalVisits) * 100) : 0;
                return (
                  <tr key={z.zone} className="hover:bg-zinc-50/70">
                    <td className="py-2.5 pr-4 font-semibold text-zinc-900">{z.zone}</td>
                    <td className="py-2.5 pr-4 text-right font-mono-num text-zinc-700">
                      {z.totalVisits}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono-num font-semibold text-emerald-700">
                      {z.bookedOrders}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono-num font-semibold text-violet-700">
                      {z.newShops}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono-num text-zinc-600">{convPct}%</td>
                    <td className="py-2.5 pr-4 text-right font-mono-num text-zinc-600">
                      {z.repeatOrders}
                    </td>
                    <td className="py-2.5 text-right font-mono-num font-semibold text-zinc-900">
                      {formatINR(z.bookingValue)}
                    </td>
                  </tr>
                );
              })}
              {zonePerformance.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-zinc-500">
                    No shop visits, new shops, or booked orders logged for {data.dateIST} yet.
                  </td>
                </tr>
              )}
            </tbody>
            {zonePerformance.length > 0 && (
              <tfoot>
                <tr className="border-t border-zinc-200 bg-zinc-50 font-semibold text-zinc-900">
                  <td className="py-2.5 pr-4">Total</td>
                  <td className="py-2.5 pr-4 text-right font-mono-num">{totalVisits}</td>
                  <td className="py-2.5 pr-4 text-right font-mono-num text-emerald-700">
                    {totalConversions}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono-num text-violet-700">
                    {newShopsToday}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono-num">
                    {totalVisits > 0 ? Math.round((totalConversions / totalVisits) * 100) : 0}%
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono-num">{repeatCount}</td>
                  <td className="py-2.5 text-right font-mono-num">{formatINR(totalRevenue)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Daily Beat Attendance & Route Planner */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Daily Beat Plans &amp; Geo-Fenced Attendance
            </h3>
            <p className="text-xs text-zinc-500">
              7:45 AM Connaught Place reporting &amp; 9:30 AM first outlet photo verification
            </p>
          </div>
        </div>

        {beatError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {beatError}
          </div>
        )}
        {beatNotice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
            {beatNotice}
          </div>
        )}

        {canManageBeats && (
          <form
            onSubmit={handleAssignBeat}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200/80 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Beat Date (IST)
              </label>
              <input
                type="date"
                value={beatForm.beatDate}
                onChange={(e) => setBeatForm({ ...beatForm, beatDate: e.target.value })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2.5 text-xs font-mono-num bg-white"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Sales Representative
              </label>
              <select
                value={beatForm.salesRepId}
                onChange={(e) => loadRepIntoBeatForm(e.target.value, beatForm.beatDate)}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              >
                {salesReps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Daily Beat Zone
              </label>
              <input
                required
                list="bliss-beat-zones"
                value={beatForm.zoneName}
                onChange={(e) => setBeatForm({ ...beatForm, zoneName: e.target.value })}
                placeholder="e.g. Badnapur & Karmad"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <datalist id="bliss-beat-zones">
                {knownZones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">Visits</label>
              <NumInput
                min={1}
                value={beatForm.targetVisits}
                onValueChange={(v) => setBeatForm({ ...beatForm, targetVisits: v })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2 text-xs font-mono-num bg-white"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">Orders</label>
              <NumInput
                min={1}
                value={beatForm.targetConversions}
                onValueChange={(v) => setBeatForm({ ...beatForm, targetConversions: v })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2 text-xs font-mono-num bg-white"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">New</label>
              <NumInput
                min={0}
                value={beatForm.targetNewShops}
                onValueChange={(v) => setBeatForm({ ...beatForm, targetNewShops: v })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2 text-xs font-mono-num bg-white"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">Target ₹</label>
              <NumInput
                min={0}
                value={beatForm.targetRevenue}
                onValueChange={(v) => setBeatForm({ ...beatForm, targetRevenue: v })}
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-2 text-xs font-mono-num bg-white"
              />
            </div>
            <div className="sm:col-span-1">
              <button
                type="submit"
                disabled={savingBeat}
                className="w-full min-h-[40px] rounded-lg bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold px-3 cursor-pointer whitespace-nowrap"
              >
                {savingBeat ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}

        {canUploadBeatExcel && onUploadRepBeatShops && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-semibold text-amber-950 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-amber-800" />
                  Super Admin: Upload Individual Rep Excel Shop List ({beatForm.beatDate})
                </h4>
                <p className="text-[11px] text-zinc-600">
                  Assign a custom Excel (.xlsx) or CSV shop list directly to the selected Sales Rep above. Shops auto-match CRM accounts by phone or name.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadSampleBeatExcel}
                className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Sample Excel (.xlsx)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="min-h-[38px] px-3.5 py-2 rounded-xl border border-dashed border-amber-400 bg-white hover:bg-amber-50 text-xs font-semibold text-amber-950 inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-amber-800" />
                {parsedFileName ? `Selected: ${parsedFileName}` : 'Choose Excel (.xlsx) / CSV File'}
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleParseBeatExcelFile(f);
                  }}
                />
              </label>

              <select
                value={excelBeatMode}
                onChange={(e) => setExcelBeatMode(e.target.value as 'replace' | 'append')}
                className="min-h-[38px] border border-zinc-200 rounded-lg px-2.5 text-xs bg-white"
              >
                <option value="replace">Replace Rep List for Date</option>
                <option value="append">Append to Existing List</option>
              </select>

              {parsedBeatShops.length > 0 && (
                <button
                  type="button"
                  disabled={uploadingBeatExcel || !beatForm.salesRepId}
                  onClick={async () => {
                    if (!beatForm.salesRepId) return;
                    setUploadingBeatExcel(true);
                    setBeatError(null);
                    setBeatNotice(null);
                    try {
                      const res = await onUploadRepBeatShops({
                        salesRepId: beatForm.salesRepId,
                        beatDate: beatForm.beatDate || data.dateIST,
                        mode: excelBeatMode,
                        shops: parsedBeatShops,
                      });
                      const repName =
                        data.users.find((u) => u.id === beatForm.salesRepId)?.fullName || 'Rep';
                      setBeatNotice(
                        `Assigned ${res?.insertedCount ?? parsedBeatShops.length} shops from "${parsedFileName}" to ${repName} (${beatForm.beatDate}).`
                      );
                      setParsedBeatShops([]);
                      setParsedFileName('');
                    } catch (err: any) {
                      setBeatError(err?.message || 'Could not upload Excel beat list.');
                    } finally {
                      setUploadingBeatExcel(false);
                    }
                  }}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {uploadingBeatExcel
                    ? 'Uploading...'
                    : `Assign ${parsedBeatShops.length} Shops to ${
                        data.users.find((u) => u.id === beatForm.salesRepId)?.fullName || 'Rep'
                      }`}
                </button>
              )}

              {onClearRepBeatShops &&
                beatForm.salesRepId &&
                (data.repBeatShops || []).some((s) => s.salesRepId === beatForm.salesRepId) && (
                  <button
                    type="button"
                    disabled={uploadingBeatExcel}
                    onClick={async () => {
                      setUploadingBeatExcel(true);
                      setBeatError(null);
                      try {
                        await onClearRepBeatShops(beatForm.salesRepId, data.dateIST);
                        setBeatNotice('Cleared uploaded Excel shop list for selected rep.');
                      } catch (err: any) {
                        setBeatError(err?.message || 'Could not clear beat shop list.');
                      } finally {
                        setUploadingBeatExcel(false);
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Assigned List
                  </button>
                )}
            </div>

            {parsedBeatShops.length > 0 && (
              <div className="rounded-lg border border-zinc-200 bg-white p-2.5 max-h-36 overflow-y-auto">
                <p className="text-[11px] font-semibold text-zinc-700 mb-1">
                  Preview ({parsedBeatShops.length} shops ready):
                </p>
                <div className="divide-y divide-zinc-100 text-[11px]">
                  {parsedBeatShops.slice(0, 8).map((s, idx) => (
                    <div key={idx} className="py-1 flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-900">
                        {idx + 1}. {s.shopName}
                      </span>
                      <span className="text-zinc-500">
                        {s.zoneName || '—'} {s.phone ? `· ${s.phone}` : ''}
                      </span>
                    </div>
                  ))}
                  {parsedBeatShops.length > 8 && (
                    <p className="pt-1 text-zinc-400">...and {parsedBeatShops.length - 8} more rows</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-500">
                <th className="py-2.5 pr-4 font-medium">Sales Rep</th>
                <th className="py-2.5 pr-4 font-medium">Daily Beat Zone ({data.dateIST})</th>
                <th className="py-2.5 pr-4 font-medium text-right">Targets (V / O / New)</th>
                <th className="py-2.5 pr-4 font-medium text-right">Booking Achieved / Target</th>
                <th className="py-2.5 pr-4 font-medium">7:45 AM Office</th>
                <th className="py-2.5 pr-4 font-medium">9:30 AM First Outlet</th>
                <th className="py-2.5 pr-4 font-medium">Plan Status</th>
                {canManageBeats && <th className="py-2.5 font-medium text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {salesReps.map((rep) => {
                const beat = data.dailyBeats.find((b) => b.salesRepId === rep.id);
                const repTargetRev = Number(beat?.targetRevenue ?? 18450);
                const repAchievedRev = bookedOrders
                  .filter((o) => o.salesRepId === rep.id)
                  .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
                const repPct = repTargetRev > 0 ? Math.round((repAchievedRev / repTargetRev) * 100) : 0;
                return (
                  <tr key={rep.id} className="hover:bg-zinc-50/70">
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <UserAvatar name={rep.fullName} avatarUrl={rep.avatarUrl} size="xs" />
                        <div>
                          <span className="font-semibold text-zinc-900">{rep.fullName}</span>
                          {(() => {
                            const repList = (data.repBeatShops || []).filter((bs) => bs.salesRepId === rep.id);
                            return repList.length > 0 ? (
                              <span className="block text-[10px] font-medium text-amber-800">
                                {repList.length} Excel beat shops assigned
                              </span>
                            ) : null;
                          })()}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-zinc-700">
                      {beat ? (
                        <span className="font-medium text-zinc-900">{beat.zoneName}</span>
                      ) : rep.assignedZone ? (
                        <span className="text-zinc-500">{rep.assignedZone} (Default)</span>
                      ) : (
                        <span className="text-zinc-400">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono-num text-zinc-700">
                      {beat ? `${beat.targetVisits} / ${beat.targetConversions} / ${beat.targetNewShops}` : '45 / 25 / 10'}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono-num whitespace-nowrap">
                      <span className="font-bold text-zinc-900">{formatINR(repAchievedRev)}</span>
                      <span className="text-zinc-400"> / {formatINR(repTargetRev)}</span>{' '}
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          repPct >= 100
                            ? 'bg-emerald-100 text-emerald-800'
                            : repPct >= 60
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-zinc-100 text-zinc-700'
                        }`}
                      >
                        {repPct}%
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono-num">
                      {beat?.reportingCheckinAt ? (
                        <span className="text-emerald-700 font-medium">
                          {formatTimeIST(beat.reportingCheckinAt)}
                        </span>
                      ) : (
                        <span className="text-zinc-400">Pending</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      {beat?.firstOutletCheckinAt ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-emerald-700 font-medium">
                            {formatTimeIST(beat.firstOutletCheckinAt)}
                          </span>
                          {beat.firstOutletPhotoUrl && (
                            <button
                              type="button"
                              onClick={() => setInspectPhoto(beat.firstOutletPhotoUrl)}
                              className="text-amber-800 underline cursor-pointer"
                            >
                              View Photo
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-zinc-400">Pending</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-zinc-700 font-medium">
                      {beat?.status || 'Default'}
                    </td>
                    {canManageBeats && (
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => loadRepIntoBeatForm(rep.id, data.dateIST)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit Beat
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Rep Attendance System: App Login Time, Check-In, 1st Storefront Photo & After-1st-Photo Clicks */}
        {canAccessRangeReports && rangeReport && (
          <div className="pt-4 border-t border-zinc-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-sm font-semibold text-zinc-900">
                  Attendance &amp; Activity Verification ({activeRange.label})
                </h4>
                <p className="text-[11px] text-zinc-500">
                  Tracks daily App Login time, Morning Check-In, 1st Storefront Photo, and outlet clicks recorded after the first photo.
                </p>
              </div>
              <select
                value={attendanceRepFilter}
                onChange={(e) => setAttendanceRepFilter(e.target.value)}
                className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs text-zinc-800"
              >
                <option value="ALL">All Sales Reps ({filteredAttendanceRows.length} logs)</option>
                {salesReps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
              </select>
            </div>

            {filteredAttendanceRows.length === 0 ? (
              <p className="text-xs text-zinc-500 py-3">
                No attendance logs found for {activeRange.label}.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 text-zinc-500">
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 pr-3 font-medium">Sales Rep</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">App Login → Last Active</th>
                        <th className="py-2 pr-3 font-medium">Check-In</th>
                        <th className="py-2 pr-3 font-medium">1st Photo</th>
                        <th className="py-2 pr-3 font-medium text-right">Clicks After 1st Photo</th>
                        <th className="py-2 pr-3 font-medium">Field Working</th>
                        <th className="py-2 font-medium text-right">KM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {paginatedAttendanceRows.map((a) => {
                        const hrs = Math.floor((a.workingMinutes || 0) / 60);
                        const mins = (a.workingMinutes || 0) % 60;
                        const workLabel =
                          a.workingMinutes > 0
                            ? `${hrs}h ${String(mins).padStart(2, '0')}m`
                            : '—';
                        const ah = Math.floor((a.activeMinutes || 0) / 60);
                        const am = (a.activeMinutes || 0) % 60;
                        const activeLabel =
                          (a.activeMinutes || 0) > 0
                            ? `${ah}h ${String(am).padStart(2, '0')}m`
                            : null;
                        return (
                          <tr key={`${a.repId}-${a.date}`} className="hover:bg-zinc-50/70">
                            <td className="py-2 pr-3 font-mono-num text-zinc-600">{a.date}</td>
                            <td className="py-2 pr-3 font-semibold text-zinc-900">{a.repName}</td>
                            <td className="py-2 pr-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  a.isPresent
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : a.visits > 0
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-zinc-100 text-zinc-500'
                                }`}
                              >
                                {a.attendanceNote || (a.isPresent ? 'Present' : 'Absent')}
                              </span>
                            </td>
                            <td className="py-2 pr-3 font-mono-num text-zinc-700 whitespace-nowrap">
                              <span>{a.firstLoginAt ? formatTimeIST(a.firstLoginAt) : '—'}</span>
                              {a.lastActiveAt && (
                                <span className="text-zinc-400"> → {formatTimeIST(a.lastActiveAt)}</span>
                              )}
                              {activeLabel && (
                                <span className="ml-1 text-[10px] font-semibold text-indigo-700">
                                  ({activeLabel})
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 font-mono-num text-zinc-700">
                              {a.reportingCheckinAt ? formatTimeIST(a.reportingCheckinAt) : '—'}
                            </td>
                            <td className="py-2 pr-3 font-mono-num">
                              {a.firstOutletCheckinAt ? (
                                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                                  {formatTimeIST(a.firstOutletCheckinAt)}
                                  {a.firstOutletPhotoUrl && (
                                    <button
                                      type="button"
                                      onClick={() => setInspectPhoto(a.firstOutletPhotoUrl)}
                                      className="text-amber-800 underline text-[11px] cursor-pointer"
                                    >
                                      Photo
                                    </button>
                                  )}
                                </span>
                              ) : (
                                <span className="text-zinc-400">Pending</span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono-num font-bold text-amber-900">
                              {a.clicksAfterFirstPhoto}
                            </td>
                            <td className="py-2 pr-3 font-mono-num text-zinc-700">{workLabel}</td>
                            <td className="py-2 text-right font-mono-num font-semibold text-zinc-800">
                              {a.distanceKm.toFixed(1)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  page={attendancePage}
                  pageSize={10}
                  totalItems={filteredAttendanceRows.length}
                  onPageChange={setAttendancePage}
                  label="attendance logs"
                />
              </>
            )}

            {rangeReport.staffSummary && rangeReport.staffSummary.length > 0 && (
              <div className="pt-4 border-t border-zinc-200 space-y-3">
                <div>
                  <h4 className="font-display text-sm font-semibold text-zinc-900">
                    Managers, Marketing Coordinator, Dispatch &amp; Delivery Attendance ({activeRange.label})
                  </h4>
                  <p className="text-[11px] text-zinc-500">
                    Login time, last active timestamp, active hours, and verified CRM work actions (Sales Managers, Marketing Managers, Coordinator, Dispatch, Delivery &amp; Factory/Accounts).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {rangeReport.staffSummary.map((st) => {
                    const th = Math.floor((st.totalActiveMinutes || 0) / 60);
                    const tm = (st.totalActiveMinutes || 0) % 60;
                    return (
                      <div key={st.userId} className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-zinc-900 truncate">
                            {maskSuperadminDisplay(st.staffName, activeRole)}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold font-mono-num shrink-0">
                            {st.daysPresent}d Present
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500">{st.roleLabel}</p>
                        <p className="text-[11px] font-mono-num text-zinc-700">
                          Active: <strong>{th}h {String(tm).padStart(2, '0')}m</strong> · Actions: <strong>{st.totalActions}</strong>
                          {st.daysLoggedInOnly > 0 ? ` · Login-only: ${st.daysLoggedInOnly}d` : ''}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {rangeReport.staffAttendance && rangeReport.staffAttendance.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 text-zinc-500">
                          <th className="py-2 pr-3 font-medium">Date</th>
                          <th className="py-2 pr-3 font-medium">Staff Name &amp; Role</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Login → Last Active</th>
                          <th className="py-2 pr-3 font-medium">Active Time</th>
                          <th className="py-2 font-medium">Work Done</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {rangeReport.staffAttendance.slice(0, 40).map((st) => {
                          const ah = Math.floor((st.activeMinutes || 0) / 60);
                          const am = (st.activeMinutes || 0) % 60;
                          return (
                            <tr key={`${st.userId}-${st.date}`} className="hover:bg-zinc-50/70">
                              <td className="py-2 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">{st.date}</td>
                              <td className="py-2 pr-3">
                                <span className="font-semibold text-zinc-900">
                                  {maskSuperadminDisplay(st.staffName, activeRole)}
                                </span>
                                <span className="ml-1.5 text-[11px] text-zinc-500">({st.roleLabel})</span>
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    st.isPresent
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {st.statusLabel}
                                </span>
                              </td>
                              <td className="py-2 pr-3 font-mono-num text-zinc-700 whitespace-nowrap">
                                {st.firstLoginAt ? formatTimeIST(st.firstLoginAt) : '—'}
                                {st.lastActiveAt ? ` → ${formatTimeIST(st.lastActiveAt)}` : ''}
                              </td>
                              <td className="py-2 pr-3 font-mono-num font-semibold text-indigo-800 whitespace-nowrap">
                                {st.activeMinutes > 0 ? `${ah}h ${String(am).padStart(2, '0')}m` : '—'}
                              </td>
                              <td className="py-2 text-zinc-700">
                                <strong className="font-mono-num">{st.actionsCount}</strong> · {st.actionSummary}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* B2B Wholesaler / Distributor Onboarding Requests (Approved by Sales Manager & Super Admin) */}
      {(data.b2bApplications || []).length > 0 && (
        <section className="bg-white border border-indigo-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                B2B Wholesaler &amp; Distributor Applications (
                {(data.b2bApplications || []).filter((a) => a.status === 'Pending').length} Pending)
              </h3>
              <p className="text-xs text-zinc-500">
                Field Reps apply here for Wholesalers &amp; Distributors (B2B). Sales Manager or Super Admin must approve before the party enters the active CRM.
              </p>
            </div>
          </div>

          {b2bError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {b2bError}
            </div>
          )}
          {b2bNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              {b2bNotice}
            </div>
          )}

          <div className="space-y-2.5">
            {(data.b2bApplications || []).map((app) => {
              const canReviewThis =
                !isReadOnlyMonitor &&
                Boolean(onReviewB2BApplication) &&
                (activeRole === 'sales_manager' ||
                  activeRole === 'superadmin' ||
                  activeRole === 'marketing_coordinator');
              return (
                <div
                  key={app.id}
                  className={`rounded-xl border p-3.5 text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                    app.status === 'Pending'
                      ? 'border-indigo-200 bg-indigo-50/40'
                      : app.status === 'Approved'
                      ? 'border-emerald-200 bg-emerald-50/30'
                      : 'border-zinc-200 bg-zinc-50'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-zinc-900">{app.businessName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-bold uppercase text-[10px]">
                        {app.requestedTier} · B2B
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          app.status === 'Pending'
                            ? 'bg-amber-100 text-amber-900'
                            : app.status === 'Approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {app.status}
                      </span>
                    </div>
                    <p className="text-zinc-600">
                      Applied by <strong>{app.requestedByName}</strong> · Zone: {app.zone} · Ph:{' '}
                      <span className="font-mono-num">{app.phone}</span>
                      {app.gstin ? ` · GSTIN: ${app.gstin}` : ''}
                    </p>
                    {app.address && <p className="text-zinc-500">{app.address}</p>}
                    {app.remarks && (
                      <p className="text-amber-900 bg-amber-50/80 border border-amber-200 rounded px-2 py-1 inline-block">
                        Note: {app.remarks}
                      </p>
                    )}
                    {app.reviewedByName && (
                      <p className="text-[11px] text-zinc-500">
                        {app.status} by {app.reviewedByName}
                        {app.reviewNotes ? ` — "${app.reviewNotes}"` : ''}
                      </p>
                    )}
                  </div>

                  {app.status === 'Pending' && canReviewThis && onReviewB2BApplication && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        value={b2bReviewNotes[app.id] || ''}
                        onChange={(e) =>
                          setB2bReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        placeholder="Optional review note..."
                        className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 bg-white text-xs w-44"
                      />
                      <button
                        type="button"
                        disabled={reviewingAppId === app.id}
                        onClick={async () => {
                          setReviewingAppId(app.id);
                          setB2bError(null);
                          setB2bNotice(null);
                          try {
                            await onReviewB2BApplication(app.id, {
                              action: 'Approve',
                              reviewNotes: (b2bReviewNotes[app.id] || '').trim() || undefined,
                            });
                            setB2bNotice(`Approved & added B2B ${app.requestedTier} "${app.businessName}" to CRM.`);
                          } catch (err: any) {
                            setB2bError(err?.message || 'Could not approve application.');
                          } finally {
                            setReviewingAppId(null);
                          }
                        }}
                        className="px-3 min-h-[34px] rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                      >
                        Approve &amp; Add
                      </button>
                      <button
                        type="button"
                        disabled={reviewingAppId === app.id}
                        onClick={async () => {
                          setReviewingAppId(app.id);
                          setB2bError(null);
                          setB2bNotice(null);
                          try {
                            await onReviewB2BApplication(app.id, {
                              action: 'Reject',
                              reviewNotes: (b2bReviewNotes[app.id] || '').trim() || undefined,
                            });
                            setB2bNotice(`Rejected B2B application for "${app.businessName}".`);
                          } catch (err: any) {
                            setB2bError(err?.message || 'Could not reject application.');
                          } finally {
                            setReviewingAppId(null);
                          }
                        }}
                        className="px-3 min-h-[34px] rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 font-semibold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Live Field Activity Feed */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Live Field Activity &amp; Order Log ({data.orders.length})
            </h3>
            <p className="text-xs text-zinc-500">
              Real-time shop check-ins, GPS coordinates, and booked outers for {data.dateIST}
            </p>
          </div>
        </div>

        {data.orders.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            No field visits logged yet for {data.dateIST}. Visits recorded in the Field Sales tab appear here live.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-3 font-medium">Time (IST)</th>
                  <th className="py-2.5 pr-3 font-medium">Outlet / Zone</th>
                  <th className="py-2.5 pr-3 font-medium">Sales Rep</th>
                  <th className="py-2.5 pr-3 font-medium">Outcome &amp; Status</th>
                  <th className="py-2.5 pr-3 font-medium">GPS / Photo</th>
                  <th className="py-2.5 font-medium text-right">Booking Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {paginatedActivityOrders.map((o) => {
                  const isExpanded = expandedOrderId === o.id;
                  const hasDetails = o.items.length > 0 || Boolean(o.remarks);
                  const isPendingAppr =
                    o.visitOutcome === 'Order Booked' &&
                    o.approvalStatus === 'Pending Approval' &&
                    o.dispatchStatus !== 'Cancelled';
                  const canAdjust =
                    canEditOrderRates &&
                    o.visitOutcome === 'Order Booked' &&
                    (o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Dispatched');
                  return (
                    <React.Fragment key={o.id}>
                      <tr className="hover:bg-zinc-50/80">
                        <td className="py-3 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                          {formatTimeIST(o.createdAt)}
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-zinc-900">{o.accountName}</p>
                          <p className="text-zinc-500 capitalize">
                            {o.accountZone} · {o.accountType}
                            {o.isRepeatOrder ? ' · Repeat' : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-3 text-zinc-700">{maskSuperadminDisplay(o.repName, activeRole)}</td>
                        <td className="py-3 pr-3">
                          <span
                            className={`font-semibold ${
                              o.visitOutcome === 'Order Booked'
                                ? 'text-emerald-700'
                                : o.visitOutcome === 'Follow-up Needed'
                                ? 'text-amber-700'
                                : 'text-zinc-600'
                            }`}
                          >
                            {o.visitOutcome}
                          </span>
                          <p className="text-zinc-500">
                            {o.dispatchStatus}
                            {o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled' && (
                              <span
                                className={`ml-1.5 inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  isPendingAppr
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {isPendingAppr ? 'Pending Rate Approval' : 'Approved'}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-2 text-zinc-600">
                            {o.checkinLat !== null && o.checkinLng !== null ? (
                              <span className="inline-flex items-center gap-1 font-mono-num">
                                <MapPin className="w-3 h-3 text-amber-700" />
                                {o.checkinLat.toFixed(3)}, {o.checkinLng.toFixed(3)}
                              </span>
                            ) : (
                              <span className="text-zinc-400">No GPS</span>
                            )}
                            {o.geoMismatch && (
                              <span
                                title="Booked GPS pin is more than 300m away from the outlet's saved GPS location"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 border border-red-200 text-red-800 text-[10px] font-semibold"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                Geo Mismatch ({o.geoDistanceMeters}m)
                              </span>
                            )}
                            {o.photoUrl && (
                              <button
                                type="button"
                                onClick={() => setInspectPhoto(o.photoUrl)}
                                className="text-amber-800 underline font-medium cursor-pointer"
                              >
                                Photo
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 text-right font-mono-num font-bold text-zinc-900 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2 justify-end">
                            <span>{formatINR(o.totalAmount)}</span>
                            {canAdjust && onEditOrder && (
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
                                className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-amber-900 cursor-pointer"
                              >
                                {isPendingAppr ? 'Rates / Approve' : 'Edit Rates'}
                              </button>
                            )}
                            {isPendingAppr && canAdjust && onApproveOrder && (
                              <button
                                type="button"
                                disabled={approvingOrderId === o.id}
                                onClick={async () => {
                                  setApprovingOrderId(o.id);
                                  try {
                                    await onApproveOrder(o.id);
                                  } finally {
                                    setApprovingOrderId(null);
                                  }
                                }}
                                className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                              >
                                Approve
                              </button>
                            )}
                            {hasDetails && (
                              <button
                                type="button"
                                onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                                className="p-1 rounded border border-zinc-200 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                                aria-label="Toggle order items"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-zinc-50/80">
                          <td colSpan={6} className="px-4 py-3 text-xs space-y-1.5">
                            {o.items.length > 0 && (
                              <div className="space-y-1">
                                {o.items.map((it) => (
                                  <div
                                    key={it.id}
                                    className="flex items-center justify-between gap-2 text-zinc-700"
                                  >
                                    <span>
                                      {it.productName} ({it.fragrance}) ·{' '}
                                      <span className="font-mono-num">
                                        {it.qtyOuters} × {formatINR(it.appliedRate)}
                                      </span>{' '}
                                      [{it.schemeApplied || 'Standard'}]
                                    </span>
                                    <span className="font-mono-num font-semibold text-zinc-900">
                                      {formatINR(it.lineTotal)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {o.remarks && (
                              <p className="text-zinc-600">
                                <strong>Remarks:</strong> {o.remarks}
                              </p>
                            )}
                            {(o.rateChangeReason ||
                              (o.originalTotalAmount &&
                                Math.abs(Number(o.originalTotalAmount) - Number(o.totalAmount)) > 0.01)) && (
                              <p className="text-amber-900">
                                <strong>Rate Edit:</strong> Booked{' '}
                                {formatINR(o.originalTotalAmount ?? o.totalAmount)} → Final{' '}
                                {formatINR(o.totalAmount)}
                                {o.rateChangeReason ? ` · Reason: ${o.rateChangeReason}` : ''}
                                {o.approvedByName ? ` (By ${maskSuperadminDisplay(o.approvedByName, activeRole)})` : ''}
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
        )}
        <PaginationBar
          page={activityPage}
          pageSize={10}
          totalItems={sortedActivityOrders.length}
          onPageChange={setActivityPage}
          label="activities"
        />
      </section>

      {/* Shop-by-Shop Single-Piece Sample Logs (Chairman & Sales Manager Visibility + Export) */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Shop Sample Logs — Single-Piece SKUs ({filteredShopSamples.length})
            </h3>
            <p className="text-xs text-zinc-500">
              Shop-by-shop single-piece samples distributed by field reps (zero warehouse stock deduction)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => setSampleDateFilter('today')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sampleDateFilter === 'today' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                }`}
              >
                Today ({data.dateIST})
              </button>
              <button
                type="button"
                onClick={() => setSampleDateFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sampleDateFilter === 'all' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                }`}
              >
                All ({allShopSamples.length})
              </button>
            </div>

            <select
              value={sampleRepFilter}
              onChange={(e) => setSampleRepFilter(e.target.value)}
              className="min-h-[34px] border border-zinc-200 rounded-xl px-2.5 text-xs bg-zinc-50 text-zinc-800"
              aria-label="Filter samples by sales rep"
            >
              <option value="All">All Reps</option>
              {salesReps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportSamplesCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportSamplesXLSX}
              disabled={exportingSamples}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exportingSamples ? 'Exporting...' : 'Export Excel'}
            </button>
          </div>
        </div>

        {repSampleSummary.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {repSampleSummary.map((rep) => (
              <div
                key={rep.repId}
                className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900 truncate">{rep.repName}</p>
                  <p className="text-[11px] text-zinc-500">
                    {rep.drops} shop drop{rep.drops === 1 ? '' : 's'}
                  </p>
                </div>
                <span className="font-mono-num text-sm font-bold text-emerald-800 shrink-0">
                  {rep.totalPieces} pcs
                </span>
              </div>
            ))}
          </div>
        )}

        {filteredShopSamples.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            No shop-by-shop single-piece sample drops logged for this selection.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-3 font-medium">Date &amp; Time (IST)</th>
                  <th className="py-2.5 pr-3 font-medium">Sales Rep</th>
                  <th className="py-2.5 pr-3 font-medium">Shop / Outlet</th>
                  <th className="py-2.5 pr-3 font-medium">Single-Piece SKU</th>
                  <th className="py-2.5 pr-3 font-medium text-right">Qty</th>
                  <th className="py-2.5 pr-3 font-medium">GPS</th>
                  <th className="py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {paginatedShopSamples.map((s) => (
                  <tr key={s.id} className="hover:bg-zinc-50/70">
                    <td className="py-2.5 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                      {s.sampleDate} · {formatTimeIST(s.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-zinc-900">{s.repName}</td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-zinc-800">{s.accountName}</p>
                      <p className="text-[11px] text-zinc-500 capitalize">
                        {s.accountZone} · {s.accountType}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-zinc-800">{s.productName}</p>
                      <p className="text-[11px] text-zinc-500">{s.fragrance}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-emerald-800 whitespace-nowrap">
                      {s.qtyPieces} pc{s.qtyPieces === 1 ? '' : 's'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                      {s.checkinLat !== null && s.checkinLng !== null ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-amber-700" />
                          {s.checkinLat.toFixed(3)}, {s.checkinLng.toFixed(3)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 text-zinc-600">{s.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <PaginationBar
              page={samplePage}
              pageSize={SAMPLE_PAGE_SIZE}
              totalItems={filteredShopSamples.length}
              onPageChange={setSamplePage}
              label="sample drops"
            />
          </div>
        )}
      </section>

      {canViewPrivateFeedback && (() => {
        const allFeedbacks = data.fieldFeedbacks || [];
        const authors = Array.from(
          new Map(allFeedbacks.map((f) => [f.submittedBy, f.submittedByName])).entries()
        );
        const categories = Array.from(new Set(allFeedbacks.map((f) => f.category)));
        const filteredFeedbacks = allFeedbacks.filter((f) => {
          if (fbCategoryFilter !== 'ALL' && f.category !== fbCategoryFilter) return false;
          if (fbAuthorFilter !== 'ALL' && f.submittedBy !== fbAuthorFilter) return false;
          return true;
        });
        const paginatedFeedbacks = filteredFeedbacks.slice((fbPage - 1) * 10, fbPage * 10);
        return (
          <section className="bg-white border border-indigo-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-indigo-700" />
                  <h3 className="font-display text-base font-semibold text-zinc-900">
                    Private Daily Market Visit Feedbacks ({filteredFeedbacks.length})
                  </h3>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-bold">
                    <Lock className="w-2.5 h-2.5" />
                    Chairman &amp; Super Admin Eyes Only
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Direct field reports from Sales Reps and Marketing Managers (completely hidden from Sales Manager).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={fbCategoryFilter}
                  onChange={(e) => {
                    setFbCategoryFilter(e.target.value);
                    setFbPage(1);
                  }}
                  className="min-h-[34px] border border-zinc-200 rounded-xl px-2.5 bg-zinc-50"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={fbAuthorFilter}
                  onChange={(e) => {
                    setFbAuthorFilter(e.target.value);
                    setFbPage(1);
                  }}
                  className="min-h-[34px] border border-zinc-200 rounded-xl px-2.5 bg-zinc-50"
                >
                  <option value="ALL">All Field Staff</option>
                  {authors.map(([id, nm]) => (
                    <option key={id} value={id}>
                      {nm}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredFeedbacks.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
                No private field visit feedbacks submitted yet for the selected filter.
              </div>
            ) : (
              <div className="space-y-3">
                {paginatedFeedbacks.map((fb) => (
                  <div
                    key={fb.id}
                    className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          name={fb.submittedByName}
                          avatarUrl={fb.submittedByAvatarUrl}
                          size="sm"
                        />
                        <div>
                          <p className="font-semibold text-zinc-900">
                            {maskSuperadminDisplay(fb.submittedByName, activeRole)}
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-zinc-200/80 text-zinc-700 text-[10px] font-medium capitalize">
                              {String(fb.submittedByRole).replace(/_/g, ' ')}
                            </span>
                          </p>
                          <p className="text-[11px] text-zinc-500 font-mono-num">
                            {fb.feedbackDate} · {formatTimeIST(fb.createdAt)}
                            {fb.zoneName ? ` · Zone: ${fb.zoneName}` : ''}
                            {fb.accountName ? ` · Shop: ${fb.accountName}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-semibold text-[11px]">
                          {fb.category}
                        </span>
                        {fb.otherSpecify && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 font-semibold text-[11px]">
                            {fb.otherSpecify}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-zinc-800 leading-relaxed bg-white border border-zinc-200/80 rounded-lg p-3">
                      {fb.reviewText}
                    </p>

                    {fb.photoUrls && fb.photoUrls.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {fb.photoUrls.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setInspectPhoto(url)}
                            className="w-16 h-16 rounded-lg border border-zinc-200 overflow-hidden bg-white hover:border-amber-700 cursor-pointer"
                            title="Inspect photo"
                          >
                            <img src={url} alt={`Market evidence ${idx + 1}`} className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <PaginationBar
              page={fbPage}
              pageSize={10}
              totalItems={filteredFeedbacks.length}
              onPageChange={setFbPage}
              label="feedbacks"
            />
          </section>
        );
      })()}

      {canViewGovernance && (
        <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Chairman Oversight — Sales Manager Activity &amp; Rate Change Audit
              </h3>
              <p className="text-xs text-zinc-500">
                Track beat planning discipline, approval speed, and every rate revision before vs. after with mandatory reason notes
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <p className="text-[11px] font-medium text-zinc-500">Beats Assigned Today</p>
              <p className="mt-1 font-mono-num text-xl font-bold text-zinc-900">
                {governanceMetrics.assignedBeatsCount} / {salesReps.length} Reps
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {data.dailyBeats[0]?.assignedByName
                  ? `Last set by ${maskSuperadminDisplay(data.dailyBeats[0].assignedByName, activeRole)}`
                  : 'Morning zone plans'}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <p className="text-[11px] font-medium text-zinc-500">Order Rate Approvals</p>
              <p className="mt-1 font-mono-num text-xl font-bold text-emerald-700">
                {governanceMetrics.approvedTodayCount}{' '}
                <span className="text-xs font-semibold text-amber-700">
                  ({governanceMetrics.pendingApprovals} waiting)
                </span>
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">Today&apos;s booked orders</p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <p className="text-[11px] font-medium text-zinc-500">Avg Approval Turnaround</p>
              <p className="mt-1 font-mono-num text-xl font-bold text-zinc-900">
                {governanceMetrics.avgTurnaroundMin !== null
                  ? `${governanceMetrics.avgTurnaroundMin} min`
                  : '—'}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">Booking → Rate approval</p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <p className="text-[11px] font-medium text-zinc-500">Rate Edits Net Impact</p>
              <p
                className={`mt-1 font-mono-num text-xl font-bold ${
                  governanceMetrics.netVariance < 0
                    ? 'text-red-700'
                    : governanceMetrics.netVariance > 0
                    ? 'text-emerald-700'
                    : 'text-zinc-900'
                }`}
              >
                {governanceMetrics.netVariance === 0
                  ? '₹0'
                  : `${governanceMetrics.netVariance > 0 ? '+' : '-'}${formatINR(Math.abs(governanceMetrics.netVariance))}`}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Across {governanceMetrics.rateChangeCount} audited price edit(s)
              </p>
            </div>
          </div>

          {orderAuditLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
              No order rate edits, approvals, or cancellations logged yet. All future approvals and price changes appear here with Before vs. After comparisons.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-2.5 pr-3 font-medium">When (IST)</th>
                    <th className="py-2.5 pr-3 font-medium">Outlet &amp; Rep</th>
                    <th className="py-2.5 pr-3 font-medium">Action</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Before (₹)</th>
                    <th className="py-2.5 pr-3 font-medium text-right">After (₹)</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Diff</th>
                    <th className="py-2.5 pr-3 font-medium">Reason &amp; Details</th>
                    <th className="py-2.5 font-medium">Approved / Edited By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {paginatedAuditLogs.map((log) => {
                    const diff = log.afterTotal - log.beforeTotal;
                    return (
                      <tr key={log.id} className="hover:bg-zinc-50/70 align-top">
                        <td className="py-2.5 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                          {log.orderDate}
                          <div className="text-[11px] text-zinc-400">{formatTimeIST(log.createdAt)}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-zinc-900">{log.accountName}</p>
                          <p className="text-zinc-500">Booked by {maskSuperadminDisplay(log.bookedByName, activeRole)}</p>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              log.actionType === 'CANCELLED'
                                ? 'bg-red-100 text-red-800'
                                : log.actionType.includes('EDITED')
                                ? 'bg-amber-100 text-amber-950'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {log.actionType.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-num text-zinc-600 whitespace-nowrap">
                          {formatINR(log.beforeTotal)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-num font-bold text-zinc-900 whitespace-nowrap">
                          {formatINR(log.afterTotal)}
                        </td>
                        <td
                          className={`py-2.5 pr-3 text-right font-mono-num font-bold whitespace-nowrap ${
                            diff < 0
                              ? 'text-red-700'
                              : diff > 0
                              ? 'text-emerald-700'
                              : 'text-zinc-500'
                          }`}
                        >
                          {diff === 0
                            ? '—'
                            : `${diff > 0 ? '+' : '-'}${formatINR(Math.abs(diff))}`}
                        </td>
                        <td className="py-2.5 pr-3 max-w-[280px]">
                          <p className="font-medium text-zinc-800">
                            {log.reason || '—'}
                          </p>
                          {log.beforeSummary &&
                            log.afterSummary &&
                            log.beforeSummary !== log.afterSummary && (
                              <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                                <span className="line-through">{log.beforeSummary}</span> →{' '}
                                <span className="text-zinc-800">{log.afterSummary}</span>
                              </p>
                            )}
                        </td>
                        <td className="py-2.5 whitespace-nowrap">
                          <p className="font-semibold text-zinc-900">{maskSuperadminDisplay(log.actedByName, activeRole)}</p>
                          <p className="text-[11px] text-zinc-500 capitalize">
                            {(activeRole !== 'superadmin' && log.actedByRole === 'superadmin'
                              ? 'marketing_coordinator'
                              : log.actedByRole
                            ).replace(/_/g, ' ')}
                          </p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar
            page={auditPage}
            pageSize={10}
            totalItems={orderAuditLogs.length}
            onPageChange={setAuditPage}
            label="audit records"
          />
        </section>
      )}

      {editingOrderTarget && onEditOrder && (
        <OrderRateApprovalModal
          order={editingOrderTarget}
          products={data.products}
          onClose={() => setEditingOrderTarget(null)}
          onSave={async ({ orderId, items, remarks, rateChangeReason, approve }) => {
            await onEditOrder(orderId, { items, remarks, rateChangeReason, approve });
          }}
        />
      )}

      {inspectPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setInspectPhoto(null)}
        >
          <div
            className="bg-white rounded-2xl p-3 max-w-lg w-full space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-zinc-700">Storefront Verification Photo</span>
              <button
                type="button"
                onClick={() => setInspectPhoto(null)}
                className="p-1 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={inspectPhoto}
              alt="Storefront verification"
              className="w-full max-h-[70vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
