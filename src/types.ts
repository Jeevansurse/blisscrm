export type UserRole =
  | 'superadmin'
  | 'admin'
  | 'owner'
  | 'marketing_coordinator'
  | 'marketing_manager'
  | 'marketing_manager_2'
  | 'sales_manager'
  | 'sales_rep'
  | 'production'
  | 'dispatch'
  | 'delivery'
  | 'accountant';

export type DocType = 'TAX_INVOICE' | 'ESTIMATE' | 'CHALLAN' | 'CREDIT_NOTE';
export type TaxMode = 'CGST_SGST_INCLUSIVE' | 'IGST_INCLUSIVE' | 'CGST_SGST' | 'IGST' | 'NONE';

export type CustomerTier = 'retailer' | 'wholesaler' | 'distributor';
export type VisitOutcome = 'Order Booked' | 'No Order' | 'Shop Closed' | 'Follow-up Needed';
export type LeadStage =
  | 'New Lead'
  | 'Contacted'
  | 'Sample Sent'
  | 'Negotiation'
  | 'Converted'
  | 'Lost';

export interface UserProfile {
  id: string;
  uid: string | null;
  email: string | null;
  fullName: string;
  phone: string;
  role: UserRole;
  assignedZone: string | null;
  avatarUrl?: string | null;
  isActive: boolean;
}

export interface Product {
  id: number;
  category: string;
  productName: string;
  weightLabel: string;
  stickCount: string | null;
  fragrances: string[];
  mrp: string;
  schemeLabel: string | null;
  outerPaidQty: number;
  outerFreeQty: number;
  minStockOuters: number;
  isActive: boolean;
}

export interface ProductPrice {
  id: number;
  productId: number;
  tier: CustomerTier;
  priceWithScheme: string;
  priceWithoutScheme: string | null;
  notes: string | null;
}

export interface Account {
  id: string;
  businessName: string;
  contactPerson: string | null;
  phone: string;
  accountType: CustomerTier;
  segment?: 'B2C' | 'B2B';
  zone: string;
  address: string | null;
  gstin?: string;
  potentialTier: string | null;
  creditLimit?: number | null;
  creditDays?: number;
  latitude: number | null;
  longitude: number | null;
  locationSource?: string | null;
  isRepeatCustomer: boolean;
  isActive?: boolean;
  bookedOrderCount?: number;
  lastDeliveredDate?: string | null;
  daysSinceLastDelivery?: number | null;
  reorderDue?: boolean;
  createdBy?: string | null;
  createdAt: string;
}

export interface OrderItem {
  id: number;
  orderId: string;
  productId: number;
  productName?: string;
  fragrance: string;
  qtyOuters: number;
  appliedRate: string;
  schemeApplied: string | null;
  lineTotal: string;
}

export interface OrderRecord {
  id: string;
  orderDate: string;
  salesRepId: string;
  accountId: string;
  visitOutcome: VisitOutcome;
  isRepeatOrder: boolean;
  totalAmount: string;
  originalTotalAmount?: string;
  paymentMode: string;
  dispatchStatus: 'Pending' | 'Dispatched' | 'Delivered' | 'Rescheduled' | 'Cancelled';
  approvalStatus?: 'Pending Approval' | 'Approved';
  approvedBy?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  checkinLat: number | null;
  checkinLng: number | null;
  geoDistanceMeters?: number | null;
  geoMismatch?: boolean;
  photoUrl: string | null;
  remarks: string | null;
  rateChangeReason?: string | null;
  dispatchReason?: string | null;
  rescheduledDate?: string | null;
  collectedAmount?: number;
  collectedMode?: string | null;
  paymentVerificationStatus?: string | null;
  invoiceNumber?: string | null;
  customerAskedGstBill?: boolean | null;
  billGivenAtDelivery?: boolean | null;
  deliveryTripId?: string | null;
  returnedQtyOuters?: number;
  deliveryReturnReason?: string | null;
  applySankrantiOffer?: boolean | null;
  createdAt: string;
  accountName: string;
  accountContactPerson: string | null;
  accountZone: string;
  accountAddress: string | null;
  accountType: CustomerTier;
  accountPhone: string;
  accountLat: number | null;
  accountLng: number | null;
  repName: string;
  items: OrderItem[];
}

export interface Lead {
  id: string;
  businessName: string;
  contactPerson: string | null;
  phone: string;
  cityZone: string;
  leadType: CustomerTier | string;
  optInSource?: string;
  source: string;
  stage: LeadStage;
  nextFollowupDate: string | null;
  competitorNotes: string | null;
  createdAt: string;
}

export interface B2BAccountApplication {
  id: string;
  businessName: string;
  contactPerson: string | null;
  phone: string;
  requestedTier: 'wholesaler' | 'distributor';
  segment: 'B2B' | 'B2C';
  zone: string;
  address: string | null;
  gstin: string | null;
  potentialTier: string | null;
  latitude: number | null;
  longitude: number | null;
  remarks: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedBy: string;
  requestedByName: string;
  reviewedByName: string | null;
  reviewNotes: string | null;
  createdAccountId: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface RepLocationPing {
  id: number;
  userId: string;
  repName: string;
  pingDate: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  source: string;
  note?: string | null;
  createdAt: string;
}

export interface LeadSample {
  id: number;
  sampleDate: string;
  leadId: string;
  leadName: string;
  leadZone: string;
  productId: number;
  productName: string;
  fragrance: string;
  sampleQty: number;
  unitLabel: string;
  notes: string | null;
  loggedBy: string | null;
  loggedByName: string;
  createdAt: string;
}

export interface SampleProduct {
  id: number;
  productName: string;
  weightLabel: string;
  fragrances: string[];
  isActive: boolean;
}

export interface ShopSample {
  id: number;
  sampleDate: string;
  salesRepId: string;
  repName: string;
  accountId: string;
  accountName: string;
  accountZone: string;
  accountType: CustomerTier;
  accountPhone: string;
  sampleProductId?: number | null;
  productName: string;
  fragrance: string;
  qtyPieces: number;
  checkinLat: number | null;
  checkinLng: number | null;
  notes: string | null;
  loggedBy: string | null;
  loggedByName: string;
  createdAt: string;
}

export interface CompetitorSurvey {
  id: number;
  zone: string;
  competitorBrand: string;
  packSize: string;
  price: string;
  scheme: string | null;
  notes: string | null;
  createdAt: string;
}

export interface DailyBeat {
  id: number;
  beatDate: string;
  salesRepId: string;
  repName: string;
  repPhone: string;
  zoneName: string;
  targetVisits: number;
  targetConversions: number;
  targetNewShops: number;
  targetRevenue?: number;
  reportingCheckinAt: string | null;
  reportingLat: number | null;
  reportingLng: number | null;
  firstOutletCheckinAt: string | null;
  firstOutletPhotoUrl: string | null;
  status: string;
  assignedByName?: string | null;
  assignedAt?: string | null;
}

export interface OrderAuditLog {
  id: number;
  orderId: string;
  orderDate: string;
  accountName: string;
  bookedByName: string;
  actionType: string;
  beforeTotal: number;
  afterTotal: number;
  beforeSummary: string | null;
  afterSummary: string | null;
  reason: string | null;
  actedByName: string;
  actedByRole: string;
  createdAt: string;
}

export interface StockSummaryItem {
  productId: number;
  productName: string;
  category: string;
  weightLabel: string;
  minStockOuters: number;
  inProduction: number;
  reserved: number;
  dispatched: number;
  sampleIssued: number;
  physicalStock: number;
  availableStock: number;
  isLowStock: boolean;
}

export interface InventoryLedgerEntry {
  id: number;
  productId: number;
  productName: string;
  fragrance: string;
  movementType: 'IN_PRODUCTION' | 'RESERVED_ORDER' | 'OUT_DISPATCH' | 'SAMPLE_ISSUED';
  qtyOuters: number;
  referenceNote: string | null;
  createdAt: string;
}

export interface RawMaterial {
  id: number;
  materialName: string;
  unit: string;
  currentStock: string;
  minReorderLevel: string;
}

export interface ProductionBatch {
  id: number;
  batchDate: string;
  productId: number;
  productName: string;
  fragrance: string;
  outersProduced: number;
  wastageQty: string | null;
  wastageNotes: string | null;
  rawMaterialConsumed: string | null;
  loggedByName: string;
  createdAt: string;
}

export interface DeliveryTrip {
  id: string;
  tripDate: string;
  tripCode: string;
  zoneName: string;
  driverId: string | null;
  driverName: string;
  vehicleNo: string | null;
  status: 'Open' | 'Dispatched' | 'Submitted' | 'Handed Over';
  expectedCash: number;
  actualCashHanded: number | null;
  handoverNotes: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface FieldFeedback {
  id: string;
  feedbackDate: string;
  submittedBy: string;
  submittedByName: string;
  submittedByRole: UserRole | string;
  submittedByAvatarUrl?: string | null;
  accountId: string | null;
  accountName: string | null;
  zoneName: string | null;
  category: string;
  otherSpecify: string | null;
  reviewText: string;
  photoUrls: string[];
  createdAt: string;
}

export interface RepBeatShop {
  id: number;
  beatDate: string;
  salesRepId: string;
  repName: string;
  sortOrder: number;
  shopName: string;
  phone: string | null;
  zoneName: string | null;
  accountTier: string | null;
  notes: string | null;
  matchedAccountId: string | null;
  createdAt: string;
}

export interface BootstrapPayload {
  currentUser: UserProfile;
  dateIST: string;
  sankrantiOfferEnabled?: boolean;
  accountsTotalCount?: number;
  users: UserProfile[];
  products: Product[];
  sampleProducts?: SampleProduct[];
  prices: ProductPrice[];
  accounts: Account[];
  b2bApplications?: B2BAccountApplication[];
  deliveryTrips?: DeliveryTrip[];
  fieldFeedbacks?: FieldFeedback[];
  repBeatShops?: RepBeatShop[];
  orders: OrderRecord[];
  pendingDispatchOrders: OrderRecord[];
  deliveryOrders: OrderRecord[];
  deliveryBacklogCount?: number;
  leads: Lead[];
  leadSamples?: LeadSample[];
  shopSamples?: ShopSample[];
  competitorSurveys: CompetitorSurvey[];
  dailyBeats: DailyBeat[];
  orderAuditLogs?: OrderAuditLog[];
  repLocations?: RepLocationPing[];
  stockSummary: StockSummaryItem[];
  inventoryLedger: InventoryLedgerEntry[];
  rawMaterials: RawMaterial[];
  productionBatches: ProductionBatch[];
}

export interface CartItem {
  productId: number;
  productName: string;
  fragrance: string;
  qtyOuters: number;
  appliedRate: number;
  schemeApplied: string;
  lineTotal: number;
}

export interface BillingSettings {
  companyName: string;
  gstin: string;
  address: string;
  phone: string;
  stateName: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  invoicePrefix: string;
  b2cInvoicePrefix?: string;
  b2bInvoicePrefix?: string;
  estimatePrefix: string;
  challanPrefix: string;
  creditNotePrefix?: string;
  defaultHsn: string;
  defaultGstPct: number;
  nextInvoiceSeq: number;
  nextB2cInvoiceSeq?: number;
  nextB2bInvoiceSeq?: number;
  b2cB2bSeriesStartDate?: string;
  nextEstimateSeq: number;
  nextChallanSeq: number;
  nextCreditNoteSeq?: number;
  sankrantiOfferEnabled?: boolean;
}

export interface InvoiceItemRecord {
  id: number;
  invoiceId: string;
  productId: number | null;
  itemName: string;
  hsnCode: string;
  fragrance: string;
  qty: number;
  unitLabel: string;
  rate: number;
  schemeApplied: string | null;
  gstPct: number;
  taxableValue: number;
  taxAmount: number;
  lineTotal: number;
}

export interface InvoiceRecord {
  id: string;
  docType: DocType;
  docNumber: string;
  docDate: string;
  dueDate: string | null;
  orderId: string | null;
  originalInvoiceId?: string | null;
  orderRef?: string | null;
  accountId: string;
  partyName: string;
  partyGstin: string;
  supplierGstin?: string | null;
  buyerStateCode?: string | null;
  partyPhone: string;
  partyAddress: string;
  partyZone: string;
  partyTier: string;
  segment?: 'B2C' | 'B2B';
  paymentChannel?: 'Cash' | 'Online' | 'Cheque' | 'Mixed' | 'Unpaid';
  paidAmount?: number;
  customerAskedGstBill?: boolean | null;
  billGivenAtDelivery?: boolean | null;
  bookedByName?: string | null;
  taxMode: TaxMode;
  subtotal: number;
  discountAmount: number;
  freightCharge: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  grandTotal: number;
  status: 'Issued' | 'Converted' | 'Cancelled';
  reason?: string | null;
  notes: string | null;
  createdByName: string;
  createdAt: string;
  items: InvoiceItemRecord[];
}

export interface PartyPaymentRecord {
  id: number;
  paymentDate: string;
  accountId: string;
  partyName: string;
  partyZone: string;
  invoiceId: string | null;
  orderId: string | null;
  orderDate?: string | null;
  orderTotalAmount?: number | null;
  orderItemsSummary?: string | null;
  entryType: 'PAYMENT' | 'CREDIT_NOTE' | 'OPENING_DUE';
  paymentMode: 'Cash' | 'UPI' | 'NEFT/IMPS' | 'Cheque' | 'Credit Note' | 'Adjustment';
  amount: number;
  referenceNo: string | null;
  proofUrl?: string | null;
  notes: string | null;
  verificationStatus: 'Verified' | 'Pending Verification' | 'Rejected';
  collectedByName: string;
  verifiedByName: string | null;
  createdAt: string;
}

export interface PartyLedgerRow {
  accountId: string;
  businessName: string;
  phone: string;
  zone: string;
  accountType: CustomerTier;
  gstin: string;
  creditLimit: number | null;
  creditDays: number;
  taxInvoiced: number;
  openingDue: number;
  paidVerified: number;
  pendingVerification: number;
  creditNotes: number;
  balanceDue: number;
  lastInvoiceDate: string | null;
  isOverdue: boolean;
  overCreditLimit: boolean;
}

export interface BillableOrderSummary {
  orderId: string;
  orderDate: string;
  accountId: string;
  accountName: string;
  accountZone: string;
  accountType: CustomerTier;
  repName: string;
  dispatchStatus: string;
  approvalStatus?: 'Pending Approval' | 'Approved';
  approvedByName?: string | null;
  approvedAt?: string | null;
  remarks?: string | null;
  rateChangeReason?: string | null;
  originalTotalAmount?: number;
  totalAmount: number;
  collectedAmount?: number;
  hasTaxInvoice: boolean;
  customerAskedGstBill?: boolean | null;
  billGivenAtDelivery?: boolean | null;
  applySankrantiOffer?: boolean | null;
  items: Array<{
    productId: number;
    productName: string;
    fragrance: string;
    qtyOuters: number;
    appliedRate: number;
    schemeApplied: string | null;
    lineTotal: number;
  }>;
}

export interface AccountingOverviewPayload {
  dateIST: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  settings: BillingSettings;
  invoices: InvoiceRecord[];
  payments: PartyPaymentRecord[];
  partyLedgers: PartyLedgerRow[];
  billableOrders: BillableOrderSummary[];
}

export interface RangeDailyAttendanceRow {
  date: string;
  repId: string;
  repName: string;
  zoneName: string;
  isPresent: boolean;
  attendanceNote?: string;
  firstLoginAt: string | null;
  lastActiveAt?: string | null;
  activeMinutes?: number;
  reportingCheckinAt: string | null;
  firstOutletCheckinAt: string | null;
  firstOutletPhotoUrl: string | null;
  closingAt: string | null;
  workingMinutes: number;
  clicksAfterFirstPhoto: number;
  visits: number;
  bookedOrders: number;
  newCounterOrders: number;
  oldCounterOrders: number;
  newShopsAdded: number;
  retailersAdded: number;
  wholesalersAdded: number;
  samplesCount: number;
  samplePieces: number;
  distanceKm: number;
  targetRevenue: number;
  achievedRevenue: number;
}

export interface RangeStaffAttendanceRow {
  date: string;
  userId: string;
  staffName: string;
  roleLabel: string;
  isPresent: boolean;
  statusLabel: string;
  firstLoginAt: string | null;
  lastActiveAt: string | null;
  activeMinutes: number;
  actionsCount: number;
  actionSummary: string;
}

export interface RangeStaffSummaryRow {
  userId: string;
  staffName: string;
  role: string;
  roleLabel: string;
  daysPresent: number;
  daysLoggedInOnly: number;
  totalActiveMinutes: number;
  totalActions: number;
}

export interface RangeRepSummaryRow {
  repId: string;
  repName: string;
  zone: string;
  daysPresent: number;
  visits: number;
  bookedOrders: number;
  newCounterOrders: number;
  oldCounterOrders: number;
  newShopsAdded: number;
  retailersAdded: number;
  wholesalersAdded: number;
  samplesCount: number;
  samplePieces: number;
  clicksAfterFirstPhoto: number;
  totalKm: number;
  targetRevenue: number;
  achievedRevenue: number;
}

export interface RangeReportPayload {
  dateFrom: string;
  dateTo: string;
  totals: {
    visits: number;
    bookedOrders: number;
    newShopsAdded: number;
    revenue: number;
    samplesCount: number;
    samplePieces: number;
    totalKm: number;
  };
  repSummary: RangeRepSummaryRow[];
  officeDeskSummary?: Array<{
    userId: string;
    staffName: string;
    roleLabel: string;
    visits: number;
    bookedOrders: number;
    achievedRevenue: number;
  }>;
  dailyRows: RangeDailyAttendanceRow[];
  staffSummary?: RangeStaffSummaryRow[];
  staffAttendance?: RangeStaffAttendanceRow[];
  zoneSummary: Array<{
    zone: string;
    visits: number;
    orders: number;
    newShops: number;
    revenue: number;
  }>;
  orderRows: Array<{
    orderId: string;
    orderDate: string;
    createdAt: string;
    repId: string;
    repName: string;
    accountName: string;
    accountType: string;
    zone: string;
    visitOutcome: string;
    isRepeatOrder: boolean;
    outers: number;
    itemsSummary: string;
    totalAmount: number;
    dispatchStatus: string;
    remarks: string | null;
  }>;
}
