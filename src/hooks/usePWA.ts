import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __blissDeferredPrompt?: BeforeInstallPromptEvent | null;
    __blissInstalled?: boolean;
  }
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let installedState = false;
const installSubscribers = new Set<() => void>();

function notifyInstallSubscribers() {
  installSubscribers.forEach((fn) => fn());
}

function syncFromGlobalPrompt() {
  if (typeof window === 'undefined') return;
  if (window.__blissDeferredPrompt && !deferredInstallPrompt) {
    deferredInstallPrompt = window.__blissDeferredPrompt;
  }
  if (window.__blissInstalled && !installedState) {
    installedState = true;
    deferredInstallPrompt = null;
  }
}

if (typeof window !== 'undefined') {
  installedState =
    window.__blissInstalled === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  syncFromGlobalPrompt();

  const capturePrompt = (e: Event) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    window.__blissDeferredPrompt = deferredInstallPrompt;
    notifyInstallSubscribers();
  };

  window.addEventListener('beforeinstallprompt', capturePrompt);
  window.addEventListener('bliss-install-ready', () => {
    syncFromGlobalPrompt();
    notifyInstallSubscribers();
  });

  const markInstalled = () => {
    installedState = true;
    deferredInstallPrompt = null;
    window.__blissInstalled = true;
    window.__blissDeferredPrompt = null;
    notifyInstallSubscribers();
  };

  window.addEventListener('appinstalled', markInstalled);
  window.addEventListener('bliss-app-installed', markInstalled);
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    syncFromGlobalPrompt();
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone && !installedState) {
      installedState = true;
      notifyInstallSubscribers();
    }

    const nav = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>;
    };
    if (typeof nav.getInstalledRelatedApps === 'function') {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0 && !installedState) {
            installedState = true;
            deferredInstallPrompt = null;
            notifyInstallSubscribers();
          }
        })
        .catch(() => {});
    }

    const listener = () => setTick((t) => t + 1);
    installSubscribers.add(listener);
    return () => {
      installSubscribers.delete(listener);
    };
  }, []);

  const install = async () => {
    syncFromGlobalPrompt();
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    window.__blissDeferredPrompt = null;
    if (outcome === 'accepted') {
      installedState = true;
      window.__blissInstalled = true;
    }
    notifyInstallSubscribers();
    return outcome === 'accepted';
  };

  return {
    isInstallable: Boolean(deferredInstallPrompt),
    isInstalled: installedState,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
