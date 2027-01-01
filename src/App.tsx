import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  ClipboardList,
  Eye,
  Factory,
  IndianRupee,
  KeyRound,
  LogOut,
  Package,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { ApiError, apiRequest } from './lib/api';
import {
  Account,
  BootstrapPayload,
  LeadStage,
  OrderRecord,
  RangeReportPayload,
  RepLocationPing,
  UserRole,
} from './types';
import { getTodayIST } from './utils/istDate';
import { SignInScreen } from './components/SignInScreen';
import { OfflineBanner, PWAInstallButton } from './components/PWAControls';
import { UserAvatar } from './components/UserAvatar';
import { isMarketingManagerRole } from './utils/crmLogic';

const FieldSalesView = lazy(() =>
  import('./components/FieldSalesView').then((m) => ({ default: m.FieldSalesView }))
);
const OwnerVitalsView = lazy(() =>
  import('./components/OwnerVitalsView').then((m) => ({ default: m.OwnerVitalsView }))
);
const LeadsAndSurveysView = lazy(() =>
  import('./components/LeadsAndSurveysView').then((m) => ({ default: m.LeadsAndSurveysView }))
);
const InventoryAndDispatchView = lazy(() =>
  import('./components/InventoryAndDispatchView').then((m) => ({
    default: m.InventoryAndDispatchView,
  }))
);
const ProductionAndPricingView = lazy(() =>
  import('./components/ProductionAndPricingView').then((m) => ({
    default: m.ProductionAndPricingView,
  }))
);
const DeliveryView = lazy(() =>
  import('./components/DeliveryView').then((m) => ({ default: m.DeliveryView }))
);
const AccountingView = lazy(() =>
  import('./components/AccountingView').then((m) => ({ default: m.AccountingView }))
);

type ModuleTab =
  | 'field'
  | 'vitals'
  | 'leads'
  | 'inventory'
  | 'delivery'
  | 'production'
  | 'accounting';

const OFFLINE_CACHE_KEY = 'bliss_crm_offline_cache_v1';
const VALID_TABS: ModuleTab[] = [
  'field',
  'vitals',
  'leads',
  'inventory',
  'delivery',
  'production',
  'accounting',
];

const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  owner: 'Chairman (Owner)',
  marketing_coordinator: 'Marketing Coordinator',
  marketing_manager: 'Marketing Manager',
  marketing_manager_2: 'Area / Field Marketing Manager',
  sales_manager: 'Sales Manager',
  sales_rep: 'Field Sales Representative',
  production: 'Factory Supervisor',
  dispatch: 'Dispatch Person',
  delivery: 'Delivery Person',
  accountant: 'Accountant (Billing)',
};

const NAV_ITEMS: {
  id: ModuleTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  roles: UserRole[];
}[] = [
  {
    id: 'vitals',
    label: 'Executive Vitals',
    shortLabel: 'Vitals',
    icon: BarChart3,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager'],
  },
  {
    id: 'field',
    label: 'Field Sales & Orders',
    shortLabel: 'Field',
    icon: ClipboardList,
    roles: ['superadmin', 'admin', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_rep', 'owner'],
  },
  {
    id: 'leads',
    label: 'B2B Leads & Surveys',
    shortLabel: 'Leads',
    icon: Briefcase,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2'],
  },
  {
    id: 'inventory',
    label: 'Inventory & Dispatch',
    shortLabel: 'Stock',
    icon: Package,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager', 'production'],
  },
  {
    id: 'delivery',
    label: 'Delivery & Route Sheet',
    shortLabel: 'Delivery',
    icon: Truck,
    roles: ['delivery', 'dispatch', 'accountant', 'superadmin', 'admin', 'owner', 'marketing_coordinator', 'marketing_manager', 'marketing_manager_2', 'sales_manager'],
  },
  {
    id: 'accounting',
    label: 'Billing & Accounts',
    shortLabel: 'Accounts',
    icon: IndianRupee,
    roles: ['superadmin', 'accountant', 'admin', 'owner', 'marketing_coordinator'],
  },
  {
    id: 'production',
    label: 'Factory, Pricing & Data',
    shortLabel: 'Factory',
    icon: Factory,
    roles: ['superadmin', 'marketing_coordinator', 'production'],
  },
];

function getDefaultTabForRole(role: UserRole): ModuleTab {
  if (role === 'admin' || role === 'owner' || role === 'sales_manager') return 'vitals';
  if (role === 'accountant') return 'accounting';
  if (role === 'delivery' || role === 'dispatch') return 'delivery';
  if (role === 'production') return 'inventory';
  if (isMarketingManagerRole(role)) return 'field';
  return 'field';
}

function readTabFromHash(): ModuleTab | null {
  if (typeof window === 'undefined') return null;
  const raw = window.location.hash.replace(/^#/, '').trim() as ModuleTab;
  return VALID_TABS.includes(raw) ? raw : null;
}

export default function App() {
  const { currentUser, authLoading, logout, getToken } = useAuth();
  const [dateIST, setDateIST] = useState<string>(() => getTodayIST());
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ModuleTab>(() => readTabFromHash() || 'field');
  const [viewAsRole, setViewAsRole] = useState<UserRole | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  // Change password modal state
  const [showPwModal, setShowPwModal] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwFeedback, setPwFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const fetchCRMData = useCallback(
    async (targetDate = dateIST, silent = false) => {
      const token = getToken();
      if (!currentUser || !token) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const payload = await apiRequest<BootstrapPayload>(
          `/api/bootstrap?date=${encodeURIComponent(targetDate)}`,
          token
        );
        setData(payload);

        const syncStamp = new Date().toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
        });
        setCachedAt(syncStamp);
        try {
          localStorage.setItem(
            OFFLINE_CACHE_KEY,
            JSON.stringify({ cachedAt: syncStamp, payload })
          );
        } catch {
          // Ignore storage quota errors
        }
      } catch (err: any) {
        if (err instanceof ApiError && err.status === 401) {
          await logout();
          return;
        }
        if (!silent) {
          try {
            const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed?.payload) {
                setData(parsed.payload);
                setCachedAt(parsed.cachedAt || null);
              }
            }
          } catch {
            // Ignore cache parse error
          }
          setError(err?.message || 'Unable to sync live CRM data.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [currentUser, dateIST, getToken, logout]
  );

  useEffect(() => {
    if (currentUser) {
      fetchCRMData(dateIST);
    } else {
      setData(null);
      setViewAsRole(null);
      prevUserIdRef.current = null;
    }
  }, [currentUser, dateIST, fetchCRMData]);

  const actualRole: UserRole =
    data?.currentUser?.role || currentUser?.role || 'sales_rep';
  const effectiveRole: UserRole = viewAsRole || actualRole;

  // Lightweight background GPS heartbeat while sales_rep or marketing_manager(1/2) has CRM open
  useEffect(() => {
    if (!currentUser || (actualRole !== 'sales_rep' && !isMarketingManagerRole(actualRole))) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    let cancelled = false;
    const sendHeartbeat = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const token = getToken();
      if (!token) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          apiRequest('/api/tracking/ping', token, {
            method: 'POST',
            body: JSON.stringify({
              lat: Number(pos.coords.latitude.toFixed(6)),
              lng: Number(pos.coords.longitude.toFixed(6)),
              accuracyM: Math.round(pos.coords.accuracy || 0),
              source: 'heartbeat',
            }),
          }).catch(() => {
            // Silent ignore when offline or permission unavailable
          });
        },
        () => {
          // Silent ignore
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
      );
    };

    sendHeartbeat();
    const intervalId = window.setInterval(sendHeartbeat, 180000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') sendHeartbeat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currentUser, actualRole, getToken]);

  // Silent 60s lightweight map-only poll (/api/tracking/live) for Chairman / Super Admin / Coordinator / Sales Manager
  useEffect(() => {
    if (!currentUser || activeTab !== 'vitals') return;
    if (
      effectiveRole !== 'superadmin' &&
      effectiveRole !== 'owner' &&
      effectiveRole !== 'admin' &&
      effectiveRole !== 'marketing_coordinator' &&
      effectiveRole !== 'sales_manager'
    ) {
      return;
    }
    const id = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      const token = getToken();
      if (!token) return;
      try {
        const res = await apiRequest<{ dateIST: string; repLocations: RepLocationPing[] }>(
          `/api/tracking/live?date=${encodeURIComponent(dateIST)}`,
          token
        );
        setData((prev) => (prev ? { ...prev, repLocations: res.repLocations } : prev));
      } catch {
        // Silent ignore on network glitch
      }
    }, 60000);
    return () => window.clearInterval(id);
  }, [currentUser, activeTab, effectiveRole, dateIST, getToken]);

  const searchAccounts = useCallback(
    async (
      q: string,
      tier = 'all',
      limit = 50,
      includeInactive = false
    ): Promise<Account[]> => {
      const token = getToken();
      if (!token) return [];
      const res = await apiRequest<{ accounts: Account[]; total: number }>(
        `/api/accounts?q=${encodeURIComponent(q)}&tier=${encodeURIComponent(tier)}&limit=${limit}${
          includeInactive ? '&includeInactive=1' : ''
        }`,
        token
      );
      return res.accounts || [];
    },
    [getToken]
  );

  const fetchDeliveryOrdersByDate = useCallback(
    async (query: string | { date?: string; dateFrom?: string; dateTo?: string }) => {
      const token = getToken();
      if (!token) return [];
      const url =
        typeof query === 'string'
          ? `/api/delivery/orders?date=${encodeURIComponent(query)}`
          : query.dateFrom && query.dateTo
          ? `/api/delivery/orders?dateFrom=${encodeURIComponent(query.dateFrom)}&dateTo=${encodeURIComponent(query.dateTo)}`
          : `/api/delivery/orders?date=${encodeURIComponent(query.date || dateIST)}`;
      const res = await apiRequest<{ dateIST: string; orders: OrderRecord[] }>(url, token);
      return res.orders || [];
    },
    [getToken, dateIST]
  );

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(effectiveRole)),
    [effectiveRole]
  );

  // Set initial tab on user sign-in / user switch
  useEffect(() => {
    if (!currentUser) return;
    if (prevUserIdRef.current !== currentUser.id) {
      prevUserIdRef.current = currentUser.id;
      const hashTab = readTabFromHash();
      const role = data?.currentUser?.role || currentUser.role;
      const roleNav = NAV_ITEMS.filter((n) => n.roles.includes(role));
      if (hashTab && roleNav.some((n) => n.id === hashTab)) {
        setActiveTab(hashTab);
      } else {
        setActiveTab(getDefaultTabForRole(role));
      }
    }
  }, [currentUser, data?.currentUser?.role]);

  // Derived safe tab prevents unauthorized views from ever mounting for a frame
  const effectiveTab: ModuleTab = visibleNav.some((n) => n.id === activeTab)
    ? activeTab
    : visibleNav[0]?.id || getDefaultTabForRole(effectiveRole);

  // Keep state and URL hash in sync & support browser back/forward
  useEffect(() => {
    if (!currentUser) return;
    if (effectiveTab !== activeTab) {
      setActiveTab(effectiveTab);
    }
    const targetHash = `#${effectiveTab}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [currentUser, effectiveTab, activeTab]);

  useEffect(() => {
    const onHashChange = () => {
      const hashTab = readTabFromHash();
      if (hashTab && visibleNav.some((n) => n.id === hashTab)) {
        setActiveTab(hashTab);
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [visibleNav]);

  const navigateToTab = useCallback((tabId: ModuleTab) => {
    setActiveTab(tabId);
    if (typeof window !== 'undefined') {
      const targetHash = `#${tabId}`;
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash);
      }
      window.scrollTo({ top: 0 });
    }
  }, []);

  const authedCall = async <T,>(path: string, method: string, body?: any): Promise<T> => {
    const token = getToken();
    if (!token) {
      await logout();
      throw new Error('Please sign in again.');
    }
    try {
      const res = await apiRequest<T>(path, token, {
        method,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      await fetchCRMData(dateIST);
      return res;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await logout();
      }
      throw err;
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    if (pwForm.newPassword.length < 6) {
      setPwFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwFeedback({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    const token = getToken();
    if (!token) return;
    setPwBusy(true);
    try {
      await apiRequest('/api/auth/change-password', token, {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      setPwFeedback({ type: 'success', text: 'Password updated successfully.' });
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      setPwFeedback({ type: 'error', text: err?.message || 'Could not update password.' });
    } finally {
      setPwBusy(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] flex items-center justify-center text-sm text-zinc-600">
        Loading Bliss Premium Agarbatti CRM...
      </div>
    );
  }

  if (!currentUser) {
    return <SignInScreen />;
  }

  const currentTabObj = visibleNav.find((n) => n.id === effectiveTab) || visibleNav[0];
  const canSwitchRolePreview =
    actualRole === 'superadmin' ||
    actualRole === 'marketing_coordinator';
  const roleSwitchOptions = (Object.entries(ROLE_LABELS) as [UserRole, string][]).filter(
    ([val]) => actualRole === 'superadmin' || val !== 'superadmin'
  );

  const lowStockCount = data?.stockSummary.filter((s) => s.isLowStock).length || 0;
  const pendingDeliveryCount =
    data?.deliveryOrders?.filter(
      (o) => o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Dispatched'
    ).length || 0;

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-zinc-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-zinc-200 z-30 print:hidden">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-zinc-100">
          <img
            src="/pwa-192x192.png"
            alt="AI Enterprises"
            className="w-9 h-9 rounded-lg border border-zinc-200 bg-white object-contain p-0.5 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-zinc-900 truncate">
              Bliss Agarbatti
            </p>
            <p className="text-[11px] text-zinc-500 truncate">AI Enterprises CRM</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            const badgeCount =
              item.id === 'inventory'
                ? lowStockCount
                : item.id === 'delivery'
                ? pendingDeliveryCount
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToTab(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-amber-800 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold ${
                      active
                        ? 'text-amber-200'
                        : item.id === 'inventory'
                        ? 'text-red-600'
                        : 'text-amber-800'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-zinc-100 space-y-3">
          {canSwitchRolePreview && (
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Workspace Role View
              </label>
              <select
                value={effectiveRole}
                onChange={(e) => {
                  const nextRole = e.target.value as UserRole;
                  setViewAsRole(nextRole === actualRole ? null : nextRole);
                }}
                className="w-full min-h-[36px] border border-zinc-200 rounded-lg px-2.5 text-xs bg-zinc-50 text-zinc-800"
              >
                {roleSwitchOptions.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar
                name={data?.currentUser?.fullName || currentUser.fullName}
                avatarUrl={data?.currentUser?.avatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-900 truncate">
                  {data?.currentUser?.fullName || currentUser.fullName}
                </p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {ROLE_LABELS[actualRole]}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPwFeedback(null);
                  setShowPwModal(true);
                }}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                title="Change Password"
                aria-label="Change Password"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-h-screen">
        <OfflineBanner cachedAt={cachedAt} />

        {/* Compact Top Header */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-zinc-200 print:hidden">
          <div className="h-14 lg:h-16 px-4 lg:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar
                name={data?.currentUser?.fullName || currentUser.fullName}
                avatarUrl={data?.currentUser?.avatarUrl}
                size="sm"
                className="lg:hidden"
              />
              <div className="min-w-0">
                <h1 className="font-display text-sm sm:text-base font-bold text-zinc-900 truncate">
                  {currentTabObj?.label || 'Bliss CRM'}
                </h1>
                <p className="lg:hidden text-[11px] text-zinc-500 truncate">
                  {data?.currentUser?.fullName || currentUser.fullName} · {ROLE_LABELS[actualRole]}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                type="date"
                value={dateIST}
                onChange={(e) => setDateIST(e.target.value || getTodayIST())}
                aria-label="Select IST date"
                className="hidden sm:block h-9 border border-zinc-200 rounded-lg px-2.5 text-xs font-mono-num bg-zinc-50 text-zinc-800"
              />
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => fetchCRMData(dateIST)}
                disabled={loading}
                className="h-9 px-2.5 sm:px-3 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                aria-label="Refresh CRM data"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPwFeedback(null);
                  setShowPwModal(true);
                }}
                className="lg:hidden h-9 w-9 rounded-lg border border-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer"
                aria-label="Change password"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                className="lg:hidden h-9 w-9 rounded-lg border border-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Date & Role Preview Strip */}
          <div className="sm:hidden px-4 py-2 border-t border-zinc-100 bg-zinc-50/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-zinc-500">IST Date</span>
              <input
                type="date"
                value={dateIST}
                onChange={(e) => setDateIST(e.target.value || getTodayIST())}
                aria-label="Select IST date mobile"
                className="h-8 border border-zinc-200 rounded-lg px-2 text-xs font-mono-num bg-white text-zinc-800"
              />
            </div>
            {canSwitchRolePreview && (
              <select
                value={effectiveRole}
                onChange={(e) => {
                  const nextRole = e.target.value as UserRole;
                  setViewAsRole(nextRole === actualRole ? null : nextRole);
                }}
                aria-label="Role view"
                className="h-8 max-w-[160px] border border-zinc-200 rounded-lg px-2 text-xs font-medium bg-white text-zinc-800"
              >
                {roleSwitchOptions.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 max-w-7xl w-full mx-auto space-y-5">
          {viewAsRole && viewAsRole !== actualRole && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 font-medium">
                <Eye className="w-4 h-4 text-amber-800 shrink-0" />
                Role Preview Mode: Viewing as <strong>{ROLE_LABELS[effectiveRole]}</strong>
              </span>
              <button
                type="button"
                onClick={() => setViewAsRole(null)}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Exit Preview
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => fetchCRMData(dateIST)}
                className="font-semibold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {!data ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-28 rounded-2xl bg-white border border-zinc-200 p-5 animate-pulse"
                >
                  <div className="h-3 w-24 bg-zinc-200 rounded" />
                  <div className="mt-4 h-7 w-20 bg-zinc-200 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="h-40 rounded-2xl bg-white border border-zinc-200 p-5 animate-pulse" />
              }
            >
              {effectiveTab === 'field' && (
                <FieldSalesView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onSubmitOrder={(payload) => authedCall('/api/orders', 'POST', payload)}
                  onCreateAccount={(payload) => authedCall('/api/accounts', 'POST', payload)}
                  onBeatCheckin={(payload) => authedCall('/api/beats/checkin', 'POST', payload)}
                  onLogShopSample={(payload) => authedCall('/api/shop-samples', 'POST', payload)}
                  onSubmitFieldFeedback={(payload) => authedCall('/api/field-feedbacks', 'POST', payload)}
                  onToggleSankrantiOffer={
                    actualRole === 'superadmin'
                      ? async (enabled) => {
                          await authedCall('/api/settings/sankranti-offer', 'PATCH', { enabled });
                        }
                      : undefined
                  }
                  onSearchAccounts={(q) => searchAccounts(q, 'all', 50)}
                  onResolveMapCoords={async (input) => {
                    const token = getToken();
                    if (!token) throw new Error('Please sign in again.');
                    return apiRequest<{ latitude: number; longitude: number; source: string }>(
                      '/api/utils/resolve-map-coords',
                      token,
                      {
                        method: 'POST',
                        body: JSON.stringify({ input }),
                      }
                    );
                  }}
                />
              )}

              {effectiveTab === 'vitals' && (
                <OwnerVitalsView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onSaveBeat={(payload) => authedCall('/api/beats', 'POST', payload)}
                  onUploadRepBeatShops={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? (payload) => authedCall('/api/beats/shop-list', 'POST', payload)
                      : undefined
                  }
                  onClearRepBeatShops={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? (salesRepId, beatDate) => {
                          const qs = new URLSearchParams({ salesRepId, beatDate });
                          return authedCall(`/api/beats/shop-list?${qs.toString()}`, 'DELETE');
                        }
                      : undefined
                  }
                  onApproveOrder={(orderId) => authedCall(`/api/orders/${orderId}/approve`, 'PATCH', {})}
                  onEditOrder={(orderId, payload) =>
                    authedCall(`/api/orders/${orderId}`, 'PATCH', payload)
                  }
                  onReviewB2BApplication={(appId, payload) =>
                    authedCall(`/api/account-applications/${appId}`, 'PATCH', payload)
                  }
                  onFetchRangeReport={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? async (dateFrom, dateTo) => {
                          const token = getToken();
                          if (!token) throw new Error('Please sign in again.');
                          const qs = new URLSearchParams({ dateFrom, dateTo });
                          return apiRequest<RangeReportPayload>(
                            `/api/reports/range?${qs.toString()}`,
                            token
                          );
                        }
                      : undefined
                  }
                  onRefresh={() => fetchCRMData(dateIST)}
                  refreshing={loading}
                />
              )}

              {effectiveTab === 'leads' && (
                <LeadsAndSurveysView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onCreateLead={(payload) => authedCall('/api/leads', 'POST', payload)}
                  onBulkImportLeads={(payload) => authedCall('/api/leads/bulk', 'POST', payload)}
                  onLogLeadSample={(leadId, payload) =>
                    authedCall(`/api/leads/${leadId}/sample`, 'POST', payload)
                  }
                  onUpdateLeadStage={(
                    leadId: string,
                    payload: {
                      stage: LeadStage;
                      nextFollowupDate?: string | null;
                      competitorNotes?: string | null;
                    }
                  ) => authedCall(`/api/leads/${leadId}`, 'PATCH', payload)}
                  onCreateSurvey={(payload) =>
                    authedCall('/api/competitor-surveys', 'POST', payload)
                  }
                />
              )}

              {effectiveTab === 'inventory' && (
                <InventoryAndDispatchView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onDispatchOrder={(orderId, dispatchStatus, reason) =>
                    authedCall(`/api/orders/${orderId}/dispatch`, 'PATCH', {
                      dispatchStatus,
                      ...(reason ? { reason } : {}),
                    })
                  }
                  onEditOrder={(orderId, payload) =>
                    authedCall(`/api/orders/${orderId}`, 'PATCH', payload)
                  }
                  onLogMovement={(payload) =>
                    authedCall('/api/inventory/movements', 'POST', payload)
                  }
                />
              )}

              {effectiveTab === 'delivery' && (
                <DeliveryView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onFetchOrdersByDate={fetchDeliveryOrdersByDate}
                  onEditOrder={(orderId, payload) =>
                    authedCall(`/api/orders/${orderId}`, 'PATCH', payload)
                  }
                  onApproveOrder={(orderId) =>
                    authedCall(`/api/orders/${orderId}/approve`, 'PATCH', {})
                  }
                  onUpdateDeliveryStatus={(orderId, dispatchStatus, collection) =>
                    authedCall(`/api/orders/${orderId}/dispatch`, 'PATCH', {
                      dispatchStatus,
                      ...collection,
                    })
                  }
                  onUpdateAccountLocation={async (accountId, latitude, longitude) => {
                    await authedCall(`/api/accounts/${accountId}/location`, 'PATCH', {
                      latitude,
                      longitude,
                    });
                  }}
                  onCreateTrip={(payload) => authedCall('/api/delivery/trips', 'POST', payload)}
                  onHandoverTrip={(tripId, payload) =>
                    authedCall(`/api/delivery/trips/${tripId}/handover`, 'PATCH', payload)
                  }
                />
              )}

              {effectiveTab === 'accounting' && (
                <AccountingView
                  bootstrapData={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  getToken={getToken}
                  onRefreshBootstrap={() => fetchCRMData(dateIST)}
                />
              )}

              {effectiveTab === 'production' && (
                <ProductionAndPricingView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onLogBatch={(payload) =>
                    authedCall('/api/production/batches', 'POST', payload)
                  }
                  onUpdateRawMaterial={(id, currentStock, minReorderLevel) =>
                    authedCall(`/api/raw-materials/${id}`, 'PATCH', {
                      currentStock,
                      minReorderLevel,
                    })
                  }
                  onCreateProduct={(payload) =>
                    authedCall('/api/products', 'POST', payload)
                  }
                  onUpdateProduct={(productId, payload) =>
                    authedCall(`/api/products/${productId}`, 'PATCH', payload)
                  }
                  onDeleteProduct={(productId) =>
                    authedCall(`/api/products/${productId}`, 'DELETE')
                  }
                  onUpdatePrice={(id, priceWithScheme, priceWithoutScheme, notes) =>
                    authedCall(`/api/prices/${id}`, 'PATCH', {
                      priceWithScheme,
                      priceWithoutScheme,
                      notes,
                    })
                  }
                  onRecalculateMargins={async () => {
                    await authedCall('/api/prices/recalculate-margins', 'POST', {});
                  }}
                  onToggleSankrantiOffer={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? async (enabled: boolean) => {
                          await authedCall('/api/settings/sankranti-offer', 'PATCH', { enabled });
                        }
                      : undefined
                  }
                  onCreateAccount={(payload) => authedCall('/api/accounts', 'POST', payload)}
                  onUpdateAccount={(accountId, payload) =>
                    authedCall(`/api/accounts/${accountId}`, 'PATCH', payload)
                  }
                  onDeleteAccount={(accountId) =>
                    authedCall(`/api/accounts/${accountId}`, 'DELETE')
                  }
                  onSearchAccounts={(q, tier) =>
                    searchAccounts(
                      q,
                      tier,
                      100,
                      actualRole === 'superadmin' && effectiveRole === 'superadmin'
                    )
                  }
                  onCreateUser={(payload) => authedCall('/api/users', 'POST', payload)}
                  onUpdateUserRole={(userId, payload) =>
                    authedCall(`/api/users/${userId}`, 'PATCH', payload)
                  }
                  onUploadUserAvatar={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? (userId, avatarDataUrl) =>
                          authedCall(`/api/users/${userId}/avatar`, 'POST', { avatarDataUrl })
                      : undefined
                  }
                  onRemoveUserAvatar={
                    actualRole === 'superadmin' && effectiveRole === 'superadmin'
                      ? (userId) => authedCall(`/api/users/${userId}/avatar`, 'DELETE')
                      : undefined
                  }
                  onCreateSampleProduct={(payload) =>
                    authedCall('/api/sample-products', 'POST', payload)
                  }
                  onUpdateSampleProduct={(id, payload) =>
                    authedCall(`/api/sample-products/${id}`, 'PATCH', payload)
                  }
                  onDeleteSampleProduct={(id) =>
                    authedCall(`/api/sample-products/${id}`, 'DELETE')
                  }
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {/* Modal: Change Own Password */}
      {showPwModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-sm bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900">
                Change Your Password
              </h3>
              <button
                type="button"
                onClick={() => setShowPwModal(false)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwFeedback && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                  pwFeedback.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {pwFeedback.text}
              </div>
            )}

            <div className="space-y-3">
              <input
                type="password"
                required
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                placeholder="Current password"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={pwForm.newPassword}
                onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                placeholder="New password (min 6 characters)"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={pwForm.confirmPassword}
                onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                placeholder="Confirm new password"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3.5 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPwModal(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={pwBusy}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {pwBusy ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-zinc-200 pb-safe print:hidden">
        <div
          className="grid items-center h-14 px-1"
          style={{ gridTemplateColumns: `repeat(${visibleNav.length}, minmax(0, 1fr))` }}
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            const hasAlert =
              (item.id === 'inventory' && lowStockCount > 0) ||
              (item.id === 'delivery' && pendingDeliveryCount > 0);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToTab(item.id)}
                className={`relative min-h-[44px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-amber-800' : 'text-zinc-500'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                  {hasAlert && (
                    <span
                      className={`absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full ${
                        item.id === 'inventory' ? 'bg-red-600' : 'bg-amber-700'
                      }`}
                    />
                  )}
                </div>
                <span className="text-[10px] font-semibold tracking-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
