import { distanceMeters } from '@/lib/geo-distance';

export type GeoPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

export type GeolocationLike = {
  getCurrentPosition: (
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions,
  ) => void;
};

export type BrowserGeoFenceLocateOptions = {
  /**
   * Guest flow: when a fast coarse fix already lands inside the fence, resolve
   * immediately; only escalate to high-accuracy GPS when coarse misses or drifts outside.
   */
  acceptWithinFence?: {
    latitude: number;
    longitude: number;
    maxMeters: number;
  };
  geolocation?: GeolocationLike | null;
  queryPermission?: () => Promise<GeoPermissionState>;
};

export function isGeoPermissionDeniedError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 1
  );
}

function createPermissionDeniedError(): Error & { code: number } {
  const err = new Error('permission-denied') as Error & { code: number };
  err.code = 1;
  return err;
}

function normalizePermissionState(state: PermissionState | undefined): GeoPermissionState {
  if (state === 'granted' || state === 'denied' || state === 'prompt') return state;
  return 'unknown';
}

export async function queryBrowserGeoPermissionState(): Promise<GeoPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return normalizePermissionState(status.state);
  } catch {
    return 'unknown';
  }
}

export async function subscribeBrowserGeoPermissionChange(
  onChange: (state: GeoPermissionState) => void,
): Promise<() => void> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return () => {};
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    const handler = () => {
      onChange(normalizePermissionState(status.state));
    };
    if (typeof status.addEventListener === 'function') {
      status.addEventListener('change', handler);
      return () => status.removeEventListener('change', handler);
    }
    const previous = status.onchange;
    status.onchange = handler;
    return () => {
      if (status.onchange === handler) {
        status.onchange = previous;
      }
    };
  } catch {
    return () => {};
  }
}

/**
 * Sole browser geolocation for fence work: settings anchor + guest fence checks.
 * Checks permission state first, stops immediately on PERMISSION_DENIED, and
 * avoids 28s indoor GPS hangs.
 */
export async function getBrowserPositionForGeoFence(
  options?: BrowserGeoFenceLocateOptions,
): Promise<GeolocationPosition> {
  const geo =
    options?.geolocation !== undefined
      ? options.geolocation
      : typeof window !== 'undefined'
        ? navigator.geolocation
        : null;
  if (!geo) {
    throw new Error('not-supported');
  }

  const permission = await (options?.queryPermission ?? queryBrowserGeoPermissionState)();
  if (permission === 'denied') {
    throw createPermissionDeniedError();
  }

  const attempt = (posOptions: PositionOptions) =>
    new Promise<GeolocationPosition>((resolve, reject) => {
      geo.getCurrentPosition(resolve, reject, posOptions);
    });

  const fence = options?.acceptWithinFence;
  if (fence) {
    let coarseCandidate: GeolocationPosition | null = null;
    try {
      const coarse = await attempt({
        enableHighAccuracy: false,
        timeout: 4_000,
        maximumAge: 30_000,
      });
      const dist = distanceMeters(
        coarse.coords.latitude,
        coarse.coords.longitude,
        fence.latitude,
        fence.longitude,
      );
      if (dist <= fence.maxMeters) {
        return coarse;
      }
      coarseCandidate = coarse;
    } catch (error) {
      if (isGeoPermissionDeniedError(error)) {
        throw error;
      }
    }

    try {
      return await attempt({
        enableHighAccuracy: true,
        timeout: 5_000,
        maximumAge: 0,
      });
    } catch (error) {
      if (isGeoPermissionDeniedError(error)) {
        throw error;
      }
      if (coarseCandidate) {
        return coarseCandidate;
      }
      throw error;
    }
  }

  // Anchor capture (SettingsForm): prefer high accuracy; never retry after denial.
  try {
    return await attempt({
      enableHighAccuracy: true,
      timeout: 6_000,
      maximumAge: 0,
    });
  } catch (error) {
    if (isGeoPermissionDeniedError(error)) {
      throw error;
    }
    return attempt({
      enableHighAccuracy: false,
      timeout: 6_000,
      maximumAge: 60_000,
    });
  }
}
