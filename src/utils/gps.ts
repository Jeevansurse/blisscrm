import { GpsSample, selectBestGpsSample } from './crmLogic';

export interface AccurateGpsOptions {
  targetAccuracyMeters?: number;
  maxWaitMs?: number;
}

/**
 * Samples high-accuracy GPS briefly (up to maxWaitMs, returning early once <= targetAccuracyMeters).
 * Never stores continuous background history and returns the best reading captured without blocking.
 */
export function acquireAccurateGps(options: AccurateGpsOptions = {}): Promise<GpsSample> {
  const targetAcc = options.targetAccuracyMeters ?? 25;
  const maxWaitMs = options.maxWaitMs ?? 4500;

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS location is not supported on this browser/device.'));
      return;
    }

    const samples: GpsSample[] = [];
    let settled = false;
    let watchId: number | null = null;
    let lastError: GeolocationPositionError | null = null;

    const cleanup = () => {
      if (watchId !== null && typeof navigator.geolocation.clearWatch === 'function') {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      clearTimeout(timer);
    };

    const finishWithBest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const best = selectBestGpsSample(samples);
      if (best) {
        resolve({
          lat: Number(best.lat.toFixed(6)),
          lng: Number(best.lng.toFixed(6)),
          accuracyMeters: Math.round(best.accuracyMeters),
        });
        return;
      }
      if (lastError?.code === 1) {
        reject(
          new Error(
            'GPS location permission is blocked. Enable Location access in your browser/device settings to punch an order.'
          )
        );
        return;
      }
      reject(
        new Error('Unable to lock live GPS coordinates. Please turn on device Location/GPS and retry.')
      );
    };

    const timer = setTimeout(finishWithBest, maxWaitMs);

    const onSuccess = (pos: GeolocationPosition) => {
      if (settled) return;
      const sample: GpsSample = {
        lat: Number(pos.coords.latitude),
        lng: Number(pos.coords.longitude),
        accuracyMeters: Number(pos.coords.accuracy) || 9999,
      };
      samples.push(sample);
      if (sample.accuracyMeters <= targetAcc) {
        finishWithBest();
      }
    };

    const onError = (err: GeolocationPositionError) => {
      lastError = err;
      if (err?.code === 1) {
        finishWithBest();
      }
    };

    if (typeof navigator.geolocation.watchPosition === 'function') {
      watchId = navigator.geolocation.watchPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        timeout: maxWaitMs + 2500,
        maximumAge: 0,
      });
    } else {
      navigator.geolocation.getCurrentPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        timeout: maxWaitMs,
        maximumAge: 0,
      });
    }
  });
}
