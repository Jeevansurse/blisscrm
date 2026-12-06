import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAControls';

export const SignInScreen: React.FC = () => {
  const { signIn, loginBusy, authError, clearAuthError } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password || loginBusy) return;
    await signIn(identifier, password);
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-zinc-900 flex flex-col">
      <header className="border-b border-zinc-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt="Bliss Premium Agarbatti"
              className="w-8 h-8 rounded-lg"
            />
            <span className="font-display text-lg font-bold tracking-tight text-zinc-900">
              Bliss Premium Agarbatti
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/how-to-use.html"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 min-h-[36px] rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 inline-flex items-center whitespace-nowrap"
            >
              User Guide
            </a>
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 bg-white border border-zinc-200 rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-amber-800 tracking-wide">
                AF Enterprises · Field Sales &amp; Manufacturing ERP
              </p>
              <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 leading-tight">
                Unified CRM, 3-Tier Order Booking &amp; Factory Operations
              </h1>
              <p className="mt-4 text-sm sm:text-base text-zinc-600 leading-relaxed max-w-xl">
                Replace paper beat sheets and manual reporting with a mobile-first workspace
                connecting Field Sales Representatives, B2B distributors, warehouse stock reservations, and
                daily factory production.
              </p>
            </div>

            <div className="mt-8 pt-8 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <p className="text-sm font-semibold text-zinc-900">01. Field Sales &amp; 3-Tier Rates</p>
                <p className="mt-1 text-xs text-zinc-600 leading-relaxed">
                  Auto-locked Retailer, Wholesaler &amp; Distributor outer rates, geo-fenced check-ins, and compressed storefront photos.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-900">02. B2B Pipeline &amp; Surveys</p>
                <p className="mt-1 text-xs text-zinc-600 leading-relaxed">
                  Track stockist leads from first contact to auto-created accounts alongside competitor pricing logs.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-900">03. Live Inventory Ledger</p>
                <p className="mt-1 text-xs text-zinc-600 leading-relaxed">
                  Automatic stock reservation on order booking, warehouse dispatch deduction, and low-stock reorder alerts.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-900">04. Factory Batch &amp; EOD</p>
                <p className="mt-1 text-xs text-zinc-600 leading-relaxed">
                  Daily fragrance batch logging, raw material balances, and IST-locked 7:00 PM WhatsApp EOD summaries.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-zinc-900">
                  Team Sign In
                </h2>
                <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
                  Sign in with your assigned mobile number or email and password to access your
                  Bliss CRM workspace.
                </p>
              </div>

              {authError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  {authError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                  Phone Number or Email
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      if (authError) clearAuthError();
                      setIdentifier(e.target.value);
                    }}
                    placeholder="e.g. 7769033290 or admin@blisscrm.in"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-zinc-200 bg-zinc-50 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      if (authError) clearAuthError();
                      setPassword(e.target.value);
                    }}
                    placeholder="Enter your password"
                    className="w-full min-h-[46px] pl-10 pr-11 rounded-xl border border-zinc-200 bg-zinc-50 focus:bg-white text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loginBusy || !identifier.trim() || !password}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <span>{loginBusy ? 'Signing In...' : 'Sign In to Workspace'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-8 pt-6 border-t border-zinc-100 space-y-2 text-xs text-zinc-500">
              <div className="flex items-center gap-2 text-zinc-700 font-medium">
                <ShieldCheck className="w-4 h-4 text-amber-800 shrink-0" />
                <span>Self-Hosted MySQL Auth (8 Roles)</span>
              </div>
              <p className="leading-relaxed">
                Super Admin · Admin · Owner · Marketing Coordinator · Sales Manager · Field Sales Representative · Factory Supervisor · Delivery Person
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
