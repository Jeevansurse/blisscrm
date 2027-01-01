import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileSpreadsheet,
  Lock,
  MapPin,
  MessageSquarePlus,
  Minus,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Account,
  B2BAccountApplication,
  BootstrapPayload,
  CartItem,
  CustomerTier,
  UserRole,
  VisitOutcome,
} from '../types';
import { NumInput } from './NumInput';
import { PaginationBar } from './PaginationBar';
import { compressStorefrontPhoto } from '../utils/imageCompress';
import {
  buildShopkeeperWhatsAppReceipt,
  formatINR,
  formatTimeIST,
} from '../utils/istDate';
import {
  calculateSankrantiOffer,
  classifyGpsQuality,
  evaluateWholesalerMoq,
  isMarketingManagerRole,
  isSankrantiOfferActive,
  isSinglePieceSampleProduct,
  resolveOrderSankrantiEnabled,
} from '../utils/crmLogic';
import { acquireAccurateGps } from '../utils/gps';
import { useOnlineStatus } from '../hooks/usePWA';

interface FieldSalesViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onSubmitOrder: (payload: any) => Promise<void>;
  onCreateAccount: (
    payload: any
  ) => Promise<Account | { pendingApproval: true; application: B2BAccountApplication }>;
  onBeatCheckin: (payload: any) => Promise<void>;
  onLogShopSample: (payload: any) => Promise<void>;
  onSubmitFieldFeedback?: (payload: any) => Promise<any>;
  onToggleSankrantiOffer?: (enabled: boolean) => Promise<void>;
  onSearchAccounts?: (q: string) => Promise<Account[]>;
  onResolveMapCoords?: (input: string) => Promise<{ latitude: number; longitude: number; source: string }>;
}

const OUTCOMES: VisitOutcome[] = [
  'Order Booked',
  'No Order',
  'Shop Closed',
  'Follow-up Needed',
];

const FEEDBACK_CATEGORIES = [
  'Packing Related',
  'Product Related',
  'Competitor Related',
  'Dispatch Related',
  'Delivery Related',
  'Scheme Related',
  'Pricing / Margin / Counter Rate',
  'Payment / Credit / Udhar',
  'Stock Shortage / Fast-Moving SKU',
  'Fragrance / Quality Complaint',
  'Other',
] as const;

export const FieldSalesView: React.FC<FieldSalesViewProps> = ({
  data,
  activeRole,
  actualRole,
  onSubmitOrder,
  onCreateAccount,
  onBeatCheckin,
  onLogShopSample,
  onSubmitFieldFeedback,
  onToggleSankrantiOffer,
  onSearchAccounts,
  onResolveMapCoords,
}) => {
  const isOnline = useOnlineStatus();
  const isRepLocked = actualRole === 'sales_rep' || activeRole === 'sales_rep';
  const isMarketingManager = isMarketingManagerRole(activeRole);
  const canRemotePunch =
    activeRole === 'marketing_coordinator' ||
    activeRole === 'superadmin' ||
    isMarketingManager;
  const isReadOnlyFieldView =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';

  const salesReps = useMemo(
    () => data.users.filter((u) => u.role === 'sales_rep' && u.isActive),
    [data.users]
  );

  const [selectedRepId, setSelectedRepId] = useState<string>(() => {
    if (data.currentUser.role === 'sales_rep') return data.currentUser.id;
    if (
      activeRole === 'marketing_coordinator' ||
      activeRole === 'superadmin' ||
      isMarketingManagerRole(activeRole)
    ) {
      return data.currentUser.id;
    }
    return data.users.find((u) => u.role === 'sales_rep' && u.isActive)?.id || '';
  });
  const [logRepFilter, setLogRepFilter] = useState<string>('All');
  const [checkinPage, setCheckinPage] = useState(1);
  const [visitLogPage, setVisitLogPage] = useState(1);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [inspectPhoto, setInspectPhoto] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<string>('All');
  const [accountSearch, setAccountSearch] = useState<string>('');
  const [remoteAccounts, setRemoteAccounts] = useState<Account[]>([]);
  const cartStorageKey = `bliss_field_cart_v1_${data.currentUser.id}`;
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(cartStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.accountId && data.accounts.some((a) => a.id === parsed.accountId)) {
          return parsed.accountId;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return data.accounts[0]?.id || '';
  });

  const [outcome, setOutcome] = useState<VisitOutcome>('Order Booked');
  const [orderChannel, setOrderChannel] = useState<'Field Visit' | 'Phone Call' | 'Digital / Office'>(
    () =>
      activeRole === 'marketing_coordinator' ||
      activeRole === 'superadmin' ||
      isMarketingManagerRole(activeRole)
        ? 'Digital / Office'
        : 'Field Visit'
  );
  useEffect(() => {
    setOrderChannel(canRemotePunch ? 'Digital / Office' : 'Field Visit');
  }, [canRemotePunch]);
  const [isRepeatOrder, setIsRepeatOrder] = useState<boolean>(false);
  const [remarks, setRemarks] = useState<string>('');
  const [gps, setGps] = useState<{
    lat: number | null;
    lng: number | null;
    accuracyMeters?: number | null;
    status: string;
  }>({
    lat: null,
    lng: null,
    accuracyMeters: null,
    status: 'Requesting GPS...',
  });

  // Compressed storefront photo state
  const [visitPhoto, setVisitPhoto] = useState<{
    dataUrl: string;
    originalKB: number;
    compressedKB: number;
  } | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  // First outlet 9:30 AM check-in photo state
  const [firstOutletModal, setFirstOutletModal] = useState(false);
  const [firstOutletPhoto, setFirstOutletPhoto] = useState<{
    dataUrl: string;
    originalKB: number;
    compressedKB: number;
  } | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);

  const activeProducts = useMemo(
    () => data.products.filter((p) => p.isActive),
    [data.products]
  );

  const singlePieceProducts = useMemo(
    () =>
      data.sampleProducts !== undefined
        ? data.sampleProducts.filter((sp) => sp.isActive)
        : activeProducts.filter(isSinglePieceSampleProduct),
    [data.sampleProducts, activeProducts]
  );

  const [isSampleGiven, setIsSampleGiven] = useState<boolean>(false);
  const [sampleProductId, setSampleProductId] = useState<number>(
    singlePieceProducts[0]?.id || activeProducts[0]?.id || 1
  );
  const [sampleFragrance, setSampleFragrance] = useState<string>(
    singlePieceProducts[0]?.fragrances?.[0] || ''
  );
  const [sampleQty, setSampleQty] = useState<number>(1);
  const [sampleNotes, setSampleNotes] = useState<string>('');
  const [sampleItems, setSampleItems] = useState<
    Array<{ productId: number; productName: string; fragrance: string; qtyPieces: number }>
  >([]);
  const [sampleSubmitting, setSampleSubmitting] = useState<boolean>(false);

  // Order cart
  const [selProductId, setSelProductId] = useState<number>(
    activeProducts[0]?.id || data.products[0]?.id || 1
  );
  const [selFragrance, setSelFragrance] = useState<string>(
    activeProducts[0]?.fragrances?.[0] || data.products[0]?.fragrances?.[0] || ''
  );
  const [selQty, setSelQty] = useState<number>(1);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = sessionStorage.getItem(cartStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.cart)) return parsed.cart as CartItem[];
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  // Double-submit prevention + idempotency key
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    whatsappText?: string;
    phone?: string;
  } | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Add new shop modal
  const [showAddShop, setShowAddShop] = useState(false);
  const [newShop, setNewShop] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    accountType: (activeRole === 'marketing_manager' ? 'wholesaler' : 'retailer') as CustomerTier,
    zone: '',
    address: '',
    gstin: '',
    potentialTier: 'High',
    remarks: '',
    mapInput: '',
  });
  const [addingShop, setAddingShop] = useState(false);
  const [skipRemoteShopGps, setSkipRemoteShopGps] = useState(true);
  const [resolvingMapPin, setResolvingMapPin] = useState(false);
  const [resolvedMapPin, setResolvedMapPin] = useState<{ lat: number; lng: number; source: string } | null>(null);

  // Private daily market visit feedback (visible strictly to Chairman & Super Admin)
  const canSubmitFieldFeedback =
    !isReadOnlyFieldView &&
    Boolean(onSubmitFieldFeedback) &&
    ['sales_rep', 'marketing_manager', 'marketing_manager_2', 'superadmin', 'marketing_coordinator'].includes(
      activeRole
    );
  const [fbCategory, setFbCategory] = useState<string>('Product Related');
  const [fbOtherSpecify, setFbOtherSpecify] = useState<string>('');
  const [fbReviewText, setFbReviewText] = useState<string>('');
  const [fbAccountId, setFbAccountId] = useState<string>('');
  const [fbZone, setFbZone] = useState<string>('');
  const [fbPhotos, setFbPhotos] = useState<Array<{ dataUrl: string; compressedKB: number }>>([]);
  const [fbCompressing, setFbCompressing] = useState<boolean>(false);
  const [fbSubmitting, setFbSubmitting] = useState<boolean>(false);
  const [fbBanner, setFbBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [fbSubmittedCountToday, setFbSubmittedCountToday] = useState<number>(0);

  const assignedBeatShopsToday = useMemo(() => {
    const targetRep = isRepLocked ? data.currentUser.id : selectedRepId;
    return (data.repBeatShops || []).filter((s) => s.salesRepId === targetRep);
  }, [data.repBeatShops, isRepLocked, data.currentUser.id, selectedRepId]);

  useEffect(() => {
    if (data.currentUser.role === 'sales_rep') {
      setSelectedRepId(data.currentUser.id);
      return;
    }
    if (canRemotePunch && selectedRepId === data.currentUser.id) {
      return;
    }
    if (!selectedRepId || !salesReps.some((r) => r.id === selectedRepId)) {
      setSelectedRepId(canRemotePunch ? data.currentUser.id : salesReps[0]?.id || '');
    }
  }, [salesReps, selectedRepId, canRemotePunch, data.currentUser.id, data.currentUser.role]);

  useEffect(() => {
    if (!selectedAccountId && data.accounts[0]) {
      setSelectedAccountId(data.accounts[0].id);
    }
  }, [data.accounts, selectedAccountId]);

  useEffect(() => {
    if (activeProducts.length > 0 && !activeProducts.some((p) => p.id === selProductId)) {
      setSelProductId(activeProducts[0].id);
      setSelFragrance(activeProducts[0].fragrances?.[0] || '');
    }
  }, [activeProducts, selProductId]);

  const acquireFreshGPS = async (): Promise<{
    lat: number;
    lng: number;
    accuracyMeters: number;
  }> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGps({ lat: null, lng: null, accuracyMeters: null, status: 'GPS unavailable' });
      throw new Error('GPS location is not supported on this browser/device.');
    }
    setGps((prev) => ({ ...prev, status: 'Locking high-accuracy GPS...' }));
    try {
      const sample = await acquireAccurateGps({ targetAccuracyMeters: 25, maxWaitMs: 4500 });
      const qual = classifyGpsQuality(sample.accuracyMeters);
      setGps({
        lat: sample.lat,
        lng: sample.lng,
        accuracyMeters: sample.accuracyMeters,
        status: `GPS Locked (${qual.label})`,
      });
      return sample;
    } catch (err: any) {
      setGps({
        lat: null,
        lng: null,
        accuracyMeters: null,
        status: err?.message?.includes('blocked')
          ? 'Location permission off'
          : 'GPS signal unavailable',
      });
      throw err;
    }
  };

  const captureGPS = () => {
    acquireFreshGPS().catch(() => {
      // Status already updated in state
    });
  };

  useEffect(() => {
    captureGPS();
  }, []);

  useEffect(() => {
    const q = accountSearch.trim();
    if (!onSearchAccounts || q.length < 2) {
      setRemoteAccounts([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      onSearchAccounts(q)
        .then((rows) => {
          if (!cancelled) setRemoteAccounts(rows);
        })
        .catch(() => {
          if (!cancelled) setRemoteAccounts([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [accountSearch, onSearchAccounts]);

  const allKnownAccounts = useMemo(() => {
    const map = new Map<string, Account>();
    const accept = (a: Account) => {
      if (a.isActive === false) return false;
      if (isMarketingManager && a.accountType !== 'wholesaler' && a.accountType !== 'distributor') {
        return false;
      }
      return true;
    };
    data.accounts.forEach((a) => {
      if (accept(a)) map.set(a.id, a);
    });
    remoteAccounts.forEach((a) => {
      if (accept(a) && !map.has(a.id)) map.set(a.id, a);
    });
    return Array.from(map.values());
  }, [data.accounts, remoteAccounts, isMarketingManager]);

  const zones = useMemo(() => {
    const s = new Set<string>(['All']);
    allKnownAccounts.forEach((a) => s.add(a.zone));
    return Array.from(s);
  }, [allKnownAccounts]);

  const filteredAccounts = useMemo(() => {
    return allKnownAccounts.filter((a) => {
      if (zoneFilter !== 'All' && a.zone !== zoneFilter) return false;
      if (accountSearch.trim()) {
        const q = accountSearch.toLowerCase();
        return (
          a.businessName.toLowerCase().includes(q) ||
          a.zone.toLowerCase().includes(q) ||
          a.phone.includes(q)
        );
      }
      return true;
    });
  }, [allKnownAccounts, zoneFilter, accountSearch]);

  const activeAccount = useMemo(
    () => allKnownAccounts.find((a) => a.id === selectedAccountId) || allKnownAccounts[0],
    [allKnownAccounts, selectedAccountId]
  );
  const activeTier: CustomerTier = activeAccount?.accountType || 'retailer';

  // Auto-toggle repeat flag when selecting a known repeat customer
  useEffect(() => {
    if (activeAccount) {
      setIsRepeatOrder(Boolean(activeAccount.isRepeatCustomer));
    }
  }, [activeAccount?.id]);

  const prevTierRef = useRef<CustomerTier>(activeTier);
  // Clear cart only when user actively switches to a different party tier
  useEffect(() => {
    if (prevTierRef.current !== activeTier) {
      prevTierRef.current = activeTier;
      setCart([]);
    }
  }, [activeTier]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        cartStorageKey,
        JSON.stringify({ accountId: selectedAccountId, cart })
      );
    } catch {
      // Ignore storage errors
    }
  }, [cartStorageKey, selectedAccountId, cart]);

  const selectedProduct = useMemo(
    () => data.products.find((p) => p.id === selProductId) || data.products[0],
    [data.products, selProductId]
  );

  const getTierPriceRecord = (productId: number, tier: CustomerTier) => {
    return data.prices.find((pr) => pr.productId === productId && pr.tier === tier);
  };

  const getEffectiveRate = (productId: number, tier: CustomerTier) => {
    const rec = getTierPriceRecord(productId, tier);
    return rec ? Number(rec.priceWithScheme) : 0;
  };

  const getStockForProduct = (productId: number) =>
    data.stockSummary.find((s) => s.productId === productId);

  const wholesalerSubtotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + getEffectiveRate(item.productId, 'wholesaler') * item.qtyOuters,
        0
      ),
    [cart, data.prices]
  );

  const wholesalerMoq = useMemo(
    () =>
      evaluateWholesalerMoq(
        activeTier,
        activeAccount?.bookedOrderCount ?? (activeAccount?.isRepeatCustomer ? 1 : 0),
        wholesalerSubtotal
      ),
    [
      activeTier,
      activeAccount?.bookedOrderCount,
      activeAccount?.isRepeatCustomer,
      wholesalerSubtotal,
    ]
  );

  const effectiveCartTier: CustomerTier = wholesalerMoq.effectivePricingTier;

  const displayCart = useMemo(
    () =>
      cart.map((item) => {
        const rate = getEffectiveRate(item.productId, effectiveCartTier);
        return {
          ...item,
          appliedRate: rate,
          lineTotal: Math.round(rate * item.qtyOuters * 100) / 100,
        };
      }),
    [cart, effectiveCartTier, data.prices]
  );

  const handleAddToCart = () => {
    if (!selectedProduct) return;
    const rate = getEffectiveRate(selectedProduct.id, effectiveCartTier);
    const fragrance = selFragrance || selectedProduct.fragrances[0] || 'Standard';
    const qty = Math.max(1, Math.floor(selQty || 1));
    const schemeLabel = selectedProduct.schemeLabel || 'Standard';

    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (item) =>
          item.productId === selectedProduct.id &&
          item.fragrance === fragrance &&
          item.schemeApplied === schemeLabel
      );
      if (existingIdx >= 0) {
        return prev.map((item, idx) => {
          if (idx !== existingIdx) return item;
          const nextQty = item.qtyOuters + qty;
          return {
            ...item,
            qtyOuters: nextQty,
            lineTotal: item.appliedRate * nextQty,
          };
        });
      }
      return [
        ...prev,
        {
          productId: selectedProduct.id,
          productName: selectedProduct.productName,
          fragrance,
          qtyOuters: qty,
          appliedRate: rate,
          schemeApplied: schemeLabel,
          lineTotal: rate * qty,
        },
      ];
    });
    setSelQty(1);
  };

  const updateCartItemQty = (index: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, idx) => {
          if (idx !== index) return item;
          const nextQty = item.qtyOuters + delta;
          if (nextQty <= 0) return null;
          return { ...item, qtyOuters: nextQty, lineTotal: item.appliedRate * nextQty };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const cartTotal = useMemo(
    () => Math.round(displayCart.reduce((sum, i) => sum + i.lineTotal, 0) * 100) / 100,
    [displayCart]
  );

  const canControlOffers = actualRole === 'superadmin';
  const [perOrderOfferMode, setPerOrderOfferMode] = useState<'auto' | 'on' | 'off'>('auto');
  const [togglingGlobalOffer, setTogglingGlobalOffer] = useState(false);

  const globalSankrantiEnabled = data.sankrantiOfferEnabled !== false;
  const sankrantiEnabled =
    canControlOffers && perOrderOfferMode !== 'auto'
      ? perOrderOfferMode === 'on'
      : globalSankrantiEnabled;
  const sankrantiOffer = useMemo(
    () => calculateSankrantiOffer(activeTier, data.dateIST, displayCart, sankrantiEnabled),
    [activeTier, data.dateIST, displayCart, sankrantiEnabled]
  );

  const handleVisitPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const compressed = await compressStorefrontPhoto(file, 800, 0.7);
      setVisitPhoto(compressed);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not compress photo.' });
    } finally {
      setCompressingPhoto(false);
      e.target.value = '';
    }
  };

  const handleFirstOutletPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const compressed = await compressStorefrontPhoto(file, 800, 0.7);
      setFirstOutletPhoto(compressed);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not compress photo.' });
    } finally {
      setCompressingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !activeAccount || !selectedRepId) return;
    if (!isOnline) {
      setFeedback({
        type: 'error',
        message: 'You are currently offline. Reconnect to 4G/Wi-Fi to submit this order.',
      });
      return;
    }
    if (outcome === 'Order Booked' && cart.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Add at least one SKU to the order cart before submitting.',
      });
      return;
    }

    const mmSelfBeat = isMarketingManager
      ? data.dailyBeats.find((b) => b.salesRepId === data.currentUser.id && b.beatDate === data.dateIST)
      : null;
    const mmAttendanceOk =
      !isMarketingManagerRole(actualRole) ||
      Boolean(
        mmSelfBeat?.reportingCheckinAt &&
          mmSelfBeat?.firstOutletCheckinAt &&
          mmSelfBeat?.firstOutletPhotoUrl
      );
    if (!mmAttendanceOk) {
      setFeedback({
        type: 'error',
        message:
          'Morning Reporting Check-In and 1st Outlet Storefront Photo are compulsory before logging shop visits or orders.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const skipGpsForRemote =
        !isMarketingManager &&
        canRemotePunch &&
        (orderChannel === 'Digital / Office' || orderChannel === 'Phone Call');
      let submitLat: number | null = null;
      let submitLng: number | null = null;
      let submitAcc: number | null = null;
      if (!skipGpsForRemote) {
        if (isMarketingManager) {
          try {
            const fresh = await acquireFreshGPS();
            submitLat = fresh.lat;
            submitLng = fresh.lng;
            submitAcc = fresh.accuracyMeters;
          } catch {
            // Optional fallback if B2B office desktop browser blocks GPS
          }
        } else {
          const fresh = await acquireFreshGPS();
          submitLat = fresh.lat;
          submitLng = fresh.lng;
          submitAcc = fresh.accuracyMeters;
        }
      }

      await onSubmitOrder({
        idempotencyKey,
        orderDate: data.dateIST,
        salesRepId: selectedRepId,
        accountId: activeAccount.id,
        visitOutcome: outcome,
        orderChannel,
        isRepeatOrder,
        checkinLat: submitLat,
        checkinLng: submitLng,
        gpsAccuracyMeters: submitAcc,
        photoUrl: visitPhoto?.dataUrl || null,
        remarks,
        applySankrantiOffer:
          canControlOffers && perOrderOfferMode !== 'auto' ? perOrderOfferMode === 'on' : undefined,
        items: cart.map((c) => ({
          productId: c.productId,
          fragrance: c.fragrance,
          qtyOuters: c.qtyOuters,
          schemeApplied: c.schemeApplied,
        })),
      });

      const moqNoticeText =
        activeTier === 'wholesaler'
          ? !wholesalerMoq.qualified
            ? `Wholesaler MOQ ₹${wholesalerMoq.moqRequired.toLocaleString('en-IN')} not met (Retailer rates applied)`
            : wholesalerMoq.isTrialOrder
            ? '1-Time Trial Wholesaler MOQ (₹5,000+) Qualified — 11.5% Margin Applied'
            : null
          : null;

      const receiptText =
        outcome === 'Order Booked'
          ? buildShopkeeperWhatsAppReceipt({
              businessName: activeAccount.businessName,
              tier: effectiveCartTier,
              dateIST: data.dateIST,
              items: displayCart,
              totalAmount: cartTotal,
              moqNotice: moqNoticeText,
              sankrantiEnabled,
            })
          : undefined;

      setFeedback({
        type: 'success',
        message:
          outcome === 'Order Booked'
            ? `Order saved for ${activeAccount.businessName} (${formatINR(cartTotal)}) — stock reserved automatically.`
            : `Visit outcome (${outcome}) logged for ${activeAccount.businessName}.`,
        whatsappText: receiptText,
        phone: activeAccount.phone,
      });

      setCart([]);
      setRemarks('');
      setPerOrderOfferMode('auto');
      setVisitPhoto(null);
      setCopiedReceipt(false);
      setIdempotencyKey(
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`
      );
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to save visit. Safe to retry (idempotency protected).',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportingCheckin = async () => {
    const checkinTargetId = isMarketingManager ? data.currentUser.id : selectedRepId;
    if (!checkinTargetId || checkinBusy || isReadOnlyFieldView) return;
    if (!isOnline) {
      setFeedback({
        type: 'error',
        message: 'You are currently offline. Reconnect to 4G/Wi-Fi to record check-in.',
      });
      return;
    }
    setCheckinBusy(true);
    setFeedback(null);
    try {
      const fresh = await acquireFreshGPS();
      const rep = salesReps.find((r) => r.id === checkinTargetId);
      const targetBeat = data.dailyBeats.find(
        (b) => b.salesRepId === checkinTargetId && b.beatDate === data.dateIST
      );
      await onBeatCheckin({
        beatDate: data.dateIST,
        salesRepId: checkinTargetId,
        zoneName: targetBeat?.zoneName || rep?.assignedZone || data.currentUser.assignedZone || 'B2B Market',
        checkinType: 'reporting',
        lat: fresh.lat,
        lng: fresh.lng,
      });
      setFeedback({
        type: 'success',
        message: 'Morning Reporting Check-In & live GPS location recorded.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not record check-in.' });
    } finally {
      setCheckinBusy(false);
    }
  };

  const handleFirstOutletCheckin = async () => {
    const checkinTargetId = isMarketingManager ? data.currentUser.id : selectedRepId;
    if (!checkinTargetId || !firstOutletPhoto || checkinBusy || isReadOnlyFieldView) return;
    if (!isOnline) {
      setFeedback({
        type: 'error',
        message: 'You are currently offline. Reconnect to 4G/Wi-Fi to upload check-in.',
      });
      return;
    }
    setCheckinBusy(true);
    setFeedback(null);
    try {
      const fresh = await acquireFreshGPS();
      const rep = salesReps.find((r) => r.id === checkinTargetId);
      const targetBeat = data.dailyBeats.find(
        (b) => b.salesRepId === checkinTargetId && b.beatDate === data.dateIST
      );
      await onBeatCheckin({
        beatDate: data.dateIST,
        salesRepId: checkinTargetId,
        zoneName: targetBeat?.zoneName || rep?.assignedZone || data.currentUser.assignedZone || 'B2B Market',
        checkinType: 'first_outlet',
        lat: fresh.lat,
        lng: fresh.lng,
        photoUrl: firstOutletPhoto.dataUrl,
      });
      setFirstOutletModal(false);
      setFirstOutletPhoto(null);
      setFeedback({
        type: 'success',
        message: '9:30 AM First Outlet check-in & compressed storefront photo saved.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not save first outlet check-in.' });
    } finally {
      setCheckinBusy(false);
    }
  };

  const handleAddShopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShop.businessName.trim() || !newShop.phone.trim() || addingShop || isReadOnlyFieldView) return;
    if (!isOnline) {
      setFeedback({
        type: 'error',
        message: 'You are currently offline. Reconnect to 4G/Wi-Fi to add a new outlet.',
      });
      return;
    }
    setAddingShop(true);
    setFeedback(null);
    try {
      let shopLat: number | null = resolvedMapPin?.lat ?? null;
      let shopLng: number | null = resolvedMapPin?.lng ?? null;
      if (shopLat === null && shopLng === null) {
        if (canRemotePunch && (skipRemoteShopGps || newShop.mapInput.trim() !== '')) {
          shopLat = null;
          shopLng = null;
        } else if (canRemotePunch) {
          try {
            const fresh = await acquireFreshGPS();
            shopLat = fresh.lat;
            shopLng = fresh.lng;
          } catch {
            shopLat = null;
            shopLng = null;
          }
        } else {
          const fresh = await acquireFreshGPS();
          shopLat = fresh.lat;
          shopLng = fresh.lng;
        }
      }
      const res = await onCreateAccount({
        ...newShop,
        gstin: newShop.gstin.trim().toUpperCase(),
        mapInput: newShop.mapInput.trim() || undefined,
        latitude: shopLat,
        longitude: shopLng,
      });
      setShowAddShop(false);
      setResolvedMapPin(null);
      setNewShop({
        businessName: '',
        contactPerson: '',
        phone: '',
        accountType: isMarketingManager ? 'wholesaler' : 'retailer',
        zone: zoneFilter === 'All' ? '' : zoneFilter,
        address: '',
        gstin: '',
        potentialTier: 'High',
        remarks: '',
        mapInput: '',
      });
      if ('pendingApproval' in res && res.pendingApproval) {
        setFeedback({
          type: 'success',
          message: `B2B application for "${res.application.businessName}" (${res.application.requestedTier.toUpperCase()}) sent to Sales Manager & Super Admin for approval.`,
        });
      } else {
        const created = res as Account;
        setSelectedAccountId(created.id);
        setFeedback({
          type: 'success',
          message: `New outlet "${created.businessName}" added and selected for order booking.`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not add shop.' });
    } finally {
      setAddingShop(false);
    }
  };

  const selectedSampleProduct =
    singlePieceProducts.find((p) => p.id === sampleProductId) || singlePieceProducts[0];

  useEffect(() => {
    if (selectedSampleProduct && selectedSampleProduct.id !== sampleProductId) {
      setSampleProductId(selectedSampleProduct.id);
      setSampleFragrance(selectedSampleProduct.fragrances?.[0] || 'Standard');
    } else if (
      selectedSampleProduct &&
      selectedSampleProduct.fragrances?.length > 0 &&
      !selectedSampleProduct.fragrances.includes(sampleFragrance)
    ) {
      setSampleFragrance(selectedSampleProduct.fragrances[0]);
    }
  }, [selectedSampleProduct, sampleProductId, sampleFragrance]);

  const handleAddSamplePiece = () => {
    if (!selectedSampleProduct || isReadOnlyFieldView) return;
    const frag = sampleFragrance || selectedSampleProduct.fragrances?.[0] || 'Standard';
    const qty = Math.max(1, sampleQty);
    setSampleItems((prev) => {
      const idx = prev.findIndex(
        (it) => it.productId === selectedSampleProduct.id && it.fragrance === frag
      );
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qtyPieces: it.qtyPieces + qty } : it));
      }
      return [
        ...prev,
        {
          productId: selectedSampleProduct.id,
          productName: selectedSampleProduct.productName,
          fragrance: frag,
          qtyPieces: qty,
        },
      ];
    });
    setSampleQty(1);
  };

  const handleSubmitShopSample = async () => {
    if (!activeAccount || !selectedRepId || sampleSubmitting || isReadOnlyFieldView) return;
    const mmSelfBeat = isMarketingManager
      ? data.dailyBeats.find((b) => b.salesRepId === data.currentUser.id && b.beatDate === data.dateIST)
      : null;
    if (
      isMarketingManagerRole(actualRole) &&
      (!mmSelfBeat?.reportingCheckinAt ||
        !mmSelfBeat?.firstOutletCheckinAt ||
        !mmSelfBeat?.firstOutletPhotoUrl)
    ) {
      setFeedback({
        type: 'error',
        message:
          'Morning Reporting Check-In and 1st Outlet Storefront Photo are compulsory before logging samples.',
      });
      return;
    }
    if (!isOnline) {
      setFeedback({
        type: 'error',
        message: 'You are currently offline. Reconnect to 4G/Wi-Fi to log shop samples.',
      });
      return;
    }
    const itemsToSubmit =
      sampleItems.length > 0
        ? sampleItems
        : selectedSampleProduct
        ? [
            {
              productId: selectedSampleProduct.id,
              productName: selectedSampleProduct.productName,
              fragrance: sampleFragrance || selectedSampleProduct.fragrances?.[0] || 'Standard',
              qtyPieces: Math.max(1, sampleQty),
            },
          ]
        : [];
    if (itemsToSubmit.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Select a single-piece SKU before submitting Sample provided.',
      });
      return;
    }

    setSampleSubmitting(true);
    setFeedback(null);
    try {
      const fresh = await acquireFreshGPS();
      await onLogShopSample({
        accountId: activeAccount.id,
        salesRepId: selectedRepId,
        sampleDate: data.dateIST,
        lat: fresh.lat,
        lng: fresh.lng,
        notes: sampleNotes.trim() || null,
        items: itemsToSubmit.map((it) => ({
          sampleProductId: it.productId,
          fragrance: it.fragrance,
          qtyPieces: it.qtyPieces,
        })),
      });
      const totalPcs = itemsToSubmit.reduce((s, it) => s + it.qtyPieces, 0);
      setSampleItems([]);
      setSampleQty(1);
      setSampleNotes('');
      setIsSampleGiven(false);
      setFeedback({
        type: 'success',
        message: `Sample provided logged for ${activeAccount.businessName} (${totalPcs} single piece${
          totalPcs === 1 ? '' : 's'
        }) — no inventory impact.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Could not log Sample provided.',
      });
    } finally {
      setSampleSubmitting(false);
    }
  };

  // Live Target Bar KPIs for selected rep (or all today when Manager/Coordinator views)
  const repOrders = useMemo(
    () =>
      activeRole === 'sales_rep'
        ? data.orders.filter((o) => o.salesRepId === selectedRepId)
        : data.orders,
    [data.orders, activeRole, selectedRepId]
  );
  const visitedAccountIds = useMemo(
    () => new Set(repOrders.map((o) => o.accountId)),
    [repOrders]
  );
  const totalVisits = repOrders.length;
  const bookedOrders = repOrders.filter(
    (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
  );
  const totalBooked = bookedOrders.length;
  const totalBookingValue = bookedOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const repeatBooked = bookedOrders.filter((o) => o.isRepeatOrder).length;
  const repeatPct = totalBooked > 0 ? Math.round((repeatBooked / totalBooked) * 100) : 0;
  const newShopsToday = data.accounts.filter((a) =>
    a.createdAt?.startsWith(data.dateIST)
  ).length;

  const repBeatToday = data.dailyBeats.find((b) => b.salesRepId === selectedRepId);
  const targetVisits = isRepLocked
    ? repBeatToday?.targetVisits || 45
    : data.dailyBeats.reduce((s, b) => s + b.targetVisits, 0) || 45;
  const targetConversions = isRepLocked
    ? repBeatToday?.targetConversions || 25
    : data.dailyBeats.reduce((s, b) => s + b.targetConversions, 0) || 25;
  const targetNewShops = isRepLocked
    ? repBeatToday?.targetNewShops || 10
    : data.dailyBeats.reduce((s, b) => s + b.targetNewShops, 0) || 10;

  const visibleLoggedOrders = useMemo(() => {
    const filtered = isRepLocked
      ? data.orders.filter((o) => o.salesRepId === selectedRepId)
      : logRepFilter !== 'All'
      ? data.orders.filter((o) => o.salesRepId === logRepFilter)
      : data.orders;
    return [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [data.orders, isRepLocked, selectedRepId, logRepFilter]);

  const checkinReps = useMemo(
    () => (isRepLocked ? salesReps.filter((r) => r.id === selectedRepId) : salesReps),
    [isRepLocked, salesReps, selectedRepId]
  );
  const paginatedCheckinReps = checkinReps.slice((checkinPage - 1) * 10, checkinPage * 10);
  const paginatedLoggedOrders = visibleLoggedOrders.slice(
    (visitLogPage - 1) * 10,
    visitLogPage * 10
  );

  useEffect(() => {
    setVisitLogPage(1);
  }, [logRepFilter, data.dateIST]);

  return (
    <div className="space-y-6">
      {/* Live Target Progress Strip */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-100">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900">
              Daily Field Targets
            </h2>
            <p className="text-xs text-zinc-500">
              {repBeatToday ? `${repBeatToday.zoneName} Beat` : 'Active Market Route'} · IST {data.dateIST}
            </p>
          </div>
          <button
            type="button"
            onClick={captureGPS}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 cursor-pointer whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-amber-700" />
            <span className="font-mono-num">
              {gps.lat !== null ? `${gps.lat}, ${gps.lng}` : gps.status}
            </span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">Shop Visits</span>
              <span className="font-mono-num text-sm font-semibold text-zinc-900">
                {totalVisits} / {targetVisits}
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-amber-700 rounded-full transition-all"
                style={{ width: `${Math.min(100, (totalVisits / targetVisits) * 100)}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">Orders Booked</span>
              <span className="font-mono-num text-sm font-semibold text-emerald-700">
                {totalBooked} / {targetConversions}
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, (totalBooked / targetConversions) * 100)}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">Booking Value</span>
              <span className="font-mono-num text-sm font-bold text-amber-900">
                {formatINR(totalBookingValue)}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              {totalBooked} booked order{totalBooked === 1 ? '' : 's'} today
            </p>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">New Shops</span>
              <span className="font-mono-num text-sm font-semibold text-zinc-900">
                {newShopsToday} / {targetNewShops}
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-zinc-800 rounded-full transition-all"
                style={{ width: `${Math.min(100, (newShopsToday / targetNewShops) * 100)}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">Repeat Share</span>
              <span
                className={`font-mono-num text-sm font-semibold ${
                  repeatPct >= 60 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {repeatPct}% <span className="text-xs font-normal text-zinc-400">(&gt;60%)</span>
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  repeatPct >= 60 ? 'bg-emerald-600' : 'bg-amber-600'
                }`}
                style={{ width: `${Math.min(100, repeatPct)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Geo-fenced Attendance Check-ins (Hidden for Read-Only Owner / Admin) */}
        {isReadOnlyFieldView ? (
          <div className="mt-5 pt-4 border-t border-zinc-100 rounded-xl bg-zinc-50 border px-4 py-3 flex items-center justify-between gap-3 text-xs text-zinc-700">
            <span className="inline-flex items-center gap-2 font-medium">
              <Eye className="w-4 h-4 text-amber-800 shrink-0" />
              Read-Only Field Monitoring Mode ({activeRole === 'owner' ? 'Chairman / Owner' : 'Admin'}) — Field check-ins and order booking are disabled for this role.
            </span>
          </div>
        ) : canRemotePunch && !isMarketingManager && selectedRepId === data.currentUser.id ? (
          <div className="mt-5 pt-4 border-t border-zinc-100 rounded-xl bg-indigo-50/70 border border-indigo-200 px-4 py-3 flex items-center justify-between gap-3 text-xs text-indigo-950">
            <span className="inline-flex items-center gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 text-indigo-700 shrink-0" />
              Office / Digital Desk ({data.currentUser.fullName}) selected — Orders will be logged as Office / Digital Desk. Select a Field Rep above to record 7:45 AM / 9:30 AM field attendance.
            </span>
          </div>
        ) : (() => {
          const checkinBeat = isMarketingManager
            ? data.dailyBeats.find(
                (b) => b.salesRepId === data.currentUser.id && b.beatDate === data.dateIST
              )
            : repBeatToday;
          return (
            <div className="mt-5 pt-4 border-t border-zinc-100 space-y-3">
              {isMarketingManager &&
                (!checkinBeat?.reportingCheckinAt ||
                  !checkinBeat?.firstOutletCheckinAt ||
                  !checkinBeat?.firstOutletPhotoUrl) && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs text-amber-950 font-medium">
                    <strong>Compulsory Daily Attendance:</strong> Complete both{' '}
                    <strong>Morning Check-In</strong> and{' '}
                    <strong>1st Outlet Storefront Photo</strong> below to mark Present and unlock
                    shop visits/orders.
                  </div>
                )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 border border-zinc-200/80 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900">
                      {isMarketingManager
                        ? 'Morning Check-In (Attendance + GPS)'
                        : '7:45 AM Office Reporting Point'}
                    </p>
                    <p className="text-xs text-zinc-500 truncate">
                      {checkinBeat?.reportingCheckinAt
                        ? `Checked in at ${formatTimeIST(checkinBeat.reportingCheckinAt)}`
                        : isMarketingManager
                        ? 'Mandatory start-of-day GPS check-in'
                        : 'Connaught Place morning briefing attendance'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      checkinBusy ||
                      (!isMarketingManager && !selectedRepId) ||
                      Boolean(checkinBeat?.reportingCheckinAt)
                    }
                    onClick={handleReportingCheckin}
                    className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      checkinBeat?.reportingCheckinAt
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                        : 'bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50'
                    }`}
                  >
                    {checkinBeat?.reportingCheckinAt ? 'Checked In' : 'Check In Now'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 border border-zinc-200/80 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900">
                      {isMarketingManager
                        ? 'First Outlet + Storefront Photo'
                        : '9:30 AM First Outlet + Storefront Photo'}
                    </p>
                    <p className="text-xs text-zinc-500 truncate">
                      {checkinBeat?.firstOutletCheckinAt
                        ? `Verified at ${formatTimeIST(checkinBeat.firstOutletCheckinAt)} · Photo logged`
                        : 'Mandatory storefront photo (auto-compressed ~100KB)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      checkinBusy ||
                      (!isMarketingManager && !selectedRepId) ||
                      Boolean(checkinBeat?.firstOutletCheckinAt)
                    }
                    onClick={() => setFirstOutletModal(true)}
                    className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      checkinBeat?.firstOutletCheckinAt
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                        : 'bg-amber-800 text-white hover:bg-amber-900 disabled:opacity-50'
                    }`}
                  >
                    {checkinBeat?.firstOutletCheckinAt ? 'Verified' : 'Capture Check-In'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {assignedBeatShopsToday.length > 0 && (
        <section className="bg-white border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm sm:text-base font-semibold text-zinc-900 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-amber-800" />
                Assigned Excel Beat Shop List ({assignedBeatShopsToday.length} Shops · {data.dateIST})
              </h3>
              <p className="text-xs text-zinc-500">
                Target route sheet assigned by Super Admin. Tap any shop to select or onboard &amp; punch visit.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold font-mono-num">
              {assignedBeatShopsToday.filter((bs) => {
                const nm = bs.shopName.trim().toLowerCase();
                return data.orders.some(
                  (o) =>
                    (bs.matchedAccountId && o.accountId === bs.matchedAccountId) ||
                    o.accountName.trim().toLowerCase() === nm
                );
              }).length}{' '}
              / {assignedBeatShopsToday.length} Covered
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
            {assignedBeatShopsToday.map((bs, idx) => {
              const nmLower = bs.shopName.trim().toLowerCase();
              const matchedOrder = data.orders.find(
                (o) =>
                  (bs.matchedAccountId && o.accountId === bs.matchedAccountId) ||
                  o.accountName.trim().toLowerCase() === nmLower
              );
              const existingAcc =
                (bs.matchedAccountId && allKnownAccounts.find((a) => a.id === bs.matchedAccountId)) ||
                allKnownAccounts.find((a) => a.businessName.trim().toLowerCase() === nmLower);

              return (
                <div
                  key={bs.id}
                  className={`rounded-xl border p-3 text-xs flex flex-col justify-between gap-2 ${
                    matchedOrder
                      ? matchedOrder.visitOutcome === 'Order Booked'
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-blue-200 bg-blue-50/40'
                      : 'border-zinc-200 bg-zinc-50/50'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-zinc-900">
                        <span className="font-mono-num text-zinc-400 mr-1">#{idx + 1}</span>
                        {bs.shopName}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          matchedOrder
                            ? matchedOrder.visitOutcome === 'Order Booked'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {matchedOrder ? matchedOrder.visitOutcome : 'Pending'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {bs.zoneName || 'Beat Zone'}
                      {bs.phone ? ` · ${bs.phone}` : ''}
                      {bs.accountTier ? ` · ${bs.accountTier.toUpperCase()}` : ''}
                    </p>
                    {bs.notes && <p className="text-[11px] text-amber-900">{bs.notes}</p>}
                  </div>
                  {!isReadOnlyFieldView && (
                    <div className="pt-1 flex justify-end">
                      {existingAcc ? (
                        <button
                          type="button"
                          onClick={() => {
                            setZoneFilter('All');
                            setAccountSearch('');
                            setSelectedAccountId(existingAcc.id);
                            window.scrollTo({ top: 380, behavior: 'smooth' });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Select for Visit / Order
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setNewShop({
                              businessName: bs.shopName,
                              contactPerson: '',
                              phone: bs.phone || '',
                              accountType: (bs.accountTier === 'wholesaler' || bs.accountTier === 'distributor'
                                ? bs.accountTier
                                : 'retailer') as CustomerTier,
                              zone: bs.zoneName || repBeatToday?.zoneName || '',
                              address: '',
                              gstin: '',
                              potentialTier: 'High',
                              remarks: bs.notes || '',
                              mapInput: '',
                            });
                            setShowAddShop(true);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Add Shop &amp; Punch
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {feedback && (
        <div
          className={`rounded-2xl border p-4 text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-medium">{feedback.message}</p>
            {feedback.whatsappText && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(feedback.whatsappText!);
                    setCopiedReceipt(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                >
                  {copiedReceipt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedReceipt ? 'Copied' : 'Copy WhatsApp Receipt'}
                </button>
                {feedback.phone && feedback.phone !== '0000000000' && (
                  <a
                    href={`https://wa.me/91${feedback.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                      feedback.whatsappText
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    Send on WhatsApp
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace: Order Booking Form (hidden for read-only Owner/Admin) + Beat Sheet Directory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {!isReadOnlyFieldView && (
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 bg-white border border-zinc-200 rounded-2xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-zinc-100">
              <div>
                <h3 className="font-display text-lg font-semibold text-zinc-900">
                  Shop Visit &amp; 3-Tier Order Booking
                </h3>
                <p className="text-xs text-zinc-500">
                  Rates lock automatically to the outlet&apos;s tier on server and client.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddShop(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Shop
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                  Sales Representative
                </label>
                {data.currentUser.role === 'sales_rep' ? (
                  <div className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-zinc-100 text-zinc-800 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {data.currentUser.fullName} —{' '}
                      {repBeatToday?.zoneName
                        ? `${repBeatToday.zoneName} (Today)`
                        : data.currentUser.assignedZone || 'Field'}
                    </span>
                    <Lock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </div>
                ) : (
                  <select
                    value={selectedRepId}
                    onChange={(e) => setSelectedRepId(e.target.value)}
                    className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-zinc-50 text-zinc-900 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700"
                  >
                    {canRemotePunch && (
                      <option value={data.currentUser.id}>
                        Office / Digital Desk ({data.currentUser.fullName})
                      </option>
                    )}
                    {salesReps.length === 0 ? (
                      <option value="">No active field reps found</option>
                    ) : (
                      salesReps.map((r) => {
                        const rBeat = data.dailyBeats.find((b) => b.salesRepId === r.id);
                        const zoneLabel = rBeat?.zoneName
                          ? `${rBeat.zoneName} (Today)`
                          : r.assignedZone && r.assignedZone.trim().toLowerCase() !== 'all'
                          ? r.assignedZone
                          : 'All Zones (No Beat Today)';
                        return (
                          <option key={r.id} value={r.id}>
                            {r.fullName} — {zoneLabel}
                          </option>
                        );
                      })
                    )}
                  </select>
                )}
              </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                Select Outlet / Party
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-zinc-50 text-zinc-900 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700"
              >
                {allKnownAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.businessName} · {a.zone} ({a.accountType} · {a.accountType === 'retailer' ? 'B2C' : 'B2B'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeAccount && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3.5 rounded-xl bg-amber-50/60 border border-amber-200/70 text-xs text-zinc-700">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Tier Locked: <strong className="text-amber-950 capitalize">{activeTier}</strong>{' '}
                  <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[10px] font-bold">
                    {activeTier === 'retailer' ? 'B2C' : 'B2B'}
                  </span>
                </span>
                <span aria-hidden="true" className="text-zinc-400">·</span>
                <span>Potential: {activeAccount.potentialTier || 'Standard'}</span>
                <span aria-hidden="true" className="text-zinc-400">·</span>
                <span>Zone: {activeAccount.zone}</span>
                {activeAccount.gstin && (
                  <>
                    <span aria-hidden="true" className="text-zinc-400">·</span>
                    <span className="font-mono-num">GSTIN: <strong>{activeAccount.gstin}</strong></span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-zinc-600">{activeAccount.phone}</span>
                {isRepLocked && (
                  <span className="text-[10px] text-zinc-500">
                    (Need shop edits? Note in Remarks)
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Order Channel Selector: Field Visit vs Phone Call vs Digital / Office */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-600">
              Order Source / Location Mode
            </label>
            <div className={`grid gap-1.5 p-1 bg-zinc-100 rounded-xl ${canRemotePunch ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {canRemotePunch && (
                <button
                  type="button"
                  onClick={() => setOrderChannel('Digital / Office')}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    orderChannel === 'Digital / Office'
                      ? 'bg-indigo-700 text-white shadow-xs'
                      : 'text-zinc-700 hover:text-zinc-900'
                  }`}
                >
                  Digital / Any Location (No GPS)
                </button>
              )}
              <button
                type="button"
                onClick={() => setOrderChannel('Phone Call')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  orderChannel === 'Phone Call'
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-zinc-700 hover:text-zinc-900'
                }`}
              >
                Phone Call Order (Other Area)
              </button>
              <button
                type="button"
                onClick={() => setOrderChannel('Field Visit')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  orderChannel === 'Field Visit'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-700 hover:text-zinc-900'
                }`}
              >
                At Shop (Live GPS Visit)
              </button>
            </div>
            {orderChannel === 'Phone Call' && (
              <p className="text-[11px] text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                {canRemotePunch
                  ? 'Coordinator mode: Punches phone order from any location without office GPS lock, credited to selected Rep.'
                  : 'Phone call mode: Locks your current field GPS to verify duty while tagging this order as a Phone Call from another area (no Geo-Mismatch alert).'}
              </p>
            )}
            {canRemotePunch && orderChannel === 'Digital / Office' && (
              <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                Digital / Office mode: Books order from any location without GPS lock — ideal for WhatsApp, IndiaMART, or direct office orders.
              </p>
            )}
          </div>

          {/* Visit Outcome Segmented Control */}
          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1.5">
              Visit Outcome
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-zinc-100 rounded-xl">
              {OUTCOMES.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setOutcome(opt)}
                  className={`min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    outcome === opt
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center gap-3 min-h-[44px] px-3.5 rounded-xl border border-zinc-200 bg-zinc-50/70 cursor-pointer">
              <input
                type="checkbox"
                checked={isRepeatOrder}
                onChange={(e) => setIsRepeatOrder(e.target.checked)}
                className="w-4 h-4 accent-amber-800 rounded"
              />
              <span className="text-xs font-medium text-zinc-800">
                Repeat Order (Counts toward &gt;60% KPI)
              </span>
            </label>

            <label className="flex items-center gap-3 min-h-[44px] px-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 cursor-pointer">
              <input
                type="checkbox"
                checked={isSampleGiven}
                onChange={(e) => setIsSampleGiven(e.target.checked)}
                className="w-4 h-4 accent-emerald-700 rounded"
              />
              <span className="text-xs font-medium text-zinc-800">
                Sample given (Single-piece SKU drop at shop — no inventory impact)
              </span>
            </label>

            {isSampleGiven && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-emerald-950">
                    Log Single-Piece Sample Drop ({activeAccount ? activeAccount.businessName : 'Select shop'})
                  </p>
                  <span className="text-[11px] font-medium text-emerald-800">
                    Single-piece SKUs only · Stock untouched
                  </span>
                </div>

                {singlePieceProducts.length === 0 ? (
                  <p className="text-xs text-amber-900">
                    No active single-piece SKUs available in catalog.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] text-zinc-600 mb-1">
                          Single-Piece SKU
                        </label>
                        <select
                          value={selectedSampleProduct?.id || ''}
                          onChange={(e) => {
                            const id = Number(e.target.value);
                            setSampleProductId(id);
                            const p = singlePieceProducts.find((item) => item.id === id);
                            setSampleFragrance(p?.fragrances?.[0] || 'Standard');
                          }}
                          className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2.5 text-xs bg-white"
                        >
                          {singlePieceProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.productName} ({p.weightLabel} · Single Piece)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] text-zinc-600 mb-1">Fragrance</label>
                        <select
                          value={sampleFragrance}
                          onChange={(e) => setSampleFragrance(e.target.value)}
                          className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2.5 text-xs bg-white"
                        >
                          {(selectedSampleProduct?.fragrances || ['Standard']).map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3 flex items-end gap-1.5">
                        <div className="flex-1">
                          <label className="block text-[11px] text-zinc-600 mb-1">
                            Qty (Pcs)
                          </label>
                          <NumInput
                            min={1}
                            max={500}
                            value={sampleQty}
                            onValueChange={(v) => setSampleQty(v)}
                            className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2.5 text-xs bg-white font-mono-num"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddSamplePiece}
                          className="min-h-[40px] px-2.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          title="Add another single-piece SKU to this shop's sample drop"
                        >
                          + Add Piece
                        </button>
                      </div>
                    </div>

                    {sampleItems.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {sampleItems.map((it, idx) => (
                          <span
                            key={`${it.productId}-${it.fragrance}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-medium text-emerald-950"
                          >
                            {it.productName} ({it.fragrance}) × {it.qtyPieces} pc{it.qtyPieces === 1 ? '' : 's'}
                            <button
                              type="button"
                              onClick={() =>
                                setSampleItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-zinc-400 hover:text-red-600 cursor-pointer"
                              aria-label="Remove sample piece"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <input
                      value={sampleNotes}
                      onChange={(e) => setSampleNotes(e.target.value)}
                      placeholder="Optional note (e.g. Left 2 zipper pcs for trial)"
                      className="w-full min-h-[38px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
                    />

                    <button
                      type="button"
                      onClick={handleSubmitShopSample}
                      disabled={sampleSubmitting || !selectedRepId || !activeAccount}
                      className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {sampleSubmitting ? 'Locking GPS & Logging Sample...' : 'Sample provided'}
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 3-Tier Auto-Locked Product Cart */}
          {outcome === 'Order Booked' && (
            <div className="pt-4 border-t border-zinc-100 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-zinc-900">
                  Order Line Items
                </h4>
                <span className="text-xs text-zinc-500 capitalize">
                  {activeTier === 'wholesaler' && !wholesalerMoq.qualified
                    ? 'Retailer fallback active (below MOQ)'
                    : `${effectiveCartTier} scheme rates active`}
                </span>
              </div>

              {activeTier === 'wholesaler' && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    wholesalerMoq.qualified
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <p className="font-semibold">
                    {wholesalerMoq.isTrialOrder
                      ? '1-Time New Wholesaler Trial MOQ: ₹5,000 (11.5% Margin)'
                      : 'Regular Wholesaler MOQ: ₹20,000 (11.5% Margin)'}
                  </p>
                  {wholesalerMoq.qualified ? (
                    <p className="mt-0.5 text-[11px] text-emerald-800">
                      Qualified at Wholesaler Value {formatINR(wholesalerMoq.wholesalerSubtotal)} — 11.5% Wholesaler rate applied.
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-amber-800">
                      Current Wholesaler Value {formatINR(wholesalerMoq.wholesalerSubtotal)} — add{' '}
                      <strong>{formatINR(wholesalerMoq.shortfall)}</strong> more to unlock 11.5% Wholesaler rates. Below MOQ automatically applies Retailer rates (special exceptions need Manager / Chairman override).
                    </p>
                  )}
                </div>
              )}

              {canControlOffers && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-amber-950">Super Admin Offer Control</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          globalSankrantiEnabled
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-zinc-200 text-zinc-700'
                        }`}
                      >
                        Global Offer: {globalSankrantiEnabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    {onToggleSankrantiOffer && (
                      <button
                        type="button"
                        disabled={togglingGlobalOffer}
                        onClick={async () => {
                          const next = !globalSankrantiEnabled;
                          setTogglingGlobalOffer(true);
                          setFeedback(null);
                          try {
                            await onToggleSankrantiOffer(next);
                            setFeedback({
                              type: 'success',
                              message: next
                                ? 'Global Sankranti Offer turned ON — eligible Retailer orders now unlock Free Latkan Pcs.'
                                : 'Global Sankranti Offer turned OFF — CRM orders now use Regular Rates with 0 Free Pcs.',
                            });
                          } catch (err: any) {
                            setFeedback({
                              type: 'error',
                              message: err?.message || 'Failed to update Global Offer status.',
                            });
                          } finally {
                            setTogglingGlobalOffer(false);
                          }
                        }}
                        className={`px-3 py-1 rounded-lg text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 ${
                          globalSankrantiEnabled
                            ? 'bg-zinc-800 hover:bg-zinc-900'
                            : 'bg-emerald-700 hover:bg-emerald-800'
                        }`}
                      >
                        {togglingGlobalOffer
                          ? 'Updating...'
                          : globalSankrantiEnabled
                          ? 'Turn OFF Global Offer'
                          : 'Turn ON Global Offer'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-200/80">
                    <span className="text-[11px] font-medium text-amber-900">
                      This Order Offer Override:
                    </span>
                    <div className="inline-flex rounded-lg bg-white border border-amber-200 p-0.5">
                      {(
                        [
                          { id: 'auto', label: `Auto (${globalSankrantiEnabled ? 'ON' : 'OFF'})` },
                          { id: 'on', label: 'Force ON' },
                          { id: 'off', label: 'Force OFF' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPerOrderOfferMode(opt.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                            perOrderOfferMode === opt.id
                              ? opt.id === 'off'
                                ? 'bg-zinc-800 text-white'
                                : opt.id === 'on'
                                ? 'bg-emerald-700 text-white'
                                : 'bg-amber-800 text-white'
                              : 'text-zinc-600 hover:bg-zinc-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTier === 'retailer' && isSankrantiOfferActive(data.dateIST, sankrantiEnabled) ? (
                <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-3.5 py-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-amber-950">
                      Makar Sankranti Retailer Offer (6 Dec 2026 – 14 Jan 2027)
                      {perOrderOfferMode === 'on' ? ' · Forced ON for This Order' : ''}
                    </span>
                    {sankrantiOffer.totalFreeLatkanPcs > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-700 text-white font-semibold text-[11px]">
                        +{sankrantiOffer.totalFreeLatkanPcs} FREE Latkan Pcs Unlocked
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-amber-900">
                    100g Zipper / Mixed 100g: <strong>1→6</strong>, <strong>2→18</strong>, <strong>4→40 Free Pcs</strong> ·
                    20g Latkan Reg/Prem &amp; Mixed 20gm Latkan: <strong>1→6</strong>, <strong>3→12</strong>, <strong>6→18 Free Pcs</strong>
                  </p>
                  {sankrantiOffer.totalFreeLatkanPcs > 0 && (
                    <p className="text-[11px] font-semibold text-emerald-800">
                      {sankrantiOffer.summaryLabel}
                    </p>
                  )}
                  {sankrantiOffer.nextNudgeLabel && (
                    <p className="text-[11px] font-medium text-orange-800">
                      Tip: {sankrantiOffer.nextNudgeLabel}
                    </p>
                  )}
                </div>
              ) : activeTier === 'retailer' && !sankrantiEnabled && isSankrantiOfferActive(data.dateIST, true) ? (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-[11px] text-zinc-700">
                  <strong>
                    Sankranti Offer: OFF ({perOrderOfferMode === 'off' ? 'Disabled for This Order' : 'Paused by Super Admin'})
                  </strong>{' '}
                  — Standard Regular Rate active (0 Free Latkan Pieces).
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs text-zinc-500 mb-1">SKU</label>
                  <select
                    value={selProductId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      setSelProductId(pid);
                      const prod = data.products.find((p) => p.id === pid);
                      if (prod?.fragrances?.[0]) setSelFragrance(prod.fragrances[0]);
                    }}
                    className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {activeProducts.map((p) => {
                      const eff = getEffectiveRate(p.id, effectiveCartTier);
                      const whol = getEffectiveRate(p.id, 'wholesaler');
                      return (
                        <option key={p.id} value={p.id}>
                          {p.productName} ({formatINR(eff)}
                          {activeTier === 'wholesaler' && !wholesalerMoq.qualified
                            ? ` · Whol ₹${whol} on MOQ`
                            : ''}
                          )
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs text-zinc-500 mb-1">Fragrance</label>
                  <select
                    value={selFragrance}
                    onChange={(e) => setSelFragrance(e.target.value)}
                    className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {(selectedProduct?.fragrances || []).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs text-zinc-500 mb-1">Outers</label>
                  <div className="flex gap-2">
                    <NumInput
                      min={1}
                      max={500}
                      value={selQty}
                      onValueChange={(v) => setSelQty(v)}
                      className="w-16 min-h-[44px] border border-zinc-200 rounded-xl px-2.5 text-sm font-mono-num text-center"
                    />
                    <button
                      type="button"
                      onClick={handleAddToCart}
                      className="flex-1 min-h-[44px] bg-amber-800 hover:bg-amber-900 text-white font-semibold text-xs rounded-xl px-3 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>

              {selectedProduct && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                  <span>
                    MRP {formatINR(selectedProduct.mrp)} · {selectedProduct.weightLabel} ·{' '}
                    {selectedProduct.schemeLabel || 'Standard'}
                  </span>
                  {(() => {
                    const st = getStockForProduct(selectedProduct.id);
                    if (!st) return null;
                    return (
                      <span
                        className={`font-mono-num font-medium ${
                          st.isLowStock ? 'text-red-700' : 'text-zinc-600'
                        }`}
                      >
                        Available: {st.availableStock} outers{st.isLowStock ? ' (Low stock)' : ''}
                      </span>
                    );
                  })()}
                </div>
              )}

              {displayCart.length > 0 ? (
                <div className="border-t border-zinc-200 pt-3 space-y-2.5">
                  {displayCart.map((item, idx) => (
                    <div
                      key={`${item.productId}-${item.fragrance}-${idx}`}
                      className="flex items-center justify-between gap-3 py-2 border-b border-zinc-100 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-900 truncate">
                          {item.productName} · {item.fragrance}
                        </p>
                        <p className="text-zinc-500 font-mono-num">
                          {item.qtyOuters} outers × {formatINR(item.appliedRate)} · {item.schemeApplied}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center border border-zinc-200 rounded-lg bg-zinc-50">
                          <button
                            type="button"
                            onClick={() => updateCartItemQty(idx, -1)}
                            className="p-1.5 text-zinc-600 hover:text-zinc-900 cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2 font-mono-num font-semibold text-zinc-900">
                            {item.qtyOuters}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartItemQty(idx, 1)}
                            className="p-1.5 text-zinc-600 hover:text-zinc-900 cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="font-mono-num font-semibold text-sm text-zinc-900 min-w-[56px] text-right">
                          {formatINR(item.lineTotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-zinc-400 hover:text-red-600 cursor-pointer"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-sm font-semibold text-zinc-700">Total Booking Value</span>
                    <span className="font-mono-num text-xl font-bold text-amber-900">
                      {formatINR(cartTotal)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-zinc-200 py-5 px-4 text-center text-xs text-zinc-500">
                  Select a Bliss SKU above and tap <strong>Add</strong> to build this outlet&apos;s order.
                </div>
              )}
            </div>
          )}

          {/* Compressed Storefront Photo & Remarks */}
          <div className="pt-4 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-7">
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Shop remarks, follow-up notes, or stock feedback"
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm text-zinc-900 placeholder:text-zinc-400"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="w-full min-h-[44px] px-3.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-700 flex items-center justify-center gap-2 cursor-pointer">
                <Camera className="w-4 h-4 text-amber-800" />
                <span>
                  {compressingPhoto
                    ? 'Compressing...'
                    : visitPhoto
                    ? `Photo Ready (${visitPhoto.compressedKB} KB)`
                    : 'Attach Storefront Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleVisitPhotoSelect}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {visitPhoto && (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-50 border border-zinc-200">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={visitPhoto.dataUrl}
                  alt="Compressed storefront preview"
                  className="w-12 h-12 rounded-lg object-cover border border-zinc-200"
                />
                <div className="text-xs text-zinc-600">
                  <p className="font-medium text-zinc-900">Compressed JPEG Ready for 4G</p>
                  <p className="font-mono-num">
                    {visitPhoto.originalKB} KB → {visitPhoto.compressedKB} KB (800px max)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVisitPhoto(null)}
                className="p-2 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                aria-label="Remove photo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !selectedRepId}
            className="w-full min-h-[48px] bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>
              {submitting
                ? outcome === 'Order Booked'
                  ? 'Locking GPS & Saving Order...'
                  : 'Locking GPS & Saving Visit...'
                : outcome === 'Order Booked'
                ? `Submit Order (${formatINR(cartTotal)})`
                : `Log ${outcome}`}
            </span>
          </button>
        </form>
        )}

        {/* Right Col: Offline-Cached Daily Beat Directory */}
        <aside
          className={`${
            isReadOnlyFieldView ? 'lg:col-span-12' : 'lg:col-span-5'
          } bg-white border border-zinc-200 rounded-2xl p-5 space-y-4`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Assigned Beat Directory
              </h3>
              <p className="text-xs text-zinc-500">
                {filteredAccounts.length} outlets cached for offline access
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Search shop name, zone, or phone"
                className="w-full min-h-[40px] pl-9 pr-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:bg-white focus:outline-none focus:border-amber-700"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-1">
              {zones.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    zoneFilter === z
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-zinc-100 max-h-[540px] overflow-y-auto pr-1">
            {filteredAccounts.map((acc) => {
              const visited = visitedAccountIds.has(acc.id);
              const isSelected = acc.id === selectedAccountId;
              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedAccountId(acc.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedAccountId(acc.id);
                  }}
                  className={`py-3 px-2.5 -mx-2.5 rounded-xl transition-colors cursor-pointer ${
                    isSelected ? 'bg-amber-50/80' : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-zinc-900 truncate">
                          {acc.businessName}
                        </p>
                        {acc.reorderDue && (
                          <span
                            title={
                              acc.lastDeliveredDate
                                ? `Last delivered on ${acc.lastDeliveredDate} (${acc.daysSinceLastDelivery ?? 12}+ days ago)`
                                : 'Delivered >= 12 days ago without a newer order'
                            }
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-semibold whitespace-nowrap"
                          >
                            Reorder Due
                            {typeof acc.daysSinceLastDelivery === 'number'
                              ? ` · ${acc.daysSinceLastDelivery}d`
                              : ''}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        <span className="capitalize">{acc.accountType}</span> · {acc.zone} ·{' '}
                        {acc.potentialTier || 'Standard'}
                      </p>
                      {acc.address && (
                        <p className="mt-0.5 text-xs text-zinc-400 truncate">{acc.address}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`text-xs font-medium ${
                          visited ? 'text-emerald-700' : 'text-zinc-400'
                        }`}
                      >
                        {visited ? 'Visited' : 'Pending'}
                      </span>
                      {acc.phone && acc.phone !== '0000000000' && (
                        <a
                          href={`tel:${acc.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs font-mono-num text-amber-800 hover:underline"
                        >
                          <Phone className="w-3 h-3" />
                          {acc.phone}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {filteredAccounts.length === 0 && (
              <p className="py-8 text-center text-xs text-zinc-500">
                No outlets match your filter.
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Rep-Wise Check-In Times & Daily Field Logs */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Field Rep Check-In Times &amp; Visit Logs ({data.dateIST})
            </h3>
            <p className="text-xs text-zinc-500">
              Rep-wise 7:45 AM office reporting, 9:30 AM first outlet verification, and logged visit details
            </p>
          </div>
          {!isRepLocked && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-500">Filter Rep:</span>
              <select
                value={logRepFilter}
                onChange={(e) => setLogRepFilter(e.target.value)}
                className="min-h-[36px] border border-zinc-200 rounded-lg px-2.5 text-xs bg-zinc-50 text-zinc-800"
              >
                <option value="All">All Reps &amp; Office Desk</option>
                {canRemotePunch && (
                  <option value={data.currentUser.id}>
                    Office / Digital Desk ({data.currentUser.fullName})
                  </option>
                )}
                {salesReps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Rep-Wise Attendance & Output Summary Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-500">
                <th className="py-2.5 pr-4 font-medium">Field Rep</th>
                <th className="py-2.5 pr-4 font-medium">Beat Zone</th>
                <th className="py-2.5 pr-4 font-medium">7:45 AM Check-In</th>
                <th className="py-2.5 pr-4 font-medium">9:30 AM First Outlet</th>
                <th className="py-2.5 pr-4 font-medium text-right">Visits / Booked</th>
                <th className="py-2.5 font-medium text-right">Booking Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {paginatedCheckinReps.map((rep) => {
                const beat = data.dailyBeats.find((b) => b.salesRepId === rep.id);
                const rOrders = data.orders.filter((o) => o.salesRepId === rep.id);
                const rBooked = rOrders.filter(
                  (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus !== 'Cancelled'
                );
                const rRevenue = rBooked.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
                const isFiltered = logRepFilter === rep.id;
                return (
                  <tr
                    key={rep.id}
                    onClick={() => {
                      if (!isRepLocked) setLogRepFilter(isFiltered ? 'All' : rep.id);
                    }}
                    className={`transition-colors ${
                      !isRepLocked ? 'cursor-pointer hover:bg-zinc-50/80' : ''
                    } ${isFiltered ? 'bg-amber-50/70' : ''}`}
                  >
                    <td className="py-3 pr-4 font-semibold text-zinc-900">
                      {rep.fullName}
                    </td>
                    <td className="py-3 pr-4 text-zinc-600">
                      {beat?.zoneName || rep.assignedZone || 'Unassigned'}
                    </td>
                    <td className="py-3 pr-4 font-mono-num">
                      {beat?.reportingCheckinAt ? (
                        <div className="flex flex-col">
                          <span className="text-emerald-700 font-medium">
                            {formatTimeIST(beat.reportingCheckinAt)}
                          </span>
                          {beat.reportingLat !== null && beat.reportingLng !== null && (
                            <span className="text-[11px] text-zinc-400">
                              {beat.reportingLat.toFixed(3)}, {beat.reportingLng.toFixed(3)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-zinc-400">Not checked in</span>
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
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectPhoto(beat.firstOutletPhotoUrl);
                              }}
                              className="text-amber-800 underline cursor-pointer"
                            >
                              Photo
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-zinc-400">Pending</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono-num text-zinc-700">
                      {rOrders.length} / <span className="text-emerald-700 font-semibold">{rBooked.length}</span>
                    </td>
                    <td className="py-3 text-right font-mono-num font-semibold text-zinc-900">
                      {formatINR(rRevenue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={checkinPage}
          pageSize={10}
          totalItems={checkinReps.length}
          onPageChange={setCheckinPage}
          label="reps"
        />

        {/* Detailed Visit & Order Logs */}
        <div className="pt-3 border-t border-zinc-100 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-zinc-700 uppercase tracking-wide">
              Logged Shop Visits ({visibleLoggedOrders.length})
            </h4>
            {logRepFilter !== 'All' && !isRepLocked && (
              <button
                type="button"
                onClick={() => setLogRepFilter('All')}
                className="text-xs text-amber-800 underline cursor-pointer"
              >
                Show all reps
              </button>
            )}
          </div>

          {visibleLoggedOrders.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
              No visits logged for this selection on {data.dateIST}.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {paginatedLoggedOrders.map((o) => {
                const isExpanded = expandedOrderId === o.id;
                const hasDetails = o.items.length > 0 || Boolean(o.remarks);
                return (
                  <div key={o.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num text-zinc-500">
                            {formatTimeIST(o.createdAt)}
                          </span>
                          <span className="font-semibold text-zinc-900">{o.accountName}</span>
                          <span className="text-zinc-500 capitalize">
                            ({o.accountZone} · {o.accountType})
                          </span>
                          {!isRepLocked && (
                            <span className="text-zinc-600">· {o.repName}</span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-zinc-500">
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
                          <span>{o.dispatchStatus}</span>
                          {o.checkinLat !== null && o.checkinLng !== null && (
                            <span className="font-mono-num inline-flex items-center gap-0.5">
                              · <MapPin className="w-3 h-3 text-amber-700" />
                              {o.checkinLat.toFixed(3)}, {o.checkinLng.toFixed(3)}
                            </span>
                          )}
                          {o.remarks?.startsWith('[Phone Call Order]') && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-semibold">
                              Phone Call Order
                            </span>
                          )}
                          {o.remarks?.startsWith('[Digital / Office Order]') && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-semibold">
                              Digital / Office
                            </span>
                          )}
                          {(() => {
                            const sk = calculateSankrantiOffer(
                              o.accountType,
                              o.orderDate,
                              o.items,
                              resolveOrderSankrantiEnabled(o.applySankrantiOffer, globalSankrantiEnabled)
                            );
                            return sk.totalFreeLatkanPcs > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold">
                                +{sk.totalFreeLatkanPcs} FREE Latkan Pcs
                              </span>
                            ) : null;
                          })()}
                          {o.geoMismatch && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-semibold">
                              Geo Mismatch ({o.geoDistanceMeters}m)
                            </span>
                          )}
                          {o.photoUrl && (
                            <button
                              type="button"
                              onClick={() => setInspectPhoto(o.photoUrl)}
                              className="text-amber-800 underline cursor-pointer"
                            >
                              View Photo
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono-num font-bold text-sm text-zinc-900">
                          {formatINR(o.totalAmount)}
                        </span>
                        {hasDetails && (
                          <button
                            type="button"
                            onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                Hide <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                Details <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="ml-0 sm:ml-4 p-3 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-2 text-xs">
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
                          <p className="text-zinc-600 pt-1 border-t border-zinc-200/60">
                            <strong>Remarks:</strong> {o.remarks}
                          </p>
                        )}
                        {o.visitOutcome === 'Order Booked' && o.items.length > 0 && (
                          <div className="pt-1 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const receipt = buildShopkeeperWhatsAppReceipt({
                                  businessName: o.accountName,
                                  tier: o.accountType,
                                  dateIST: o.orderDate,
                                  items: o.items.map((it) => ({
                                    productId: it.productId,
                                    productName: it.productName || `SKU #${it.productId}`,
                                    fragrance: it.fragrance,
                                    qtyOuters: it.qtyOuters,
                                    appliedRate: Number(it.appliedRate),
                                    schemeApplied: it.schemeApplied || 'Standard',
                                    lineTotal: Number(it.lineTotal),
                                  })),
                                  totalAmount: Number(o.totalAmount),
                                  sankrantiEnabled: resolveOrderSankrantiEnabled(
                                    o.applySankrantiOffer,
                                    globalSankrantiEnabled
                                  ),
                                });
                                navigator.clipboard.writeText(receipt);
                                setFeedback({
                                  type: 'success',
                                  message: `Copied WhatsApp receipt for ${o.accountName}.`,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-zinc-200 text-xs font-medium text-zinc-800 hover:bg-zinc-100 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              Copy WhatsApp Receipt
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <PaginationBar
            page={visitLogPage}
            pageSize={10}
            totalItems={visibleLoggedOrders.length}
            onPageChange={setVisitLogPage}
            label="visits"
          />
        </div>

        {/* Today's Shop Sample Drops */}
        {(() => {
          const visibleSamples = (data.shopSamples || []).filter((s) =>
            s.sampleDate === data.dateIST &&
            (isRepLocked
              ? s.salesRepId === selectedRepId
              : logRepFilter === 'All' || s.salesRepId === logRepFilter)
          );
          if (visibleSamples.length === 0) return null;
          return (
            <div className="pt-4 border-t border-zinc-100 space-y-2.5">
              <h4 className="text-xs font-semibold text-zinc-700 uppercase tracking-wide">
                Logged Shop Samples Today ({visibleSamples.length})
              </h4>
              <div className="divide-y divide-zinc-100">
                {visibleSamples.map((s) => (
                  <div
                    key={s.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num text-zinc-500">
                          {formatTimeIST(s.createdAt)}
                        </span>
                        <span className="font-semibold text-zinc-900">{s.accountName}</span>
                        <span className="text-zinc-500 capitalize">({s.accountZone})</span>
                        {!isRepLocked && <span className="text-zinc-600">· {s.repName}</span>}
                      </div>
                      <p className="mt-0.5 text-zinc-600">
                        {s.productName} ({s.fragrance})
                        {s.notes ? ` · ${s.notes}` : ''}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono-num font-semibold text-emerald-800 shrink-0">
                      {s.qtyPieces} Single Pc{s.qtyPieces === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </section>

      {/* Private Daily Market Visit Feedback (Confidential to Chairman & Super Admin ONLY — hidden from Sales Manager) */}
      {canSubmitFieldFeedback && onSubmitFieldFeedback && (
        <section className="bg-white border border-indigo-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-indigo-700" />
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  Daily Market Visit Feedback to Chairman
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-bold">
                  <Lock className="w-2.5 h-2.5" />
                  Chairman &amp; Super Admin Only (Sales Manager Cannot View)
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                Report packing, product quality, competitor moves, dispatch/delivery issues, or scheme feedback directly to leadership.
              </p>
            </div>
            {fbSubmittedCountToday > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                {fbSubmittedCountToday} sent privately this session
              </span>
            )}
          </div>

          {fbBanner && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                fbBanner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {fbBanner.text}
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (fbSubmitting) return;
              setFbBanner(null);
              if (fbCategory === 'Other' && fbOtherSpecify.trim().length < 3) {
                setFbBanner({ type: 'error', text: 'Please specify the topic in "Other" remarks.' });
                return;
              }
              if (fbReviewText.trim().length < 5) {
                setFbBanner({ type: 'error', text: 'Please write a brief feedback description (at least 5 characters).' });
                return;
              }
              setFbSubmitting(true);
              try {
                await onSubmitFieldFeedback({
                  feedbackDate: data.dateIST,
                  category: fbCategory,
                  otherSpecify: fbCategory === 'Other' ? fbOtherSpecify.trim() : undefined,
                  reviewText: fbReviewText.trim(),
                  accountId: fbAccountId || undefined,
                  zoneName: fbZone.trim() || activeAccount?.zone || undefined,
                  photos: fbPhotos.map((p) => p.dataUrl),
                });
                setFbReviewText('');
                setFbOtherSpecify('');
                setFbPhotos([]);
                setFbSubmittedCountToday((c) => c + 1);
                setFbBanner({
                  type: 'success',
                  text: `Feedback (${fbCategory}) uploaded privately to Chairman & Super Admin.`,
                });
              } catch (err: any) {
                setFbBanner({
                  type: 'error',
                  text: err?.message || 'Could not upload market feedback.',
                });
              } finally {
                setFbSubmitting(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Feedback Category *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {FEEDBACK_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFbCategory(cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      fbCategory === cat
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {fbCategory === 'Other' && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Specify "Other" Topic in Remarks *
                </label>
                <input
                  required
                  value={fbOtherSpecify}
                  onChange={(e) => setFbOtherSpecify(e.target.value)}
                  placeholder="Enter exact feedback topic (e.g. Retailer poster stand request / Transporter delay)"
                  className="w-full min-h-[40px] border border-indigo-300 rounded-xl px-3.5 text-xs bg-white focus:outline-none focus:border-indigo-700"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Related Shop / Outlet (Optional)
                </label>
                <select
                  value={fbAccountId}
                  onChange={(e) => {
                    const aid = e.target.value;
                    setFbAccountId(aid);
                    const acc = allKnownAccounts.find((a) => a.id === aid);
                    if (acc?.zone) setFbZone(acc.zone);
                  }}
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs bg-white"
                >
                  <option value="">General Market Feedback (No specific shop)</option>
                  {allKnownAccounts.slice(0, 200).map((a) => (
                    <option key={`fb-acc-${a.id}`} value={a.id}>
                      {a.businessName} ({a.zone})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Market Zone / Area (Optional)
                </label>
                <input
                  value={fbZone}
                  onChange={(e) => setFbZone(e.target.value)}
                  placeholder={activeAccount?.zone ? `e.g. ${activeAccount.zone}` : 'e.g. Sillod / Phulambri'}
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3.5 text-xs bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Brief Review / Ground Observation *
              </label>
              <textarea
                required
                rows={3}
                value={fbReviewText}
                onChange={(e) => setFbReviewText(e.target.value)}
                placeholder={`Write brief ${fbCategory.toLowerCase()} feedback for Chairman & Super Admin...`}
                className="w-full border border-zinc-200 rounded-xl p-3 text-xs bg-white focus:outline-none focus:border-indigo-700"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-700">
                  Attach Photos (Optional · up to 5 photos)
                </label>
                <span className="text-[11px] text-zinc-500 font-mono-num">
                  {fbPhotos.length} / 5 selected
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {fbPhotos.map((ph, idx) => (
                  <div key={idx} className="relative w-16 h-16 rounded-xl border border-zinc-200 overflow-hidden bg-zinc-50">
                    <img src={ph.dataUrl} alt={`Feedback ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setFbPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/70 text-white cursor-pointer"
                      aria-label="Remove photo"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {fbPhotos.length < 5 && (
                  <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 hover:bg-indigo-50 text-xs font-semibold text-indigo-900 inline-flex items-center gap-2 cursor-pointer">
                    <Camera className="w-4 h-4 text-indigo-700" />
                    {fbCompressing ? 'Compressing...' : 'Add Photo(s)'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={fbCompressing}
                      className="hidden"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length === 0) return;
                        const remaining = 5 - fbPhotos.length;
                        const slice = files.slice(0, remaining);
                        setFbCompressing(true);
                        setFbBanner(null);
                        try {
                          const compressedList: Array<{ dataUrl: string; compressedKB: number }> = [];
                          for (const f of slice) {
                            const c = await compressStorefrontPhoto(f);
                            compressedList.push({ dataUrl: c.dataUrl, compressedKB: c.compressedKB });
                          }
                          setFbPhotos((prev) => [...prev, ...compressedList].slice(0, 5));
                        } catch (err: any) {
                          setFbBanner({
                            type: 'error',
                            text: err?.message || 'Could not process selected photo(s).',
                          });
                        } finally {
                          setFbCompressing(false);
                        }
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={fbSubmitting || fbCompressing}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                {fbSubmitting ? 'Uploading Privately...' : 'Upload Feedback to Chairman'}
              </button>
            </div>
          </form>
        </section>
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

      {/* Modal: 9:30 AM First Outlet Mandatory Photo Check-in */}
      {firstOutletModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-zinc-900">
                9:30 AM First Outlet Check-In
              </h3>
              <button
                type="button"
                onClick={() => setFirstOutletModal(false)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Capture the storefront of your first market outlet. The image is automatically
              compressed to 800px / 70% JPEG (~100KB) for rural 4G upload.
            </p>

            <label className="block w-full border-2 border-dashed border-zinc-300 hover:border-amber-700 rounded-xl p-6 text-center cursor-pointer transition-colors">
              <Camera className="w-6 h-6 mx-auto text-amber-800" />
              <p className="mt-2 text-xs font-semibold text-zinc-800">
                {compressingPhoto
                  ? 'Compressing image...'
                  : firstOutletPhoto
                  ? `Compressed: ${firstOutletPhoto.originalKB} KB → ${firstOutletPhoto.compressedKB} KB`
                  : 'Tap to Open Camera / Choose Storefront Photo'}
              </p>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFirstOutletPhotoSelect}
                className="hidden"
              />
            </label>

            {firstOutletPhoto && (
              <img
                src={firstOutletPhoto.dataUrl}
                alt="First outlet storefront"
                className="w-full h-44 object-cover rounded-xl border border-zinc-200"
              />
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFirstOutletModal(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!firstOutletPhoto || checkinBusy}
                onClick={handleFirstOutletCheckin}
                className="flex-1 min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {checkinBusy ? 'Saving...' : 'Confirm Check-In'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Onboard New Shop Account */}
      {showAddShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddShopSubmit}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-zinc-900">
                Onboard New Outlet / Party
              </h3>
              <button
                type="button"
                onClick={() => setShowAddShop(false)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                required
                value={newShop.businessName}
                onChange={(e) => setNewShop({ ...newShop, businessName: e.target.value })}
                placeholder="Shop / Agency Name *"
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={newShop.contactPerson}
                  onChange={(e) => setNewShop({ ...newShop, contactPerson: e.target.value })}
                  placeholder="Contact Person"
                  className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
                />
                <input
                  required
                  value={newShop.phone}
                  onChange={(e) => setNewShop({ ...newShop, phone: e.target.value })}
                  placeholder="Mobile / WhatsApp *"
                  className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={newShop.accountType}
                  onChange={(e) =>
                    setNewShop({ ...newShop, accountType: e.target.value as CustomerTier })
                  }
                  className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  {!isMarketingManager && <option value="retailer">Retailer (B2C)</option>}
                  <option value="wholesaler">
                    {isRepLocked ? 'Wholesaler (B2B · Apply for Approval)' : 'Wholesaler (B2B)'}
                  </option>
                  <option value="distributor">
                    {isRepLocked ? 'Distributor (B2B · Apply for Approval)' : 'Distributor (B2B)'}
                  </option>
                </select>
                <select
                  value={newShop.potentialTier}
                  onChange={(e) => setNewShop({ ...newShop, potentialTier: e.target.value })}
                  className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  <option value="Very High">Very High Potential</option>
                  <option value="High">High Potential</option>
                  <option value="Medium High">Medium High Potential</option>
                  <option value="Standard">Standard Potential</option>
                </select>
              </div>
              {isRepLocked &&
                (newShop.accountType === 'wholesaler' || newShop.accountType === 'distributor') && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                    <strong>B2B Approval Required:</strong> Sales Reps cannot add Wholesalers or Distributors directly. Submitting sends this request to the <strong>Sales Manager &amp; Super Admin</strong> for approval.
                  </div>
                )}
              <input
                required
                value={newShop.zone}
                onChange={(e) => setNewShop({ ...newShop, zone: e.target.value })}
                placeholder="Market Zone *"
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
              <input
                value={newShop.address}
                onChange={(e) => setNewShop({ ...newShop, address: e.target.value })}
                placeholder="Landmark / Full Address"
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
              <input
                value={newShop.gstin}
                onChange={(e) => setNewShop({ ...newShop, gstin: e.target.value.toUpperCase() })}
                maxLength={15}
                placeholder="Customer GST Number / GSTIN (if any, optional)"
                className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm font-mono-num uppercase"
              />
              {isRepLocked &&
                (newShop.accountType === 'wholesaler' || newShop.accountType === 'distributor') && (
                  <input
                    value={newShop.remarks}
                    onChange={(e) => setNewShop({ ...newShop, remarks: e.target.value })}
                    placeholder="Application note for Sales Manager (e.g. Monthly volume, party interest)"
                    className="w-full min-h-[44px] border border-zinc-200 rounded-xl px-3.5 text-sm"
                  />
                )}
              {canRemotePunch && (
                <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
                  <label className="block text-[11px] font-semibold text-indigo-950">
                    Google Maps Share Link or Coordinates (No GPS Check-In Needed)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      value={newShop.mapInput}
                      onChange={(e) => {
                        setNewShop({ ...newShop, mapInput: e.target.value });
                        setResolvedMapPin(null);
                      }}
                      placeholder="Paste maps.app.goo.gl link or 19.8762, 75.3433"
                      className="flex-1 min-h-[38px] border border-indigo-200 bg-white rounded-lg px-2.5 text-xs font-mono-num"
                    />
                    {onResolveMapCoords && (
                      <button
                        type="button"
                        disabled={!newShop.mapInput.trim() || resolvingMapPin}
                        onClick={async () => {
                          setResolvingMapPin(true);
                          setFeedback(null);
                          try {
                            const r = await onResolveMapCoords(newShop.mapInput.trim());
                            setResolvedMapPin({ lat: r.latitude, lng: r.longitude, source: r.source });
                          } catch (err: any) {
                            setFeedback({
                              type: 'error',
                              message: err?.message || 'Could not extract coordinates from link.',
                            });
                          } finally {
                            setResolvingMapPin(false);
                          }
                        }}
                        className="px-3 min-h-[38px] rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {resolvingMapPin ? 'Checking...' : 'Verify Pin'}
                      </button>
                    )}
                  </div>
                  {resolvedMapPin && (
                    <p className="text-[11px] font-mono-num text-emerald-800 font-semibold">
                      Pin Ready: {resolvedMapPin.lat.toFixed(6)}, {resolvedMapPin.lng.toFixed(6)} ({resolvedMapPin.source})
                    </p>
                  )}
                  <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={skipRemoteShopGps}
                      onChange={(e) => setSkipRemoteShopGps(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-amber-800"
                    />
                    <span>
                      Adding remotely — leave GPS blank if no link/coordinates pasted yet.
                    </span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddShop(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingShop}
                className="flex-1 min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {addingShop
                  ? 'Locking GPS & Saving...'
                  : isRepLocked &&
                    (newShop.accountType === 'wholesaler' || newShop.accountType === 'distributor')
                  ? 'Submit B2B Application'
                  : 'Save Outlet'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
