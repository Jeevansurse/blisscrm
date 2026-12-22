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
import {
  amountInWordsINR,
  buildEODWhatsAppReport,
  buildRepDailyReports,
  buildShopkeeperWhatsAppReceipt,
  formatINR,
} from '../src/utils/istDate';
import { isValidNumericDraft } from '../src/components/NumInput';
import { buildInvoicePrintHtml } from '../src/utils/printInvoice';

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

  it('generates standalone A4 FMCG print HTML with A I Enterprises details and Ex-GST badge', () => {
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
    expect(html).toContain('BILL OF SUPPLY (NON-GST)');
    expect(html).toContain('CUSTOMER COPY');
    expect(html).toContain('OFFICE COPY');
    expect(html).toContain('CUT HERE');
    expect(html).toContain('INV-0004');
    expect(html).toContain('REF-1612-7E69');
    expect(html).toContain('Mr. Nagori Saiffuddin');
    expect(html).toContain('7 Outers');
    expect(html).toContain('Rupees One Thousand Two Hundred Sixty Only');
    expect(html).toContain('For A I Enterprises');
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
});
