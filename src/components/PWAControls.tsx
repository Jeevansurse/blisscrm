import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  fullWidth?: boolean;
}> = ({ compact, fullWidth }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInAppBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        // Fallback instructions remain available if user closed native prompt
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-amber-700/30 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          fullWidth ? 'w-full min-h-[42px] px-4 py-2 text-xs' : compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-3.5 py-2 text-xs min-h-[40px]'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-zinc-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900">
                {isIOS
                  ? 'Install Bliss CRM on iPhone / iPad'
                  : isAndroid
                  ? 'Install Bliss CRM on Android'
                  : 'Install Bliss CRM App'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInAppBrowser ? (
              <ol className="mt-3 space-y-2 text-sm text-zinc-600 list-decimal pl-4">
                <li>
                  You opened this link inside an in-app browser (such as WhatsApp). Tap{' '}
                  <strong>⋮ (Menu)</strong> at top-right and choose <strong>Open in Chrome</strong>.
                </li>
                <li>
                  Once opened in Chrome, tap <strong>Install App</strong> or open Chrome{' '}
                  <strong>⋮ → Add to Home screen → Install</strong>.
                </li>
              </ol>
            ) : isIOS ? (
              <ol className="mt-3 space-y-2 text-sm text-zinc-600 list-decimal pl-4">
                <li>Tap the <strong>Share</strong> icon in Safari&apos;s bottom toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch Bliss CRM as a full-screen field app.</li>
              </ol>
            ) : isAndroid ? (
              <ol className="mt-3 space-y-2 text-sm text-zinc-600 list-decimal pl-4">
                <li>
                  Tap your browser menu <strong>⋮</strong> (top-right corner in Chrome / Samsung Internet).
                </li>
                <li>
                  Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                </li>
                <li>
                  Confirm <strong>Install</strong> to add the AI Enterprises Bliss CRM shortcut on your phone.
                </li>
              </ol>
            ) : (
              <ol className="mt-3 space-y-2 text-sm text-zinc-600 list-decimal pl-4">
                <li>
                  Click the <strong>Install icon (⊕)</strong> on the right side of your browser&apos;s address bar.
                </li>
                <li>
                  Or open browser menu <strong>⋮ → Cast, save, and share → Install Bliss Premium Agarbatti CRM</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-amber-800 py-2.5 text-sm font-medium text-white hover:bg-amber-900 cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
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
