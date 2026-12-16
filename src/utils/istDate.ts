import { Account, CartItem, DailyBeat, OrderRecord, UserProfile } from '../types';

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
    if (o.visitOutcome === 'Order Booked') {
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

export function buildShopkeeperWhatsAppReceipt(params: {
  businessName: string;
  tier: string;
  dateIST: string;
  items: CartItem[];
  totalAmount: number;
}): string {
  const lines = params.items
    .map(
      (i) =>
        `• ${i.productName} (${i.fragrance}) — ${i.qtyOuters} Outers × ₹${i.appliedRate} = ₹${i.lineTotal.toLocaleString('en-IN')} [${i.schemeApplied}]`
    )
    .join('\n');

  return `*BLISS PREMIUM AGARBATTI – ORDER CONFIRMATION*
Party: *${params.businessName}* (${params.tier.toUpperCase()})
Date: ${params.dateIST}

${lines}

*Total Payable: ₹${params.totalAmount.toLocaleString('en-IN')}*
Thank you for partnering with AI Enterprises!`;
}
