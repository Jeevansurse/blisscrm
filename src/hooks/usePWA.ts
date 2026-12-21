import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let installedState = false;
const installSubscribers = new Set<() => void>();

function notifyInstallSubscribers() {
  installSubscribers.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  installedState =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifyInstallSubscribers();
  });

  window.addEventListener('appinstalled', () => {
    installedState = true;
    deferredInstallPrompt = null;
    notifyInstallSubscribers();
  });
}

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const syncStandalone = () => {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      if (standalone && !installedState) {
        installedState = true;
        notifyInstallSubscribers();
      }
    };

    syncStandalone();
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const listener = () => setTick((t) => t + 1);
    installSubscribers.add(listener);
    return () => {
      installSubscribers.delete(listener);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    if (outcome === 'accepted') {
      installedState = true;
    }
    notifyInstallSubscribers();
    return outcome === 'accepted';
  };

  return {
    isInstallable: Boolean(deferredInstallPrompt),
    isInstalled: installedState,
    isIOS,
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
