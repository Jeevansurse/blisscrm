import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall } from '../hooks/usePWA';
import { PWAInstallButton } from './PWAControls';

export const SignInScreen: React.FC = () => {
  const { signIn, loginBusy, authError, clearAuthError } = useAuth();
  const { isInstalled, isInstallable } = usePWAInstall();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password || loginBusy) return;
    await signIn(identifier, password);
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-zinc-900 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-2xl p-7 sm:p-8 shadow-xs space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="AI Enterprises"
              className="w-10 h-10 rounded-xl border border-zinc-200 bg-white object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold tracking-tight text-zinc-900 truncate">
                Bliss Premium Agarbatti
              </h1>
              <p className="text-xs text-zinc-500 truncate">AI Enterprises CRM</p>
            </div>
          </div>
          <PWAInstallButton compact />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <h2 className="font-display text-xl font-bold text-zinc-900">Sign In</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Enter your registered phone number or email ID and password.
            </p>
          </div>

          {authError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {authError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1.5">
              Phone Number or Email ID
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
                placeholder="Phone number or Email ID"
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
            <span>{loginBusy ? 'Signing In...' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {!isInstalled && isInstallable && (
            <div className="pt-2 border-t border-zinc-100 space-y-2">
              <p className="text-[11px] text-zinc-500 text-center">
                Install Bliss CRM app on your phone home screen for faster field access:
              </p>
              <PWAInstallButton fullWidth />
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
