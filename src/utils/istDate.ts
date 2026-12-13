import { Account, CartItem, OrderRecord, UserProfile } from '../types';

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

export function buildEODWhatsAppReport(params: {
  dateIST: string;
  totalVisits: number;
  totalConversions: number;
  newShopsToday: number;
  targetVisits?: number;
  targetConversions?: number;
  targetNewShops?: number;
  repeatPct: number;
  totalRevenue: number;
  activeLeads: number;
  lowStockCount: number;
  orders: OrderRecord[];
  accounts?: Account[];
  users?: UserProfile[];
}): string {
  const tv = params.targetVisits || 45;
  const tc = params.targetConversions || 25;
  const tn = params.targetNewShops || 10;
  const userNameById = new Map<string, string>();
  for (const u of params.users || []) {
    userNameById.set(u.id, u.fullName);
  }

  const repBreakdown = new Map<
    string,
    { visits: number; booked: number; newShops: number; revenue: number }
  >();
  for (const o of params.orders) {
    const cur = repBreakdown.get(o.repName) || {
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
      visits: 0,
      booked: 0,
      newShops: 0,
      revenue: 0,
    };
    cur.newShops += 1;
    repBreakdown.set(creatorName, cur);
  }

  const repLines = Array.from(repBreakdown.entries())
    .map(
      ([name, s]) =>
        `  - ${name}: ${s.visits} visits, ${s.booked} orders, ${s.newShops} new shops (₹${s.revenue.toLocaleString('en-IN')})`
    )
    .join('\n');

  return `*BLISS PREMIUM AGARBATTI (AI ENTERPRISES) – 7:00 PM EOD REPORT (${params.dateIST})*
• *Total Visits:* ${params.totalVisits} / ${tv} Target
• *Orders Booked:* ${params.totalConversions} / ${tc} Target
• *New Shops Added:* ${params.newShopsToday} / ${tn} Target
• *Repeat Orders:* ${params.repeatPct}% (Target >60%)
• *Today's Booking Value:* ₹${params.totalRevenue.toLocaleString('en-IN')}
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
