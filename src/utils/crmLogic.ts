import { CustomerTier, StockSummaryItem, UserRole } from '../types';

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
 * Computes effective outer rate with optional dynamic 30+1 scheme offset.
 */
export function calculateEffectiveSkuRate(
  baseRate: number,
  schemeLabel: string | null | undefined,
  tier: CustomerTier,
  variant: 'default' | 'alt'
): number {
  const hasAlt = Boolean(schemeLabel && schemeLabel.includes('30+1'));
  if (hasAlt && variant === 'alt') {
    return tier === 'distributor' ? baseRate + 15 : baseRate + 10;
  }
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
