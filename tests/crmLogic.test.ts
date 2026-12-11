import { describe, expect, it } from 'vitest';
import {
  calculateEffectiveSkuRate,
  calculateInvoiceTotals,
  calculateStockBalances,
  canRoleManageData,
  canRoleSwitchPreview,
  haversineMeters,
  isGeoMismatch,
  isSinglePieceSampleProduct,
  mapSpreadsheetRows,
  normalizeIndianPhone,
  parseCSVText,
} from '../src/utils/crmLogic';
import { buildShopkeeperWhatsAppReceipt, formatINR } from '../src/utils/istDate';

describe('Bliss CRM Core Business Logic', () => {
  it('computes dynamic 30+1 alternate scheme pricing without hardcoded IDs', () => {
    expect(calculateEffectiveSkuRate(190, '1 Outer = 24+6 OR 30+1 (125g Zipper)', 'retailer', 'default')).toBe(190);
    expect(calculateEffectiveSkuRate(190, '1 Outer = 24+6 OR 30+1 (125g Zipper)', 'retailer', 'alt')).toBe(200);
    expect(calculateEffectiveSkuRate(160, '1 Outer = 24+6 OR 30+1 (115g Zipper)', 'distributor', 'alt')).toBe(175);
    expect(calculateEffectiveSkuRate(780, 'Standard Outer', 'retailer', 'alt')).toBe(780);
  });

  it('calculates inventory physical, available, and low-stock alert accurately', () => {
    const s = calculateStockBalances(1, 'Zipper 115g', 'Regular Agarbatti', '115 Gm', 20, [
      { movementType: 'IN_PRODUCTION', qtyOuters: 100 },
      { movementType: 'OUT_DISPATCH', qtyOuters: 70 },
      { movementType: 'SAMPLE_ISSUED', qtyOuters: 5 },
      { movementType: 'RESERVED_ORDER', qtyOuters: 10 },
    ]);
    expect(s.physicalStock).toBe(25);
    expect(s.availableStock).toBe(15);
    expect(s.isLowStock).toBe(true);

    // Post-dispatch cancel reversal recovers physicalStock and availableStock
    const recovered = calculateStockBalances(1, 'Zipper 115g', 'Regular Agarbatti', '115 Gm', 20, [
      { movementType: 'IN_PRODUCTION', qtyOuters: 100 },
      { movementType: 'OUT_DISPATCH', qtyOuters: 70 },
      { movementType: 'OUT_DISPATCH', qtyOuters: -10 },
      { movementType: 'SAMPLE_ISSUED', qtyOuters: 5 },
      { movementType: 'RESERVED_ORDER', qtyOuters: 10 },
    ]);
    expect(recovered.physicalStock).toBe(35);
    expect(recovered.availableStock).toBe(25);
    expect(recovered.isLowStock).toBe(false);
  });

  it('normalizes Indian mobile numbers from +91, 0 prefix, spaces, and punctuation', () => {
    expect(normalizeIndianPhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianPhone('09876543210')).toBe('9876543210');
    expect(normalizeIndianPhone('919876543210')).toBe('9876543210');
    expect(normalizeIndianPhone('12345')).toBe('12345');
  });

  it('parses quoted CSV rows and maps flexible spreadsheet column aliases', () => {
    const csv = 'Shop Name,Contact,Mobile,Area,Tier,Channel,Notes\n"Shree Ganesh, Jalna",Rajesh,+91 9876543210,Jalna,wholesaler,IndiaMART,"Needs 115g ""Zipper"""';
    const matrix = parseCSVText(csv);
    const mapped = mapSpreadsheetRows(matrix);
    expect(mapped).toHaveLength(1);
    expect(mapped[0]).toEqual({
      businessName: 'Shree Ganesh, Jalna',
      contactPerson: 'Rajesh',
      phone: '+91 9876543210',
      cityZone: 'Jalna',
      leadType: 'wholesaler',
      source: 'IndiaMART',
      notes: 'Needs 115g "Zipper"',
    });
  });

  it('flags geo-mismatch when order pin exceeds 300m from saved shop coordinates', () => {
    expect(haversineMeters(19.8347, 75.8816, 19.8347, 75.8816)).toBe(0);
    expect(isGeoMismatch(250)).toBe(false);
    expect(isGeoMismatch(300)).toBe(false);
    const d = haversineMeters(19.8347, 75.8816, 19.8400, 75.8816);
    expect(d).toBeGreaterThan(300);
    expect(isGeoMismatch(d)).toBe(true);
  });

  it('enforces RBAC role preview and data management boundaries', () => {
    expect(canRoleSwitchPreview('superadmin')).toBe(true);
    expect(canRoleSwitchPreview('marketing_coordinator')).toBe(true);
    expect(canRoleSwitchPreview('owner')).toBe(false);
    expect(canRoleSwitchPreview('admin')).toBe(false);
    expect(canRoleSwitchPreview('sales_rep')).toBe(false);

    expect(canRoleManageData('superadmin', 'superadmin')).toBe(true);
    expect(canRoleManageData('marketing_coordinator', 'marketing_coordinator')).toBe(true);
    expect(canRoleManageData('owner', 'superadmin')).toBe(false);
    expect(canRoleManageData('admin', 'admin')).toBe(false);
    expect(canRoleManageData('production', 'production')).toBe(false);
  });

  it('formats INR and WhatsApp receipts without exposing payment modes', () => {
    expect(formatINR(7400)).toBe('₹7,400');
    const receipt = buildShopkeeperWhatsAppReceipt({
      businessName: 'Shree Ganesh Kirana',
      tier: 'retailer',
      dateIST: '2026-12-09',
      items: [
        {
          productId: 13,
          productName: 'MIX 20g OUTER',
          fragrance: 'Mixed Assorted',
          qtyOuters: 2,
          appliedRate: 200,
          schemeApplied: 'Standard Outer',
          lineTotal: 400,
        },
      ],
      totalAmount: 400,
    });
    expect(receipt).toContain('Shree Ganesh Kirana');
    expect(receipt).toContain('₹400');
    expect(receipt.toLowerCase()).not.toContain('payment mode');
  });

  it('includes single-piece SKUs and excludes outer/mixed packs for shop sampling', () => {
    expect(
      isSinglePieceSampleProduct({ productName: 'Zipper 115g', schemeLabel: '1 Outer = 24+4', isActive: true })
    ).toBe(true);
    expect(
      isSinglePieceSampleProduct({ productName: 'Latkan 20g (Regular)', schemeLabel: '1 Outer = 24+6 OR 30+1 (125g Zipper)', isActive: true })
    ).toBe(true);
    expect(
      isSinglePieceSampleProduct({ productName: 'MIX 20g OUTER', schemeLabel: 'Standard Outer', isActive: true })
    ).toBe(false);
    expect(
      isSinglePieceSampleProduct({ productName: 'Mixed 115 gm Zipper', schemeLabel: 'Standard Outer', isActive: true })
    ).toBe(false);
    expect(
      isSinglePieceSampleProduct({ productName: 'Zipper 140g', schemeLabel: '1 Outer = 12+2', isActive: false })
    ).toBe(false);
  });

  it('computes GST and Non-GST invoice totals with discount, freight, and round-off', () => {
    const cgstBill = calculateInvoiceTotals(
      [
        { itemName: 'Zipper 115g', fragrance: 'Chandan', qty: 10, rate: 100, gstPct: 5 },
      ],
      100,
      50,
      'CGST_SGST'
    );
    expect(cgstBill.subtotal).toBe(1000);
    expect(cgstBill.taxableAmount).toBe(950);
    expect(cgstBill.cgstAmount).toBe(22.5);
    expect(cgstBill.sgstAmount).toBe(22.5);
    expect(cgstBill.grandTotal).toBe(995);

    const est = calculateInvoiceTotals(
      [{ itemName: 'Latkan 20g', fragrance: 'Rose', qty: 2, rate: 190, gstPct: 5 }],
      0,
      0,
      'NONE'
    );
    expect(est.cgstAmount).toBe(0);
    expect(est.grandTotal).toBe(380);
  });
});
