import React from 'react';
import { Download, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  fullWidth?: boolean;
}> = ({ compact, fullWidth }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) return null;

  return (
    <button
      type="button"
      onClick={() => void install()}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border border-amber-700/30 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
        fullWidth ? 'w-full min-h-[42px] px-4 py-2 text-xs' : compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-3.5 py-2 text-xs min-h-[40px]'
      }`}
    >
      <Download className="w-3.5 h-3.5" />
      Install App
    </button>
  );
};

export const OfflineBanner: React.FC<{ cachedAt?: string | null }> = ({ cachedAt }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-amber-900 text-amber-50 px-4 py-2 text-xs flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        Offline Mode — Showing cached beat sheet &amp; 3-tier rates
        {cachedAt ? ` (synced ${cachedAt})` : ''}. Orders require signal to submit.
      </span>
    </div>
  );
};
