import {
  Account,
  CartItem,
  DailyBeat,
  OrderRecord,
  RepLocationPing,
  ShopSample,
  UserProfile,
} from '../types';
import { calculateSankrantiOffer } from '../utils/crmLogic';

export function getTodayIST(): string {
  return new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });
}

export function formatTimeIST(isoString?: string | null): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatINR(amount: number | string): string {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function amountInWordsINR(amount: number | string): string {
  const num = Math.max(0, Math.round(Number(amount || 0)));
  if (num === 0) return 'Rupees Zero Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  };
  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${h ? `${ones[h]} Hundred` : ''}${h && rem ? ' ' : ''}${rem ? twoDigits(rem) : ''}`;
  };
  let n = num;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return `Rupees ${parts.join(' ')} Only`;
}

export function buildEODWhatsAppReport(params: {
  dateIST: string;
  totalVisits: number;
  totalConversions: number;
  newShopsToday: number;
  targetVisits?: number;
  targetConversions?: number;
  targetNewShops?: number;
  targetRevenue?: number;
  repeatPct: number;
  totalRevenue: number;
  activeLeads: number;
  lowStockCount: number;
  orders: OrderRecord[];
  accounts?: Account[];
  users?: UserProfile[];
  dailyBeats?: DailyBeat[];
}): string {
  const tv = params.targetVisits || 45;
  const tc = params.targetConversions || 25;
  const tn = params.targetNewShops || 10;
  const userNameById = new Map<string, string>();
  const userIdByName = new Map<string, string>();
  for (const u of params.users || []) {
    userNameById.set(u.id, u.fullName);
    userIdByName.set(u.fullName, u.id);
  }
  const repTargetMap = new Map<string, number>();
  for (const b of params.dailyBeats || []) {
    repTargetMap.set(b.salesRepId, Number(b.targetRevenue || 18450));
  }

  const activeSalesReps = (params.users || []).filter(
    (u) => u.role === 'sales_rep' && u.isActive
  );
  const sumRepTargets =
    activeSalesReps.length > 0
      ? activeSalesReps.reduce((s, r) => s + (repTargetMap.get(r.id) ?? 18450), 0)
      : (params.dailyBeats && params.dailyBeats.length > 0
          ? params.dailyBeats.reduce((s, b) => s + Number(b.targetRevenue || 18450), 0)
          : 18450);
  const teamTargetRev = Math.max(1, params.targetRevenue ?? sumRepTargets);
  const teamAchPct = Math.round((params.totalRevenue / teamTargetRev) * 100);

  const repBreakdown = new Map<
    string,
    { repId?: string; visits: number; booked: number; newShops: number; revenue: number }
  >();
  for (const r of activeSalesReps) {
    repBreakdown.set(r.fullName, {
      repId: r.id,
      visits: 0,
      booked: 0,
      newShops: 0,
      revenue: 0,
    });
  }
  for (const o of params.orders) {
    const cur = repBreakdown.get(o.repName) || {
      repId: o.salesRepId,
      visits: 0,
      booked: 0,
      newShops: 0,
      revenue: 0,
    };
    cur.visits += 1;
    if (o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled') {
      cur.booked += 1;
      cur.revenue += Number(o.totalAmount || 0);
    }
    repBreakdown.set(o.repName, cur);
  }

  for (const acc of params.accounts || []) {
    if (!acc.createdAt?.startsWith(params.dateIST)) continue;
    const creatorName = acc.createdBy ? userNameById.get(acc.createdBy) : undefined;
    if (!creatorName) continue;
    const cur = repBreakdown.get(creatorName) || {
      repId: acc.createdBy || undefined,
      visits: 0,
      booked: 0,
      newShops: 0,
      revenue: 0,
    };
    cur.newShops += 1;
    repBreakdown.set(creatorName, cur);
  }

  const repLines = Array.from(repBreakdown.entries())
    .map(([name, s]) => {
      const uid = s.repId || userIdByName.get(name);
      const repTarget = uid ? repTargetMap.get(uid) ?? 18450 : 18450;
      const pct = repTarget > 0 ? Math.round((s.revenue / repTarget) * 100) : 0;
      return `  - ${name}: ${s.visits} visits, ${s.booked} orders, ${s.newShops} new shops | ₹${s.revenue.toLocaleString('en-IN')} / ₹${repTarget.toLocaleString('en-IN')} (${pct}%)`;
    })
    .join('\n');

  const repPctSummary = Array.from(repBreakdown.entries())
    .map(([name, s]) => {
      const uid = s.repId || userIdByName.get(name);
      const repTarget = uid ? repTargetMap.get(uid) ?? 18450 : 18450;
      const pct = repTarget > 0 ? Math.round((s.revenue / repTarget) * 100) : 0;
      return `${name.split(' ')[0]} ${pct}%`;
    })
    .join(' · ');

  return `*BLISS PREMIUM AGARBATTI (AI ENTERPRISES) – 7:00 PM EOD REPORT (${params.dateIST})*
• *Total Visits:* ${params.totalVisits} / ${tv} Target
• *Orders Booked:* ${params.totalConversions} / ${tc} Target
• *New Shops Added:* ${params.newShopsToday} / ${tn} Target
• *Repeat Orders:* ${params.repeatPct}% (Target >60%)
• *Daily Booking Target:* ₹${teamTargetRev.toLocaleString('en-IN')} | *Achieved:* ₹${params.totalRevenue.toLocaleString('en-IN')} (${teamAchPct}%)
• *Team / Rep Achievement %:* ${teamAchPct}% overall${repPctSummary ? ` (${repPctSummary})` : ''}
• *Active B2B Leads:* ${params.activeLeads}
• *Low-Stock SKUs Flagged:* ${params.lowStockCount}${repLines ? `\n\n*Rep-Wise Summary:*\n${repLines}` : ''}

_Generated via Bliss Premium Agarbatti CRM (IST)_`;
}

export interface RepDailyReportSummary {
  repId: string;
  repName: string;
  dateDDMMYYYY: string;
  totalVisits: number;
  bookedOrders: number;
  newCounterOrders: number;
  oldCounterOrders: number;
  retailersAdded: number;
  wholesalersAdded: number;
  targetRevenue: number;
  achievedRevenue: number;
  collectionPct: string;
  orderPct: number;
  openingTime: string;
  closingTime: string;
  positiveWorking: string;
  formattedText: string;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.round(n))).padStart(2, '0');
}

function formatDateDDMMYYYY(dateIST: string): string {
  const parts = dateIST.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateIST;
}

export function buildRepDailyReports(params: {
  dateIST: string;
  orders: OrderRecord[];
  accounts?: Account[];
  users?: UserProfile[];
  dailyBeats?: DailyBeat[];
  shopSamples?: ShopSample[];
  repLocations?: RepLocationPing[];
}): RepDailyReportSummary[] {
  const dateDDMMYYYY = formatDateDDMMYYYY(params.dateIST);
  const repTargetMap = new Map<string, number>();
  const beatByRep = new Map<string, DailyBeat>();
  for (const b of params.dailyBeats || []) {
    if (!b.beatDate || b.beatDate === params.dateIST) {
      repTargetMap.set(b.salesRepId, Number(b.targetRevenue || 18450));
      beatByRep.set(b.salesRepId, b);
    }
  }

  const repMap = new Map<string, string>();
  for (const u of params.users || []) {
    if (u.role === 'sales_rep' && u.isActive) {
      repMap.set(u.id, u.fullName);
    }
  }
  for (const o of params.orders) {
    if (o.salesRepId && !repMap.has(o.salesRepId)) {
      repMap.set(o.salesRepId, o.repName);
    }
  }

  const results: RepDailyReportSummary[] = [];

  for (const [repId, repName] of repMap.entries()) {
    const repOrders = params.orders.filter(
      (o) =>
        (o.salesRepId === repId || o.repName === repName) &&
        (!o.orderDate || o.orderDate === params.dateIST)
    );
    const bookedList = repOrders.filter(
      (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
    );
    const totalVisits = repOrders.length;
    const bookedOrders = bookedList.length;
    const oldCounterOrders = bookedList.filter((o) => Boolean(o.isRepeatOrder)).length;
    const newCounterOrders = bookedOrders - oldCounterOrders;

    const addedToday = (params.accounts || []).filter(
      (a) => a.createdBy === repId && a.createdAt?.startsWith(params.dateIST)
    );
    const retailersAdded = addedToday.filter((a) => a.accountType === 'retailer').length;
    const wholesalersAdded = addedToday.filter(
      (a) => a.accountType === 'wholesaler' || a.accountType === 'distributor'
    ).length;

    const targetRevenue = Math.max(1, repTargetMap.get(repId) ?? 18450);
    const achievedRevenue = Math.round(
      bookedList.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0)
    );
    const collectionPctNum = (achievedRevenue / targetRevenue) * 100;
    const collectionPct = collectionPctNum.toFixed(2);
    const orderPct = totalVisits > 0 ? Math.round((bookedOrders / totalVisits) * 100) : 0;

    // Collect timestamps on dateIST to compute Opening Time, Closing Time, Positive Working.
    // Working time is anchored to the rep's first storefront photo time (not reporting check-in or early GPS pings).
    const parsePoint = (iso?: string | null): { ms: number; iso: string } | null => {
      if (!iso) return null;
      const ms = new Date(iso).getTime();
      return Number.isNaN(ms) ? null : { ms, iso };
    };

    const storefrontPhotoPoints: { ms: number; iso: string }[] = [];
    const fieldActionPoints: { ms: number; iso: string }[] = [];
    const closingCandidates: { ms: number; iso: string }[] = [];

    const addPoint = (target: { ms: number; iso: string }[], iso?: string | null) => {
      const pt = parsePoint(iso);
      if (pt) {
        target.push(pt);
        closingCandidates.push(pt);
      }
    };

    const beat = beatByRep.get(repId);
    if (beat) {
      addPoint(storefrontPhotoPoints, beat.firstOutletCheckinAt);
    }
    for (const o of repOrders) {
      if (o.photoUrl) {
        addPoint(storefrontPhotoPoints, o.createdAt);
      } else {
        addPoint(fieldActionPoints, o.createdAt);
      }
    }
    for (const a of addedToday) addPoint(fieldActionPoints, a.createdAt);
    for (const s of params.shopSamples || []) {
      if (s.salesRepId === repId && (!s.sampleDate || s.sampleDate === params.dateIST)) {
        addPoint(fieldActionPoints, s.createdAt);
      }
    }
    for (const p of params.repLocations || []) {
      if (p.userId === repId && (!p.pingDate || p.pingDate === params.dateIST)) {
        const pt = parsePoint(p.createdAt);
        if (pt) closingCandidates.push(pt);
      }
    }

    const startCandidates = storefrontPhotoPoints.length > 0 ? storefrontPhotoPoints : fieldActionPoints;
    startCandidates.sort((a, b) => a.ms - b.ms);
    let openingTime = '—';
    let closingTime = '—';
    let positiveWorking = '—';
    if (startCandidates.length > 0) {
      const first = startCandidates[0];
      const validClosing = closingCandidates
        .filter((pt) => pt.ms >= first.ms)
        .sort((a, b) => a.ms - b.ms);
      const last = validClosing[validClosing.length - 1] ?? first;
      openingTime = formatTimeIST(first.iso);
      closingTime = formatTimeIST(last.iso);
      const diffMins = Math.max(0, Math.round((last.ms - first.ms) / 60000));
      const hrs = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      positiveWorking = `${hrs}hrs ${pad2(mins)}min`;
    }

    const formattedText = [
      `Date-${dateDDMMYYYY}`,
      `Marketing ${repName}`,
      `Orders of the day = ${pad2(bookedOrders)}`,
      `Total no of visits = ${pad2(totalVisits)}`,
      `Basic target collection per day = ${targetRevenue}`,
      `Collection of the day = ${collectionPct}%`,
      `${targetRevenue} × ${collectionPct}% = ${achievedRevenue}`,
      `Order of the day = ${orderPct}%`,
      `${pad2(totalVisits)} × ${orderPct}% = ${pad2(bookedOrders)}`,
      `New counter = ${pad2(newCounterOrders)}`,
      `Old counter = ${pad2(oldCounterOrders)}`,
      `Retailers Added = ${pad2(retailersAdded)}`,
      `Wholesalers Added = ${pad2(wholesalersAdded)}`,
      `Opening time = ${openingTime}`,
      `Closing time = ${closingTime}`,
      `Positive working = ${positiveWorking}`,
    ].join('\n');

    results.push({
      repId,
      repName,
      dateDDMMYYYY,
      totalVisits,
      bookedOrders,
      newCounterOrders,
      oldCounterOrders,
      retailersAdded,
      wholesalersAdded,
      targetRevenue,
      achievedRevenue,
      collectionPct,
      orderPct,
      openingTime,
      closingTime,
      positiveWorking,
      formattedText,
    });
  }

  return results;
}

export function buildShopkeeperWhatsAppReceipt(params: {
  businessName: string;
  tier: string;
  dateIST: string;
  items: CartItem[];
  totalAmount: number;
  moqNotice?: string | null;
}): string {
  const lines = params.items
    .map(
      (i) =>
        `• ${i.productName} (${i.fragrance}) — ${i.qtyOuters} Outers × ₹${i.appliedRate} = ₹${i.lineTotal.toLocaleString('en-IN')} [${i.schemeApplied}]`
    )
    .join('\n');
  const sankranti = calculateSankrantiOffer(params.tier, params.dateIST, params.items);
  const extraLines: string[] = [];
  if (sankranti.totalFreeLatkanPcs > 0) {
    extraLines.push(`🎁 *${sankranti.summaryLabel}*`);
  }
  if (params.moqNotice) {
    extraLines.push(`ℹ️ ${params.moqNotice}`);
  }
  const extraBlock = extraLines.length > 0 ? `\n${extraLines.join('\n')}` : '';

  return `*BLISS PREMIUM AGARBATTI – ORDER CONFIRMATION*
Party: *${params.businessName}* (${params.tier.toUpperCase()})
Date: ${params.dateIST}

${lines}${extraBlock}

*Total Payable: ₹${params.totalAmount.toLocaleString('en-IN')}*
Thank you for partnering with AI Enterprises!`;
}
