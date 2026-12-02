const CHECKOUT_SOUND_KEY = 'mesa-checkout-sound';
const KITCHEN_SOUND_KEY = 'mesa-kitchen-sound';

function loadSoundEnabled(key: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const v = localStorage.getItem(key);
    if (v === null) return true;
    return v === '1';
  } catch {
    return true;
  }
}

function saveSoundEnabled(key: string, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    /* ignore quota / private mode */
  }
}

export function loadCheckoutSoundEnabled(): boolean {
  return loadSoundEnabled(CHECKOUT_SOUND_KEY);
}

export function saveCheckoutSoundEnabled(enabled: boolean): void {
  saveSoundEnabled(CHECKOUT_SOUND_KEY, enabled);
}

export function loadKitchenSoundEnabled(): boolean {
  return loadSoundEnabled(KITCHEN_SOUND_KEY);
}

export function saveKitchenSoundEnabled(enabled: boolean): void {
  saveSoundEnabled(KITCHEN_SOUND_KEY, enabled);
}
