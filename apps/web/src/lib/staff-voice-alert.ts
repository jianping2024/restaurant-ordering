import { playStaffAlertChime, unlockStaffAlertSound } from '@/lib/staff-alert-sound';

export type StaffVoiceAlert = {
  loadEnabled: () => boolean;
  saveEnabled: (enabled: boolean) => void;
  unlock: () => void;
  play: () => void;
};

/**
 * Shared factory for staff dashboard voice alerts (reservation / takeaway).
 * Each channel owns its own HTMLAudioElement autoplay lock and localStorage key.
 * Falls back to `playStaffAlertChime` when the audio file is missing or cannot decode,
 * while skipping the fallback on `NotAllowedError` (before first user gesture).
 */
export function createStaffVoiceAlert(config: {
  src: string;
  storageKey: string;
}): StaffVoiceAlert {
  let sharedAudio: HTMLAudioElement | null = null;
  let audioUnlocked = false;
  let audioBroken = false;

  const getAudio = (): HTMLAudioElement | null => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!sharedAudio) {
      const audio = new Audio(config.src);
      audio.preload = 'auto';
      audio.addEventListener('error', () => {
        audioBroken = true;
      });
      sharedAudio = audio;
    }
    return sharedAudio;
  };

  const loadEnabled = (): boolean => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(config.storageKey) !== '0';
    } catch {
      return true;
    }
  };

  const saveEnabled = (enabled: boolean): void => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(config.storageKey, enabled ? '1' : '0');
    } catch {
      /* ignore storage quota or privacy mode */
    }
  };

  const unlock = (): void => {
    unlockStaffAlertSound();
    if (audioUnlocked || audioBroken) return;
    const audio = getAudio();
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
  };

  const play = (): void => {
    if (typeof window === 'undefined') return;
    if (audioBroken) {
      playStaffAlertChime();
      return;
    }
    const audio = getAudio();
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
  };

  return { loadEnabled, saveEnabled, unlock, play };
}
