import { playStaffAlertChime, unlockStaffAlertSound } from '@/lib/staff-alert-sound';

/**
 * Sole takeaway arrival voice asset path (placed under `apps/web/public`).
 * Falls back to `playStaffAlertChime` when the file is missing or cannot decode.
 */
export const TAKEAWAY_ALERT_AUDIO_SRC = '/sounds/togo-new.mp3';

const TAKEAWAY_SOUND_STORAGE_KEY = 'mesa:takeaway-alert-sound';

let sharedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let audioBroken = false;

function getSharedTakeawayAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    const audio = new Audio(TAKEAWAY_ALERT_AUDIO_SRC);
    audio.preload = 'auto';
    audio.addEventListener('error', () => {
      audioBroken = true;
    });
    sharedAudio = audio;
  }
  return sharedAudio;
}

export function loadTakeawaySoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TAKEAWAY_SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveTakeawaySoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TAKEAWAY_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore storage quota or privacy mode */
  }
}

/**
 * Call from a user gesture (click / keydown / toggle) so later Realtime
 * takeaway arrivals can play the voice alert without autoplay blocking.
 */
export function unlockTakeawayAlertSound(): void {
  unlockStaffAlertSound();
  if (audioUnlocked || audioBroken) return;
  const audio = getSharedTakeawayAudio();
  if (!audio) return;

  audioUnlocked = true;
  const prevMuted = audio.muted;
  audio.muted = true;
  try {
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      void p
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = prevMuted;
        })
        .catch(() => {
          audio.muted = prevMuted;
          audioUnlocked = false;
        });
    } else {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = prevMuted;
    }
  } catch {
    audio.muted = prevMuted;
    audioUnlocked = false;
  }
}

/**
 * Play the voice alert when a new takeaway order arrives; falls back to the
 * shared staff chime if the mp3 file fails to load or decode.
 */
export function playTakeawayAlertSound(): void {
  if (typeof window === 'undefined') return;
  if (audioBroken) {
    playStaffAlertChime();
    return;
  }
  const audio = getSharedTakeawayAudio();
  if (!audio) {
    playStaffAlertChime();
    return;
  }

  try {
    audio.muted = false;
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      void p.catch(() => {
        playStaffAlertChime();
      });
    }
  } catch {
    playStaffAlertChime();
  }
}
