import { CustomerTier, StockSummaryItem, TaxMode, UserRole } from '../types';

export interface ParsedImportRow {
  businessName: string;
  contactPerson: string;
  phone: string;
  cityZone: string;
  leadType: string;
  source: string;
  notes: string;
}

/**
 * Computes effective outer rate for a product tier scheme.
 */
export function calculateEffectiveSkuRate(
  baseRate: number,
  _schemeLabel?: string | null,
  _tier?: CustomerTier,
  _variant?: 'default' | 'alt'
): number {
  return baseRate;
}

/**
 * Computes physical stock, available stock, and low-stock alert flag from ledger totals.
 */
export function calculateStockBalances(
  productId: number,
  productName: string,
  category: string,
  weightLabel: string,
  minStockOuters: number,
  movements: Array<{
    movementType: 'IN_PRODUCTION' | 'RESERVED_ORDER' | 'OUT_DISPATCH' | 'SAMPLE_ISSUED';
    qtyOuters: number;
  }>
): StockSummaryItem {
  let inProduction = 0;
  let reserved = 0;
  let dispatched = 0;
  let sampleIssued = 0;

  for (const m of movements) {
    const qty = Number(m.qtyOuters) || 0;
    if (m.movementType === 'IN_PRODUCTION') inProduction += qty;
    else if (m.movementType === 'RESERVED_ORDER') reserved += qty;
    else if (m.movementType === 'OUT_DISPATCH') dispatched += qty;
    else if (m.movementType === 'SAMPLE_ISSUED') sampleIssued += qty;
  }

  const physicalStock = inProduction - dispatched - sampleIssued;
  const availableStock = physicalStock - reserved;

  return {
    productId,
    productName,
    category,
    weightLabel,
    minStockOuters,
    inProduction,
    reserved,
    dispatched,
    sampleIssued,
    physicalStock,
    availableStock,
    isLowStock: availableStock < minStockOuters,
  };
}

/**
 * Great-circle Haversine distance in whole meters.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function isGeoMismatch(distanceMeters: number | null | undefined, thresholdM = 300): boolean {
  return typeof distanceMeters === 'number' && Number.isFinite(distanceMeters) && distanceMeters > thresholdM;
}

/**
 * Normalizes an Indian mobile number to 10 digits (strips +91, leading 0, spaces/punctuation).
 */
export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length >= 12 && digits.startsWith('91')) {
    return digits.slice(-10);
  }
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields and escaped quotes.
 */
export function parseCSVText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      cur = '';
    } else if (ch === '\n') {
      row.push(cur.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

/**
 * Maps spreadsheet matrix rows (header + data rows) into normalized Lead import payloads.
 */
export function mapSpreadsheetRows(rawRows: unknown[][]): ParsedImportRow[] {
  if (rawRows.length < 2) return [];
  const headers = rawRows[0].map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '_')
  );

  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const idxName = findCol(['business_name', 'shop_name', 'agency', 'party_name', 'business', 'name']);
  const idxContact = findCol(['contact_person', 'contact', 'owner_name']);
  const idxPhone = findCol(['phone', 'mobile', 'whatsapp', 'contact_no']);
  const idxZone = findCol(['city_zone', 'city', 'zone', 'area', 'location']);
  const idxType = findCol(['lead_type', 'type', 'tier', 'category']);
  const idxSource = findCol(['source', 'channel']);
  const idxNotes = findCol(['notes', 'competitor_notes', 'inquiry', 'remarks']);

  const parsed: ParsedImportRow[] = [];
  for (let i = 1; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (!Array.isArray(r) || r.every((c) => c === null || c === undefined || String(c).trim() === '')) {
      continue;
    }
    const cell = (idx: number, fallbackIdx: number) => {
      const target = idx >= 0 ? idx : fallbackIdx;
      return String(r[target] ?? '').trim();
    };
    const businessName = cell(idxName, 0);
    const contactPerson = idxContact >= 0 ? cell(idxContact, 1) : idxName < 0 ? cell(-1, 1) : '';
    const phone = cell(idxPhone, 2);
    const cityZone = cell(idxZone, 3);
    const leadType = cell(idxType, 4);
    const source = cell(idxSource, 5);
    const notes = cell(idxNotes, 6);
    if (!businessName && !phone) continue;
    parsed.push({
      businessName,
      contactPerson,
      phone,
      cityZone,
      leadType,
      source,
      notes,
    });
  }
  return parsed;
}

export function canRoleSwitchPreview(actualRole: UserRole): boolean {
  return actualRole === 'superadmin' || actualRole === 'marketing_coordinator';
}

export function canRoleManageData(actualRole: UserRole, activeRole: UserRole): boolean {
  if (actualRole === 'owner' || actualRole === 'admin') return false;
  return activeRole === 'superadmin' || activeRole === 'marketing_coordinator';
}

/**
 * Filters active single-piece SKUs eligible for shop-by-shop sampling
 * (excludes combo/outer-only SKUs like "MIX 20g OUTER" or "Mixed 115 gm Zipper").
 */
export function isSinglePieceSampleProduct(product: {
  productName: string;
  schemeLabel?: string | null;
  isActive?: boolean;
}): boolean {
  if (product.isActive === false) return false;
  const name = product.productName.trim().toLowerCase();
  const scheme = (product.schemeLabel || '').trim().toLowerCase();
  if (!name) return false;
  if (scheme.includes('standard outer')) return false;
  if (/\bouter\b/i.test(name) || name.startsWith('mixed ')) return false;
  return true;
}

export interface InvoiceLineInput {
  productId?: number | null;
  itemName: string;
  hsnCode?: string;
  fragrance: string;
  qty: number;
  unitLabel?: string;
  rate: number;
  schemeApplied?: string | null;
  gstPct?: number;
}

export function isValidIndianGstin(gstin: string): boolean {
  return /^(0[1-9]|[1-2][0-9]|3[0-8])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
    gstin.trim().toUpperCase()
  );
}

export function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s !== '' && /^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function maskSuperadminDisplay(name?: string | null, viewerRole?: UserRole): string {
  const raw = String(name ?? '').trim();
  if (!raw) return '';
  if (viewerRole === 'superadmin') return raw;
  return raw.replace(/\bSuper Admin\b/gi, 'Marketing Coordinator');
}

export function calculateInvoiceTotals(
  items: InvoiceLineInput[],
  discountAmount: number,
  freightCharge: number,
  taxMode: TaxMode
) {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  let subtotal = 0;
  const normalized = items.map((it) => {
    const qty = Math.max(1, Math.floor(Number(it.qty) || 1));
    const rate = Math.max(0, Number(it.rate) || 0);
    const gstPct = taxMode === 'NONE' ? 0 : Math.max(0, Math.min(28, Number(it.gstPct ?? 5)));
    const rawLine = round2(qty * rate);
    subtotal = round2(subtotal + rawLine);
    return {
      productId: it.productId ?? null,
      itemName: it.itemName.trim() || 'Item',
      hsnCode: (it.hsnCode || '33074100').trim() || '33074100',
      fragrance: it.fragrance.trim() || 'Standard',
      qty,
      unitLabel: (it.unitLabel || 'Outer').trim() || 'Outer',
      rate: round2(rate),
      schemeApplied: it.schemeApplied ?? null,
      gstPct,
      rawLine,
    };
  });

  const discount = Math.max(0, Math.min(subtotal, round2(Number(discountAmount) || 0)));
  const freight = Math.max(0, round2(Number(freightCharge) || 0));
  const ratio = subtotal > 0 ? Math.max(0, (subtotal - discount) / subtotal) : 1;

  let totalTax = 0;
  let taxableLinesSum = 0;
  const isInclusiveMode = taxMode === 'CGST_SGST_INCLUSIVE' || taxMode === 'IGST_INCLUSIVE';
  const computedLines = normalized.map((line) => {
    const adjustedRaw = round2(line.rawLine * ratio);
    let taxableValue: number;
    let taxAmount: number;
    let lineTotal: number;
    if (isInclusiveMode) {
      taxableValue = round2(adjustedRaw / (1 + line.gstPct / 100));
      taxAmount = round2(adjustedRaw - taxableValue);
      lineTotal = adjustedRaw;
    } else {
      taxableValue = adjustedRaw;
      taxAmount = taxMode === 'NONE' ? 0 : round2(taxableValue * (line.gstPct / 100));
      lineTotal = round2(taxableValue + taxAmount);
    }
    taxableLinesSum = round2(taxableLinesSum + taxableValue);
    totalTax = round2(totalTax + taxAmount);
    return {
      productId: line.productId,
      itemName: line.itemName,
      hsnCode: line.hsnCode,
      fragrance: line.fragrance,
      qty: line.qty,
      unitLabel: line.unitLabel,
      rate: line.rate,
      schemeApplied: line.schemeApplied,
      gstPct: line.gstPct,
      taxableValue,
      taxAmount,
      lineTotal,
    };
  });

  let taxableAmount: number;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  if (isInclusiveMode) {
    const freightTaxable = freight > 0 ? round2(freight / 1.05) : 0;
    const freightTax = freight > 0 ? round2(freight - freightTaxable) : 0;
    taxableAmount = round2(taxableLinesSum + freightTaxable);
    totalTax = round2(totalTax + freightTax);
    if (taxMode === 'IGST_INCLUSIVE') {
      igstAmount = totalTax;
    } else {
      cgstAmount = round2(totalTax / 2);
      sgstAmount = round2(totalTax - cgstAmount);
    }
  } else {
    taxableAmount = round2(Math.max(0, subtotal - discount) + freight);
    cgstAmount = taxMode === 'CGST_SGST' ? round2(totalTax / 2) : 0;
    sgstAmount = taxMode === 'CGST_SGST' ? round2(totalTax - cgstAmount) : 0;
    igstAmount = taxMode === 'IGST' ? totalTax : 0;
  }
  const rawGrand = round2(taxableAmount + cgstAmount + sgstAmount + igstAmount);
  const grandTotal = Math.round(rawGrand);
  const roundOff = round2(grandTotal - rawGrand);

  return {
    items: computedLines,
    subtotal,
    discountAmount: discount,
    freightCharge: freight,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    roundOff,
    grandTotal,
  };
}

export function getAccountSegment(tier?: string | null): 'B2C' | 'B2B' {
  const t = (tier || '').trim().toLowerCase();
  return t === 'wholesaler' || t === 'distributor' ? 'B2B' : 'B2C';
}

export const WHOLESALER_TRIAL_MOQ = 5000;
export const WHOLESALER_REGULAR_MOQ = 20000;
export const WHOLESALER_MARGIN_PCT = 11.5;
export const DISTRIBUTOR_MARGIN_PCT = 16;

export const SANKRANTI_OFFER_START = '2026-12-06';
export const SANKRANTI_OFFER_END = '2027-01-14';

/**
 * Computes exact 1-decimal uniform margin prices from an Excl-GST Retailer rate:
 * - Wholesaler: 11.5% off Retailer
 * - Distributor: 16% off Retailer
 */
export function calculateUniformMarginRates(retailerRate: number): {
  retailer: number;
  wholesaler: number;
  distributor: number;
} {
  const safeRetailer = Math.max(0, Math.round((Number(retailerRate) || 0) * 100) / 100);
  const wholesaler = Math.round(safeRetailer * (1 - WHOLESALER_MARGIN_PCT / 100) * 10) / 10;
  const distributor = Math.round(safeRetailer * (1 - DISTRIBUTOR_MARGIN_PCT / 100) * 10) / 10;
  return {
    retailer: safeRetailer,
    wholesaler,
    distributor,
  };
}

export interface WholesalerMoqStatus {
  isWholesaler: boolean;
  isTrialOrder: boolean;
  moqRequired: number;
  wholesalerSubtotal: number;
  qualified: boolean;
  effectivePricingTier: CustomerTier;
  shortfall: number;
}

/**
 * Evaluates Wholesaler MOQ rules:
 * - New wholesaler (0 prior booked orders): ₹5,000 one-time Trial MOQ -> 11.5% margin
 * - Existing wholesaler (1+ prior booked orders): ₹20,000 Regular MOQ -> 11.5% margin
 * - Below MOQ: falls back automatically to Retailer rates (can still be overridden by Manager/Accountant/Chairman).
 */
export function evaluateWholesalerMoq(
  accountTier: CustomerTier,
  bookedOrderCount: number,
  wholesalerSubtotal: number
): WholesalerMoqStatus {
  const safeSubtotal = Math.round(Math.max(0, Number(wholesalerSubtotal) || 0) * 100) / 100;
  if (accountTier !== 'wholesaler') {
    return {
      isWholesaler: false,
      isTrialOrder: false,
      moqRequired: 0,
      wholesalerSubtotal: safeSubtotal,
      qualified: true,
      effectivePricingTier: accountTier,
      shortfall: 0,
    };
  }
  const isTrialOrder = (bookedOrderCount || 0) <= 0;
  const moqRequired = isTrialOrder ? WHOLESALER_TRIAL_MOQ : WHOLESALER_REGULAR_MOQ;
  const qualified = safeSubtotal + 0.0001 >= moqRequired;
  return {
    isWholesaler: true,
    isTrialOrder,
    moqRequired,
    wholesalerSubtotal: safeSubtotal,
    qualified,
    effectivePricingTier: qualified ? 'wholesaler' : 'retailer',
    shortfall: qualified ? 0 : Math.round((moqRequired - safeSubtotal) * 100) / 100,
  };
}

export type SankrantiOfferRange = 'zipper_115g' | 'latkan_20g' | null;

/**
 * Identifies whether a product belongs to the Makar Sankranti Retailer Offer ranges:
 * - 115g Zipper Pouch Range: Zipper 115g, Mixed 115 gm Zipper
 * - 20g Latkan Range: Latkan 20g (Regular), Latkan 20g (Premium), Mixed 20gm Latkan
 */
export function classifySankrantiProduct(productName?: string | null): SankrantiOfferRange {
  const n = (productName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!n) return null;
  if (n === 'zipper 115g' || n === 'mixed 115 gm zipper') {
    return 'zipper_115g';
  }
  if (
    n === 'latkan 20g (regular)' ||
    n === 'latkan 20g (premium)' ||
    n === 'mixed 20gm latkan' ||
    n === 'mix 20g outer'
  ) {
    return 'latkan_20g';
  }
  return null;
}

export function isSankrantiOfferActive(
  orderDate?: string | null,
  offerEnabled: boolean = true
): boolean {
  if (!offerEnabled || !orderDate) return false;
  const d = orderDate.slice(0, 10);
  return d >= SANKRANTI_OFFER_START && d <= SANKRANTI_OFFER_END;
}

export function resolveOrderSankrantiEnabled(
  orderOverride: boolean | null | undefined,
  globalEnabled: boolean
): boolean {
  if (orderOverride === null || orderOverride === undefined) {
    return globalEnabled;
  }
  return Boolean(orderOverride);
}

export function isMarketingManagerRole(role?: string | null): boolean {
  return role === 'marketing_manager' || role === 'marketing_manager_2';
}

export function canViewMarketingManagerLocations(role?: string | null): boolean {
  return (
    role === 'superadmin' ||
    role === 'owner' ||
    role === 'admin' ||
    role === 'marketing_coordinator'
  );
}

export function calculateZipper115gFreeLatkan(outers: number): number {
  const q = Math.max(0, Math.floor(Number(outers) || 0));
  if (q <= 0) return 0;
  const fourBlocks = Math.floor(q / 4);
  const rem = q % 4;
  let remFree = 0;
  if (rem === 1) remFree = 6;
  else if (rem === 2) remFree = 18;
  else if (rem === 3) remFree = 24;
  return fourBlocks * 40 + remFree;
}

export function calculateLatkan20gFreeLatkan(outers: number): number {
  const q = Math.max(0, Math.floor(Number(outers) || 0));
  if (q <= 0) return 0;
  const sixBlocks = Math.floor(q / 6);
  const rem = q % 6;
  let remFree = 0;
  if (rem >= 3) remFree = 12;
  else if (rem >= 1) remFree = 6;
  return sixBlocks * 18 + remFree;
}

export interface SankrantiOfferResult {
  isActiveDate: boolean;
  isEligibleTier: boolean;
  zipper115gOuters: number;
  zipper115gFreePcs: number;
  latkan20gOuters: number;
  latkan20gFreePcs: number;
  totalFreeLatkanPcs: number;
  summaryLabel: string;
  nextNudgeLabel: string | null;
}

/**
 * Calculates Makar Sankranti Retailer Scheme (6 Dec 2026 - 14 Jan 2027) free Latkan pieces.
 */
export function calculateSankrantiOffer(
  accountTier: CustomerTier | string | undefined,
  orderDate: string | undefined | null,
  items: Array<{ productName?: string | null; qtyOuters: number }>,
  offerEnabled: boolean = true
): SankrantiOfferResult {
  const isActiveDate = isSankrantiOfferActive(orderDate, offerEnabled);
  const isEligibleTier = accountTier === 'retailer';
  let zipper115gOuters = 0;
  let latkan20gOuters = 0;

  if (offerEnabled && isActiveDate && isEligibleTier) {
    for (const item of items) {
      const qty = Math.max(0, Math.floor(Number(item.qtyOuters) || 0));
      if (qty <= 0) continue;
      const range = classifySankrantiProduct(item.productName);
      if (range === 'zipper_115g') zipper115gOuters += qty;
      else if (range === 'latkan_20g') latkan20gOuters += qty;
    }
  }

  const zipper115gFreePcs = calculateZipper115gFreeLatkan(zipper115gOuters);
  const latkan20gFreePcs = calculateLatkan20gFreeLatkan(latkan20gOuters);
  const totalFreeLatkanPcs = zipper115gFreePcs + latkan20gFreePcs;

  const parts: string[] = [];
  if (zipper115gFreePcs > 0) {
    parts.push(`${zipper115gOuters}x 115g Zipper → ${zipper115gFreePcs} Free`);
  }
  if (latkan20gFreePcs > 0) {
    parts.push(`${latkan20gOuters}x 20g Latkan/Mix → ${latkan20gFreePcs} Free`);
  }

  const summaryLabel =
    totalFreeLatkanPcs > 0
      ? `Sankranti Offer: +${totalFreeLatkanPcs} FREE Latkan Pcs (${parts.join(' + ')})`
      : '';

  let nextNudgeLabel: string | null = null;
  if (isActiveDate && isEligibleTier) {
    const nudges: string[] = [];
    const rem115 = zipper115gOuters % 4;
    if (zipper115gOuters > 0 && rem115 === 1) {
      nudges.push('Add +1 Outer 115g Zipper (Total 2) for 18 FREE Latkan Pcs (+12 bonus)');
    } else if (zipper115gOuters > 0 && (rem115 === 2 || rem115 === 3)) {
      const need = 4 - rem115;
      nudges.push(`Add +${need} Outer 115g Zipper for 40 FREE Latkan Pcs`);
    }
    const rem20 = latkan20gOuters % 6;
    if (latkan20gOuters > 0 && rem20 >= 1 && rem20 < 3) {
      const need = 3 - rem20;
      nudges.push(`Add +${need} Outer 20g Latkan/Mix (Total ${latkan20gOuters + need}) for 12 FREE Latkan Pcs`);
    } else if (latkan20gOuters > 0 && rem20 >= 3 && rem20 < 6) {
      const need = 6 - rem20;
      nudges.push(`Add +${need} Outer 20g Latkan/Mix (Total ${latkan20gOuters + need}) for 18 FREE Latkan Pcs`);
    }
    if (nudges.length > 0) {
      nextNudgeLabel = nudges.join(' | ');
    }
  }

  return {
    isActiveDate,
    isEligibleTier,
    zipper115gOuters,
    zipper115gFreePcs,
    latkan20gOuters,
    latkan20gFreePcs,
    totalFreeLatkanPcs,
    summaryLabel,
    nextNudgeLabel,
  };
}

export interface GpsSample {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

/**
 * Picks the highest-accuracy valid GPS sample (ignoring null/zero/out-of-range coordinates).
 */
export function selectBestGpsSample<T extends GpsSample>(samples: T[]): T | null {
  let best: T | null = null;
  for (const s of samples) {
    if (
      !Number.isFinite(s.lat) ||
      !Number.isFinite(s.lng) ||
      Math.abs(s.lat) > 90 ||
      Math.abs(s.lng) > 180 ||
      (Math.abs(s.lat) < 0.0001 && Math.abs(s.lng) < 0.0001)
    ) {
      continue;
    }
    const acc = Number.isFinite(s.accuracyMeters) && s.accuracyMeters > 0 ? s.accuracyMeters : 9999;
    const bestAcc =
      best && Number.isFinite(best.accuracyMeters) && best.accuracyMeters > 0
        ? best.accuracyMeters
        : 9999;
    if (!best || acc < bestAcc) {
      best = s;
    }
  }
  return best;
}

export function classifyGpsQuality(accuracyMeters?: number | null): {
  level: 'good' | 'fair' | 'weak';
  label: string;
} {
  if (!accuracyMeters || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
    return { level: 'weak', label: 'Accuracy unknown' };
  }
  const rounded = Math.round(accuracyMeters);
  if (rounded <= 25) {
    return { level: 'good', label: `±${rounded}m Good` };
  }
  if (rounded <= 60) {
    return { level: 'fair', label: `±${rounded}m Fair` };
  }
  return { level: 'weak', label: `±${rounded}m Weak` };
}

export function buildGoogleMapsNavUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
