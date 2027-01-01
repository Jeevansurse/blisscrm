import { describe, expect, it } from 'vitest';
import {
  buildGoogleMapsNavUrl,
  calculateEffectiveSkuRate,
  calculateInvoiceTotals,
  calculateSankrantiOffer,
  calculateStockBalances,
  calculateUniformMarginRates,
  canRoleManageData,
  canRoleSwitchPreview,
  classifyGpsQuality,
  evaluateWholesalerMoq,
  getAccountSegment,
  haversineMeters,
  isGeoMismatch,
  isSinglePieceSampleProduct,
  mapSpreadsheetRows,
  normalizeIndianPhone,
  parseCSVText,
  selectBestGpsSample,
} from '../src/utils/crmLogic';
import {
  amountInWordsINR,
  buildEODWhatsAppReport,
  buildRepDailyReports,
  buildShopkeeperWhatsAppReceipt,
  computeRepDailyKm,
  formatINR,
  resolveDateRange,
} from '../src/utils/istDate';
import { isValidNumericDraft } from '../src/components/NumInput';
import { buildInvoicePrintHtml } from '../src/utils/printInvoice';
import { toMarathiText, translateDeliveryStatusMr } from '../src/utils/deliveryMarathi';

describe('Bliss CRM Core Business Logic', () => {
  it('uses base tier outer rate cleanly under the active 1 Outer = 24+6 scheme', () => {
    expect(calculateEffectiveSkuRate(190, '1 Outer = 24+6', 'retailer', 'default')).toBe(190);
    expect(calculateEffectiveSkuRate(190, '1 Outer = 24+6', 'retailer', 'alt')).toBe(190);
    expect(calculateEffectiveSkuRate(160, '1 Outer = 24+6', 'distributor', 'alt')).toBe(160);
    expect(calculateEffectiveSkuRate(780, 'Standard Outer', 'retailer', 'default')).toBe(780);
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
      isSinglePieceSampleProduct({ productName: 'Latkan 20g (Regular)', schemeLabel: '1 Outer = 24+6', isActive: true })
    ).toBe(true);
    expect(
      isSinglePieceSampleProduct({ productName: 'Mixed 20gm Latkan', schemeLabel: 'Standard Outer', isActive: true })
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

  it('includes per-rep new shops added in EOD summary and validates numeric drafts', () => {
    const report = buildEODWhatsAppReport({
      dateIST: '2026-12-13',
      totalVisits: 1,
      totalConversions: 1,
      newShopsToday: 2,
      targetVisits: 45,
      targetConversions: 25,
      targetNewShops: 10,
      repeatPct: 100,
      totalRevenue: 2400,
      activeLeads: 3,
      lowStockCount: 0,
      orders: [
        {
          id: 'o1',
          orderDate: '2026-12-13',
          accountId: 'a1',
          accountName: 'Swastik Kirana',
          accountContactPerson: 'Owner',
          accountAddress: 'Sillod',
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999999',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u1',
          repName: 'Kartik Pimprikar',
          visitOutcome: 'Order Booked',
          isRepeatOrder: true,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          totalAmount: '2400',
          dispatchStatus: 'Pending',
          createdAt: '2026-12-13T11:00:00+05:30',
        },
      ],
      users: [
        {
          id: 'u1',
          uid: null,
          email: null,
          fullName: 'Kartik Pimprikar',
          role: 'sales_rep',
          phone: '9999999999',
          assignedZone: null,
          isActive: true,
        },
        {
          id: 'u2',
          uid: null,
          email: null,
          fullName: 'Mr. Nagori Saiffuddin',
          role: 'sales_rep',
          phone: '8888888888',
          assignedZone: null,
          isActive: true,
        },
      ],
      accounts: [
        {
          id: 'a2',
          businessName: 'Warad Kirana',
          contactPerson: 'Owner',
          phone: '7777777777',
          accountType: 'retailer',
          zone: 'Phulambri',
          address: 'Phulambri',
          potentialTier: null,
          latitude: null,
          longitude: null,
          isRepeatCustomer: false,
          createdBy: 'u2',
          createdAt: '2026-12-13T14:12:00+05:30',
        },
        {
          id: 'a3',
          businessName: 'Swastik Kirana',
          contactPerson: 'Owner',
          phone: '9999999999',
          accountType: 'retailer',
          zone: 'Sillod',
          address: 'Sillod',
          potentialTier: null,
          latitude: null,
          longitude: null,
          isRepeatCustomer: false,
          createdBy: 'u1',
          createdAt: '2026-12-13T15:33:00+05:30',
        },
      ],
    });
    expect(report).toContain('New Shops Added:* 2 / 10 Target');
    expect(report).toContain('Kartik Pimprikar: 1 visits, 1 orders, 1 new shops | ₹2,400 / ₹18,450 (13%)');
    expect(report).toContain('Mr. Nagori Saiffuddin: 0 visits, 0 orders, 1 new shops | ₹0 / ₹18,450 (0%)');
    expect(report).toContain('*Daily Booking Target:* ₹36,900 | *Achieved:* ₹2,400 (7%)');
    expect(report).toContain('*Team / Rep Achievement %:* 7% overall (Kartik 13% · Mr. 0%)');

    expect(isValidNumericDraft('', true)).toBe(true);
    expect(isValidNumericDraft('125.50', true)).toBe(true);
    expect(isValidNumericDraft('12.5.1', true)).toBe(false);
    expect(isValidNumericDraft('abc', false)).toBe(false);
    expect(isValidNumericDraft('24', false)).toBe(true);
  });

  it('converts INR totals into Indian Rupees words accurately', () => {
    expect(amountInWordsINR(0)).toBe('Rupees Zero Only');
    expect(amountInWordsINR(18450)).toBe('Rupees Eighteen Thousand Four Hundred Fifty Only');
    expect(amountInWordsINR(125430)).toBe('Rupees One Lakh Twenty Five Thousand Four Hundred Thirty Only');
  });

  it('generates standalone A4 FMCG print HTML with A I Enterprises details and TAX INVOICE badge', () => {
    const html = buildInvoicePrintHtml({
      id: 'inv1',
      docNumber: 'INV-0004',
      orderRef: 'REF-1612-7E69',
      bookedByName: 'Mr. Nagori Saiffuddin',
      docType: 'TAX_INVOICE',
      taxMode: 'NONE',
      accountId: 'acc1',
      orderId: 'ord1',
      partyName: 'Rajlaxmi Prov',
      partyZone: 'Kalash Nagar',
      partyTier: 'retailer',
      partyPhone: '8625938098',
      partyAddress: 'Kalash Nagar, Chhatrapati Sambhajinagar',
      partyGstin: '',
      docDate: '2026-12-16',
      dueDate: '2026-12-31',
      subtotal: 1260,
      discountAmount: 0,
      taxableAmount: 1260,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      freightCharge: 0,
      roundOff: 0,
      grandTotal: 1260,
      status: 'Issued',
      notes: '',
      createdByName: 'Super Admin',
      createdAt: '2026-12-16T18:00:00+05:30',
      items: [
        {
          id: 1,
          invoiceId: 'inv1',
          productId: 1,
          itemName: 'Latkan 20g (Regular)',
          hsnCode: '33074100',
          fragrance: 'Kaccha Bela',
          qty: 7,
          unitLabel: 'Outer',
          rate: 180,
          schemeApplied: '1 Outer = 24+6',
          gstPct: 0,
          taxableValue: 1260,
          taxAmount: 0,
          lineTotal: 1260,
        },
      ],
    });
    expect(html).toContain('TAX INVOICE');
    expect(html).toContain('(B2C)');
    expect(html).toContain('CUSTOMER COPY');
    expect(html).toContain('OFFICE COPY');
    expect(html).toContain('CUT HERE');
    expect(html).toContain('INV-0004');
    expect(html).toContain('REF-1612-7E69');
    expect(html).toContain('Mr. Nagori Saiffuddin');
    expect(html).toContain('7 Outers');
    expect(html).toContain('Rupees One Thousand Two Hundred Sixty Only');
    expect(html).toContain('For A I Enterprises');

    const b2bHtml = buildInvoicePrintHtml({
      id: 'inv2',
      docNumber: 'INV-0005',
      orderRef: 'REF-2612-1234',
      bookedByName: 'Mr. Nagori Saiffuddin',
      docType: 'TAX_INVOICE',
      taxMode: 'CGST_SGST_INCLUSIVE',
      accountId: 'acc2',
      orderId: 'ord2',
      partyName: 'Shree Ganesh Agencies',
      partyZone: 'Sillod',
      partyTier: 'wholesaler',
      partyPhone: '9876543210',
      partyAddress: 'Main Road, Sillod',
      partyGstin: '27AABCU9603R1ZM',
      docDate: '2026-12-26',
      dueDate: '2027-01-10',
      subtotal: 180,
      discountAmount: 0,
      taxableAmount: 171.43,
      cgstAmount: 4.29,
      sgstAmount: 4.28,
      igstAmount: 0,
      freightCharge: 0,
      roundOff: 0,
      grandTotal: 180,
      status: 'Issued',
      notes: '',
      createdByName: 'Super Admin',
      createdAt: '2026-12-26T18:00:00+05:30',
      items: [
        {
          id: 2,
          invoiceId: 'inv2',
          productId: 13,
          itemName: 'Mixed 20gm Latkan',
          hsnCode: '33074100',
          fragrance: 'Mixed Assorted',
          qty: 1,
          unitLabel: 'Outer',
          rate: 180,
          schemeApplied: null,
          gstPct: 5,
          taxableValue: 171.43,
          taxAmount: 8.57,
          lineTotal: 180,
        },
      ],
    });
    expect(b2bHtml).toContain('TAX INVOICE');
    expect(b2bHtml).toContain('(B2B)');
    expect(b2bHtml).toContain('27AABCU9603R1ZM');
    expect(b2bHtml).toContain('CGST (2.5%):');
    expect(b2bHtml).toContain('SGST (2.5%):');
    expect(b2bHtml).toContain('₹171.43');
    expect(b2bHtml).toContain('₹4.29');
    expect(b2bHtml).toContain('₹4.28');
    expect(b2bHtml).toContain('5% GST Included (CGST 2.5% + SGST 2.5%)');
  });

  it('builds traditional rep-by-rep daily report with collection %, order %, new/old counters & positive working hours', () => {
    const reports = buildRepDailyReports({
      dateIST: '2026-12-16',
      users: [
        {
          id: 'u-rep1',
          uid: null,
          email: null,
          fullName: 'Mr. Nagori Saiffuddin',
          role: 'sales_rep',
          phone: '8888888888',
          assignedZone: 'Sillod',
          isActive: true,
        },
      ],
      dailyBeats: [
        {
          id: 1,
          beatDate: '2026-12-16',
          salesRepId: 'u-rep1',
          repName: 'Mr. Nagori Saiffuddin',
          repPhone: '8888888888',
          zoneName: 'Sillod',
          targetVisits: 45,
          targetConversions: 25,
          targetNewShops: 10,
          targetRevenue: 18450,
          reportingCheckinAt: '2026-12-16T09:50:00+05:30',
          reportingLat: null,
          reportingLng: null,
          firstOutletCheckinAt: '2026-12-16T10:08:00+05:30',
          firstOutletPhotoUrl: null,
          status: 'Approved',
        },
      ],
      orders: [
        {
          id: 'o1',
          orderDate: '2026-12-16',
          accountId: 'a1',
          accountName: 'New Shop A',
          accountContactPerson: 'Owner',
          accountAddress: 'Sillod',
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999991',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u-rep1',
          repName: 'Mr. Nagori Saiffuddin',
          visitOutcome: 'Order Booked',
          isRepeatOrder: false,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          totalAmount: '2000',
          dispatchStatus: 'Pending',
          createdAt: '2026-12-16T11:00:00+05:30',
        },
        {
          id: 'o2',
          orderDate: '2026-12-16',
          accountId: 'a2',
          accountName: 'Old Counter B',
          accountContactPerson: 'Owner',
          accountAddress: 'Sillod',
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999992',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u-rep1',
          repName: 'Mr. Nagori Saiffuddin',
          visitOutcome: 'Order Booked',
          isRepeatOrder: true,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          totalAmount: '1350',
          dispatchStatus: 'Pending',
          createdAt: '2026-12-16T13:47:00+05:30',
        },
        {
          id: 'o3',
          orderDate: '2026-12-16',
          accountId: 'a3',
          accountName: 'Visited Only C',
          accountContactPerson: 'Owner',
          accountAddress: 'Sillod',
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999993',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u-rep1',
          repName: 'Mr. Nagori Saiffuddin',
          visitOutcome: 'Follow-up Needed',
          isRepeatOrder: false,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          totalAmount: '0',
          dispatchStatus: 'Pending',
          createdAt: '2026-12-16T12:30:00+05:30',
        },
      ],
      accounts: [
        {
          id: 'a1',
          businessName: 'New Shop A',
          contactPerson: 'Owner',
          phone: '9999999991',
          accountType: 'retailer',
          zone: 'Sillod',
          address: 'Sillod',
          potentialTier: null,
          latitude: null,
          longitude: null,
          isRepeatCustomer: false,
          createdBy: 'u-rep1',
          createdAt: '2026-12-16T10:55:00+05:30',
        },
        {
          id: 'a4',
          businessName: 'Whole Bazar D',
          contactPerson: 'Owner',
          phone: '9999999994',
          accountType: 'wholesaler',
          zone: 'Sillod',
          address: 'Sillod',
          potentialTier: null,
          latitude: null,
          longitude: null,
          isRepeatCustomer: false,
          createdBy: 'u-rep1',
          createdAt: '2026-12-16T12:00:00+05:30',
        },
      ],
      repLocations: [
        {
          id: 1,
          userId: 'u-rep1',
          repName: 'Mr. Nagori Saiffuddin',
          pingDate: '2026-12-16',
          lat: 20.305,
          lng: 75.652,
          accuracyM: null,
          source: 'heartbeat',
          note: null,
          createdAt: '2026-12-16T09:52:00+05:30',
        },
      ],
    });
    expect(reports).toHaveLength(1);
    const r = reports[0];
    expect(r.dateDDMMYYYY).toBe('16/12/2026');
    expect(r.bookedOrders).toBe(2);
    expect(r.totalVisits).toBe(3);
    expect(r.newCounterOrders).toBe(1);
    expect(r.oldCounterOrders).toBe(1);
    expect(r.retailersAdded).toBe(1);
    expect(r.wholesalersAdded).toBe(1);
    expect(r.collectionPct).toBe('18.16');
    expect(r.openingTime).toMatch(/10:08\s?AM/i);
    expect(r.closingTime).toMatch(/0?1:47\s?PM/i);
    expect(r.positiveWorking).toBe('3hrs 39min');
    expect(r.formattedText).toContain('Date-16/12/2026');
    expect(r.formattedText).toContain('Basic target collection per day = 18450');
    expect(r.formattedText).toContain('New counter = 01');
    expect(r.formattedText).toContain('Old counter = 01');
    expect(r.formattedText).toContain('Retailers Added = 01');
    expect(r.formattedText).toContain('Wholesalers Added = 01');
  });

  it('ignores reporting check-in when no storefront photo or field action exists', () => {
    const reports = buildRepDailyReports({
      dateIST: '2026-12-16',
      users: [
        {
          id: 'u-rep2',
          uid: null,
          email: null,
          fullName: 'Kartik Pimprikar',
          role: 'sales_rep',
          phone: '7777777777',
          assignedZone: 'Jalna',
          isActive: true,
        },
      ],
      dailyBeats: [
        {
          id: 2,
          beatDate: '2026-12-16',
          salesRepId: 'u-rep2',
          repName: 'Kartik Pimprikar',
          repPhone: '7777777777',
          zoneName: 'Jalna',
          targetVisits: 45,
          targetConversions: 25,
          targetNewShops: 10,
          targetRevenue: 18450,
          reportingCheckinAt: '2026-12-16T08:00:00+05:30',
          reportingLat: 19.83,
          reportingLng: 75.88,
          firstOutletCheckinAt: null,
          firstOutletPhotoUrl: null,
          status: 'Approved',
        },
      ],
      orders: [],
      accounts: [],
    });
    expect(reports).toHaveLength(1);
    expect(reports[0].openingTime).toBe('—');
    expect(reports[0].closingTime).toBe('—');
    expect(reports[0].positiveWorking).toBe('—');
  });

  it('uses finalized manager rates and excludes cancelled orders in EOD report', () => {
    const eod = buildEODWhatsAppReport({
      dateIST: '2026-12-22',
      totalVisits: 2,
      totalConversions: 1,
      newShopsToday: 0,
      targetVisits: 45,
      targetConversions: 25,
      targetNewShops: 10,
      targetRevenue: 1000,
      repeatPct: 0,
      totalRevenue: 180,
      activeLeads: 0,
      lowStockCount: 0,
      users: [
        {
          id: 'u-rep1',
          uid: null,
          email: null,
          fullName: 'Saffudin Shaikh',
          role: 'sales_rep',
          phone: '8888888888',
          assignedZone: 'Sillod',
          isActive: true,
        },
      ],
      dailyBeats: [
        {
          id: 1,
          beatDate: '2026-12-22',
          salesRepId: 'u-rep1',
          repName: 'Saffudin Shaikh',
          repPhone: '8888888888',
          zoneName: 'Sillod',
          targetVisits: 45,
          targetConversions: 25,
          targetNewShops: 10,
          targetRevenue: 1000,
          reportingCheckinAt: null,
          reportingLat: null,
          reportingLng: null,
          firstOutletCheckinAt: null,
          firstOutletPhotoUrl: null,
          status: 'Approved',
        },
      ],
      orders: [
        {
          id: 'o1',
          orderDate: '2026-12-22',
          accountId: 'a1',
          accountName: 'Shop A',
          accountContactPerson: null,
          accountAddress: null,
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999991',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u-rep1',
          repName: 'Saffudin Shaikh',
          visitOutcome: 'Order Booked',
          isRepeatOrder: false,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          originalTotalAmount: '200.00',
          totalAmount: '180.00',
          dispatchStatus: 'Delivered',
          createdAt: '2026-12-22T10:00:00+05:30',
        },
        {
          id: 'o2',
          orderDate: '2026-12-22',
          accountId: 'a2',
          accountName: 'Shop B',
          accountContactPerson: null,
          accountAddress: null,
          accountType: 'retailer',
          accountZone: 'Sillod',
          accountPhone: '9999999992',
          accountLat: null,
          accountLng: null,
          salesRepId: 'u-rep1',
          repName: 'Saffudin Shaikh',
          visitOutcome: 'Order Booked',
          isRepeatOrder: false,
          paymentMode: 'Cash',
          checkinLat: null,
          checkinLng: null,
          photoUrl: null,
          remarks: null,
          items: [],
          originalTotalAmount: '200.00',
          totalAmount: '200.00',
          dispatchStatus: 'Cancelled',
          createdAt: '2026-12-22T11:00:00+05:30',
        },
      ],
    });
    expect(eod).toContain('1 orders, 0 new shops | ₹180 / ₹1,000 (18%)');
    expect(eod).toContain('*Achieved:* ₹180 (18%)');
  });

  it('computes uniform 11.5% Wholesaler and 16% Distributor decimal margins across all SKUs', () => {
    expect(calculateUniformMarginRates(840)).toEqual({
      retailer: 840,
      wholesaler: 743.4,
      distributor: 705.6,
    });
    expect(calculateUniformMarginRates(180)).toEqual({
      retailer: 180,
      wholesaler: 159.3,
      distributor: 151.2,
    });
    expect(calculateUniformMarginRates(200)).toEqual({
      retailer: 200,
      wholesaler: 177.0,
      distributor: 168.0,
    });
    expect(calculateUniformMarginRates(780)).toEqual({
      retailer: 780,
      wholesaler: 690.3,
      distributor: 655.2,
    });
  });

  it('enforces Wholesaler ₹5,000 Trial MOQ and ₹20,000 Regular MOQ with automatic Retailer fallback', () => {
    // New wholesaler (0 prior orders): < 5000 falls back to retailer; >= 5000 qualifies trial
    const trialFail = evaluateWholesalerMoq('wholesaler', 0, 4999);
    expect(trialFail.isTrialOrder).toBe(true);
    expect(trialFail.moqRequired).toBe(5000);
    expect(trialFail.qualified).toBe(false);
    expect(trialFail.effectivePricingTier).toBe('retailer');
    expect(trialFail.shortfall).toBe(1);

    const trialPass = evaluateWholesalerMoq('wholesaler', 0, 5000);
    expect(trialPass.isTrialOrder).toBe(true);
    expect(trialPass.qualified).toBe(true);
    expect(trialPass.effectivePricingTier).toBe('wholesaler');

    // Existing wholesaler (1+ prior orders): < 20000 falls back to retailer; >= 20000 qualifies regular
    const regFail = evaluateWholesalerMoq('wholesaler', 1, 19999);
    expect(regFail.isTrialOrder).toBe(false);
    expect(regFail.moqRequired).toBe(20000);
    expect(regFail.qualified).toBe(false);
    expect(regFail.effectivePricingTier).toBe('retailer');

    const regPass = evaluateWholesalerMoq('wholesaler', 2, 20000);
    expect(regPass.qualified).toBe(true);
    expect(regPass.effectivePricingTier).toBe('wholesaler');
  });

  it('calculates Makar Sankranti Retailer Offer across 115g Zipper & 20g Latkan/MIX SKUs within dates', () => {
    // 100g slabs (Zipper 100g + Mixed 100 gm Zipper + legacy 115g): 1->6, 2->18, 4->40; 120g excluded
    const z1 = calculateSankrantiOffer('retailer', '2026-12-06', [
      { productName: 'Zipper 100g', qtyOuters: 1 },
    ]);
    expect(z1.totalFreeLatkanPcs).toBe(6);

    const z120Excluded = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Zipper 120g', qtyOuters: 4 },
    ]);
    expect(z120Excluded.totalFreeLatkanPcs).toBe(0);

    const z2Combo = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Zipper 100g', qtyOuters: 1 },
      { productName: 'Mixed 100 gm Zipper', qtyOuters: 1 },
    ]);
    expect(z2Combo.zipper115gOuters).toBe(2);
    expect(z2Combo.totalFreeLatkanPcs).toBe(18);

    const z4 = calculateSankrantiOffer('retailer', '2027-01-14', [
      { productName: 'Mixed 100 gm Zipper', qtyOuters: 4 },
    ]);
    expect(z4.totalFreeLatkanPcs).toBe(40);

    // 20g slabs (Latkan 20g Regular + Premium + Mixed 20gm Latkan): 1->6, 3->12, 6->18 (exact poster 2)
    const l2 = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Latkan 20g (Regular)', qtyOuters: 2 },
    ]);
    expect(l2.latkan20gFreePcs).toBe(6);

    const l3Combo = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Latkan 20g (Regular)', qtyOuters: 1 },
      { productName: 'Latkan 20g (Premium)', qtyOuters: 1 },
      { productName: 'Mixed 20gm Latkan', qtyOuters: 1 },
    ]);
    expect(l3Combo.latkan20gOuters).toBe(3);
    expect(l3Combo.totalFreeLatkanPcs).toBe(12);

    const l6 = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Mixed 20gm Latkan', qtyOuters: 6 },
    ]);
    expect(l6.totalFreeLatkanPcs).toBe(18);

    // Combined 115g + 20g in one retailer order + WhatsApp receipt inclusion
    const both = calculateSankrantiOffer('retailer', '2026-12-24', [
      { productName: 'Zipper 115g', qtyOuters: 2 },
      { productName: 'Latkan 20g (Premium)', qtyOuters: 3 },
    ]);
    expect(both.totalFreeLatkanPcs).toBe(30);
    expect(both.summaryLabel).toContain('+30 FREE Latkan Pcs');

    const wa = buildShopkeeperWhatsAppReceipt({
      businessName: 'Ambika Kirana',
      tier: 'retailer',
      dateIST: '2026-12-24',
      items: [
        {
          productId: 1,
          productName: 'Zipper 115g',
          fragrance: 'Lavender + Lavender Gold',
          qtyOuters: 2,
          appliedRate: 840,
          schemeApplied: '1 Outer = 24+4',
          lineTotal: 1680,
        },
      ],
      totalAmount: 1680,
    });
    expect(wa).toContain('+18 FREE Latkan Pcs');

    // Out-of-window dates & non-retailer tiers yield 0 free pieces
    expect(
      calculateSankrantiOffer('retailer', '2026-12-05', [{ productName: 'Zipper 115g', qtyOuters: 4 }])
        .totalFreeLatkanPcs
    ).toBe(0);
    expect(
      calculateSankrantiOffer('retailer', '2027-01-15', [{ productName: 'Zipper 115g', qtyOuters: 4 }])
        .totalFreeLatkanPcs
    ).toBe(0);
    expect(
      calculateSankrantiOffer('wholesaler', '2026-12-24', [{ productName: 'Zipper 115g', qtyOuters: 4 }])
        .totalFreeLatkanPcs
    ).toBe(0);

    // Custom / Per Dozen / Box SKUs must NEVER receive Sankranti free pcs
    expect(
      calculateSankrantiOffer('retailer', '2026-12-24', [
        { productName: 'Mixed 20 gm Latkan per dozen', qtyOuters: 6 },
        { productName: 'Mixed 115 gm Zippers Per Dozen', qtyOuters: 4 },
        { productName: 'Mixed 20gm Box', qtyOuters: 6 },
      ]).totalFreeLatkanPcs
    ).toBe(0);

    // Super Admin Master Toggle OFF disables free Latkan Pcs globally while rates stay standard
    const offOffer = calculateSankrantiOffer(
      'retailer',
      '2026-12-24',
      [
        { productName: 'Zipper 115g', qtyOuters: 4 },
        { productName: 'Latkan 20g (Regular)', qtyOuters: 6 },
      ],
      false
    );
    expect(offOffer.isActiveDate).toBe(false);
    expect(offOffer.totalFreeLatkanPcs).toBe(0);
    expect(offOffer.summaryLabel).toBe('');
    const waOff = buildShopkeeperWhatsAppReceipt({
      businessName: 'Ambika Kirana',
      tier: 'retailer',
      dateIST: '2026-12-24',
      items: [
        {
          productId: 1,
          productName: 'Zipper 115g',
          fragrance: 'Lavender + Lavender Gold',
          qtyOuters: 2,
          appliedRate: 840,
          schemeApplied: '1 Outer = 24+4',
          lineTotal: 1680,
        },
      ],
      totalAmount: 1680,
      sankrantiEnabled: false,
    });
    expect(waOff).not.toContain('FREE Latkan');
  });

  it('selects highest-accuracy valid GPS sample and builds direct navigation URLs', () => {
    expect(
      selectBestGpsSample([
        { lat: 0, lng: 0, accuracyMeters: 5 },
        { lat: 19.876, lng: 75.343, accuracyMeters: 420 },
        { lat: 19.8765, lng: 75.3432, accuracyMeters: 11 },
        { lat: 19.8762, lng: 75.3431, accuracyMeters: 45 },
      ])
    ).toEqual({ lat: 19.8765, lng: 75.3432, accuracyMeters: 11 });

    expect(selectBestGpsSample([{ lat: 0, lng: 0, accuracyMeters: 10 }])).toBeNull();
    expect(classifyGpsQuality(12)).toEqual({ level: 'good', label: '±12m Good' });
    expect(classifyGpsQuality(48)).toEqual({ level: 'fair', label: '±48m Fair' });
    expect(classifyGpsQuality(310)).toEqual({ level: 'weak', label: '±310m Weak' });
    expect(buildGoogleMapsNavUrl(19.8765, 75.3432)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=19.8765,75.3432'
    );
  });

  it('resolves Today / 3 Days / 7 Days / Month / Custom date ranges and calculates route KM', () => {
    expect(resolveDateRange('today', '2026-12-24')).toEqual({
      dateFrom: '2026-12-24',
      dateTo: '2026-12-24',
      label: 'Today (2026-12-24)',
    });
    expect(resolveDateRange('3_days', '2026-12-24').dateFrom).toBe('2026-12-22');
    expect(resolveDateRange('7_days', '2026-12-24').dateFrom).toBe('2026-12-18');
    expect(resolveDateRange('month', '2026-12-24', '2026-12')).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-24',
      label: '2026-12 (2026-12-01 to 2026-12-24)',
    });
    expect(resolveDateRange('custom', '2026-12-24', undefined, '2026-12-15', '2026-12-10')).toEqual({
      dateFrom: '2026-12-10',
      dateTo: '2026-12-15',
      label: '2026-12-10 to 2026-12-15',
    });

    const km = computeRepDailyKm([
      { lat: 19.876, lng: 75.343, source: 'checkin', ts: 1000 },
      { lat: 19.87605, lng: 75.34305, source: 'heartbeat', ts: 2000 }, // <30m jitter skipped
      { lat: 19.900, lng: 75.343, source: 'order', ts: 3000 },
    ]);
    expect(km).toBeGreaterThan(2);
    expect(km).toBeLessThan(3);
  });

  it('computes reverse 5% CGST+SGST inclusive totals and B2C/B2B segments consistently', () => {
    const t100 = calculateInvoiceTotals(
      [{ itemName: 'Test Item', fragrance: 'Standard', qty: 1, rate: 100, gstPct: 5 }],
      0,
      0,
      'CGST_SGST_INCLUSIVE'
    );
    expect(t100.taxableAmount).toBe(95.24);
    expect(t100.cgstAmount).toBe(2.38);
    expect(t100.sgstAmount).toBe(2.38);
    expect(t100.igstAmount).toBe(0);
    expect(t100.grandTotal).toBe(100);

    const t180 = calculateInvoiceTotals(
      [{ itemName: 'Mixed 20gm Latkan', fragrance: 'Mixed Assorted', qty: 1, rate: 180, gstPct: 5 }],
      0,
      0,
      'CGST_SGST_INCLUSIVE'
    );
    expect(t180.taxableAmount).toBe(171.43);
    expect(t180.cgstAmount).toBe(4.29);
    expect(t180.sgstAmount).toBe(4.28);
    expect(t180.grandTotal).toBe(180);

    expect(getAccountSegment('retailer')).toBe('B2C');
    expect(getAccountSegment('wholesaler')).toBe('B2B');
    expect(getAccountSegment('distributor')).toBe('B2B');
  });

  it('transliterates shop names, zones, SKUs, and delivery statuses into Marathi Devanagari offline', () => {
    expect(toMarathiText('Balaji Super Market', true)).toContain('बालाजी सुपर मार्केट');
    expect(toMarathiText('Warad Kirana (Phulambri)', true)).toContain('वरद किराणा');
    expect(toMarathiText('Warad Kirana (Phulambri)', true)).toContain('फुलंब्री');
    expect(toMarathiText('Mixed 20gm Latkan', true)).toBe('मिक्स २० ग्रॅम लटकन');
    expect(toMarathiText('Zipper 100g', true)).toBe('झिपर १०० ग्रॅम');
    expect(toMarathiText('Zipper 120g', true)).toBe('झिपर १२० ग्रॅम');
    expect(calculateUniformMarginRates(1080)).toEqual({
      retailer: 1080,
      wholesaler: 955.8,
      distributor: 907.2,
    });
    expect(translateDeliveryStatusMr('Delivered', true)).toBe('डिलिव्हर झाले');
    expect(translateDeliveryStatusMr('Cancelled', true)).toBe('रद्द');
    expect(toMarathiText('Balaji Kirana', false)).toBe('Balaji Kirana');
  });
});
