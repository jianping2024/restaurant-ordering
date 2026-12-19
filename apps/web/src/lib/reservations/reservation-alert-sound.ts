import { playStaffAlertChime, unlockStaffAlertSound } from '@/lib/staff-alert-sound';

/**
 * Sole reservation arrival voice asset path (placed under `apps/web/public`).
 * Falls back to `playStaffAlertChime` when the file is missing or cannot decode.
 */
export const RESERVATION_ALERT_AUDIO_SRC = '/sounds/reservation-new.mp3';

const RESERVATION_SOUND_STORAGE_KEY = 'mesa:reservation-alert-sound';

let sharedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let audioBroken = false;

function getSharedReservationAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    const audio = new Audio(RESERVATION_ALERT_AUDIO_SRC);
    audio.preload = 'auto';
    audio.addEventListener('error', () => {
      audioBroken = true;
    });
    sharedAudio = audio;
  }
  return sharedAudio;
}

export function loadReservationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(RESERVATION_SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveReservationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESERVATION_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore storage quota or privacy mode */
  }
}

/**
 * Call from a user gesture (click / keydown / toggle) so later Realtime
 * reservation arrivals can play the voice alert without autoplay blocking.
 */
export function unlockReservationAlertSound(): void {
  unlockStaffAlertSound();
  if (audioUnlocked || audioBroken) return;
  const audio = getSharedReservationAudio();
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
 * Play the gentle voice alert when a new reservation arrives; falls back to the
 * shared staff chime if the mp3 file is not yet present or fails to decode.
 */
export function playReservationAlertSound(): void {
  if (typeof window === 'undefined') return;
  if (audioBroken) {
    playStaffAlertChime();
    return;
  }
  const audio = getSharedReservationAudio();
  if (!audio) {
    playStaffAlertChime();
    return;
  }

  try {
    audio.muted = false;
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      void p.catch((err: unknown) => {
        const name = err instanceof Error ? err.name : '';
        // If blocked by autoplay policy before gesture, do not spam fallback chime either.
        if (name === 'NotAllowedError') return;
        audioBroken = true;
        playStaffAlertChime();
      });
    }
  } catch {
    playStaffAlertChime();
  }
}
