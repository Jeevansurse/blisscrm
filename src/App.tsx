import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  ClipboardList,
  Factory,
  KeyRound,
  LogOut,
  Package,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { ApiError, apiRequest } from './lib/api';
import { BootstrapPayload, LeadStage, UserRole } from './types';
import { getTodayIST } from './utils/istDate';
import { SignInScreen } from './components/SignInScreen';
import { OfflineBanner, PWAInstallButton } from './components/PWAControls';
import { FieldSalesView } from './components/FieldSalesView';
import { OwnerVitalsView } from './components/OwnerVitalsView';
import { LeadsAndSurveysView } from './components/LeadsAndSurveysView';
import { InventoryAndDispatchView } from './components/InventoryAndDispatchView';
import { ProductionAndPricingView } from './components/ProductionAndPricingView';
import { DeliveryView } from './components/DeliveryView';

type ModuleTab = 'field' | 'vitals' | 'leads' | 'inventory' | 'delivery' | 'production';

const OFFLINE_CACHE_KEY = 'bliss_crm_offline_cache_v1';

const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  owner: 'Chairman (Owner)',
  marketing_coordinator: 'Marketing Coordinator',
  sales_manager: 'Sales Manager',
  sales_rep: 'Field Sales Representative',
  production: 'Factory Supervisor',
  delivery: 'Delivery Person',
};

const NAV_ITEMS: {
  id: ModuleTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  roles: UserRole[];
}[] = [
  {
    id: 'field',
    label: 'Field Sales & Orders',
    shortLabel: 'Field',
    icon: ClipboardList,
    roles: ['superadmin', 'admin', 'marketing_coordinator', 'sales_manager', 'sales_rep', 'owner'],
  },
  {
    id: 'vitals',
    label: 'Executive Vitals',
    shortLabel: 'Vitals',
    icon: BarChart3,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager'],
  },
  {
    id: 'leads',
    label: 'B2B Leads & Surveys',
    shortLabel: 'Leads',
    icon: Briefcase,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager', 'sales_rep'],
  },
  {
    id: 'inventory',
    label: 'Inventory & Dispatch',
    shortLabel: 'Stock',
    icon: Package,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager', 'production'],
  },
  {
    id: 'delivery',
    label: 'Delivery & Route Sheet',
    shortLabel: 'Delivery',
    icon: Truck,
    roles: ['delivery', 'superadmin', 'admin', 'owner', 'marketing_coordinator', 'sales_manager'],
  },
  {
    id: 'production',
    label: 'Factory, Pricing & Team',
    shortLabel: 'Factory',
    icon: Factory,
    roles: ['superadmin', 'admin', 'owner', 'marketing_coordinator', 'production'],
  },
];

export default function App() {
  const { currentUser, authLoading, logout, getToken } = useAuth();
  const [dateIST, setDateIST] = useState<string>(() => getTodayIST());
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ModuleTab>('field');
  const [viewAsRole, setViewAsRole] = useState<UserRole | null>(null);

  // Change password modal state
  const [showPwModal, setShowPwModal] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwFeedback, setPwFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const fetchCRMData = useCallback(
    async (targetDate = dateIST) => {
      const token = getToken();
      if (!currentUser || !token) return;
      setLoading(true);
      setError(null);
      try {
        const payload = await apiRequest<BootstrapPayload>(
          `/api/bootstrap?date=${encodeURIComponent(targetDate)}`,
          token
        );
        setData(payload);

        // Offline Read Cache (stores today's beat shops, products & 3-tier rates for zero-signal zones)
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
        // Fallback to localStorage offline cache if network is unreachable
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
      } finally {
        setLoading(false);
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
    }
  }, [currentUser, dateIST, fetchCRMData]);

  const actualRole: UserRole =
    data?.currentUser?.role || currentUser?.role || 'sales_rep';
  const effectiveRole: UserRole = viewAsRole || actualRole;

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(effectiveRole)),
    [effectiveRole]
  );

  // Ensure activeTab is always valid for the selected role view
  useEffect(() => {
    if (visibleNav.length > 0 && !visibleNav.some((n) => n.id === activeTab)) {
      setActiveTab(visibleNav[0].id);
    }
  }, [effectiveRole, activeTab, visibleNav]);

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

  const currentTabObj = visibleNav.find((n) => n.id === activeTab) || visibleNav[0];
  const canSwitchRolePreview =
    actualRole === 'superadmin' ||
    actualRole === 'marketing_coordinator' ||
    actualRole === 'owner';
  const roleSwitchOptions = (Object.entries(ROLE_LABELS) as [UserRole, string][]).filter(
    ([val]) => actualRole === 'superadmin' || val !== 'superadmin'
  );

  const lowStockCount = data?.stockSummary.filter((s) => s.isLowStock).length || 0;

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-zinc-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-zinc-200 z-30">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-zinc-100">
          <img src="/icon.svg" alt="Bliss" className="w-8 h-8 rounded-lg shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-zinc-900 truncate">
              Bliss Agarbatti
            </p>
            <p className="text-[11px] text-zinc-500 truncate">AF Enterprises CRM</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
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
                {item.id === 'inventory' && lowStockCount > 0 && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold ${
                      active ? 'text-amber-200' : 'text-red-600'
                    }`}
                  >
                    {lowStockCount}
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
                onChange={(e) => setViewAsRole(e.target.value as UserRole)}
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
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-900 truncate">
                {data?.currentUser?.fullName || currentUser.fullName}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                {ROLE_LABELS[data?.currentUser?.role || currentUser.role]}
              </p>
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
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        <OfflineBanner cachedAt={cachedAt} />

        {/* Compact Top Header */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-zinc-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon.svg"
              alt="Bliss"
              className="w-7 h-7 rounded-lg lg:hidden shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-zinc-900 truncate">
                {currentTabObj?.label || 'Bliss CRM'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <input
              type="date"
              value={dateIST}
              onChange={(e) => setDateIST(e.target.value || getTodayIST())}
              aria-label="Select IST date"
              className="h-9 border border-zinc-200 rounded-lg px-2.5 text-xs font-mono-num bg-zinc-50 text-zinc-800"
            />
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => fetchCRMData(dateIST)}
              disabled={loading}
              className="h-9 px-3 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 max-w-7xl w-full mx-auto space-y-5">
          {canSwitchRolePreview && (
            <div className="lg:hidden flex items-center justify-between gap-3 bg-white border border-zinc-200 rounded-xl px-3.5 py-2">
              <span className="text-xs font-medium text-zinc-500">Role View</span>
              <select
                value={effectiveRole}
                onChange={(e) => setViewAsRole(e.target.value as UserRole)}
                className="text-xs font-semibold text-zinc-900 bg-transparent focus:outline-none"
              >
                {roleSwitchOptions.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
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
            <>
              {activeTab === 'field' && (
                <FieldSalesView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onSubmitOrder={(payload) => authedCall('/api/orders', 'POST', payload)}
                  onCreateAccount={(payload) => authedCall('/api/accounts', 'POST', payload)}
                  onBeatCheckin={(payload) => authedCall('/api/beats/checkin', 'POST', payload)}
                />
              )}

              {activeTab === 'vitals' && (
                <OwnerVitalsView
                  data={data}
                  activeRole={effectiveRole}
                  onSaveBeat={(payload) => authedCall('/api/beats', 'POST', payload)}
                />
              )}

              {activeTab === 'leads' && (
                <LeadsAndSurveysView
                  data={data}
                  activeRole={effectiveRole}
                  onCreateLead={(payload) => authedCall('/api/leads', 'POST', payload)}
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

              {activeTab === 'inventory' && (
                <InventoryAndDispatchView
                  data={data}
                  activeRole={effectiveRole}
                  onDispatchOrder={(orderId, dispatchStatus) =>
                    authedCall(`/api/orders/${orderId}/dispatch`, 'PATCH', { dispatchStatus })
                  }
                  onLogMovement={(payload) =>
                    authedCall('/api/inventory/movements', 'POST', payload)
                  }
                />
              )}

              {activeTab === 'delivery' && (
                <DeliveryView
                  data={data}
                  activeRole={effectiveRole}
                  actualRole={actualRole}
                  onUpdateDeliveryStatus={(orderId, dispatchStatus) =>
                    authedCall(`/api/orders/${orderId}/dispatch`, 'PATCH', { dispatchStatus })
                  }
                />
              )}

              {activeTab === 'production' && (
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
                  onUpdatePrice={(id, priceWithScheme, priceWithoutScheme, notes) =>
                    authedCall(`/api/prices/${id}`, 'PATCH', {
                      priceWithScheme,
                      priceWithoutScheme,
                      notes,
                    })
                  }
                  onCreateUser={(payload) => authedCall('/api/users', 'POST', payload)}
                  onUpdateUserRole={(userId, role, assignedZone, newPassword, isActive) =>
                    authedCall(`/api/users/${userId}`, 'PATCH', {
                      role,
                      assignedZone,
                      ...(isActive !== undefined ? { isActive } : {}),
                      ...(newPassword ? { newPassword } : {}),
                    })
                  }
                />
              )}
            </>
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
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-zinc-200 pb-safe">
        <div
          className="grid items-center h-14"
          style={{ gridTemplateColumns: `repeat(${visibleNav.length}, minmax(0, 1fr))` }}
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-amber-800' : 'text-zinc-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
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
