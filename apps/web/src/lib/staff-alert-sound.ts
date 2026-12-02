/** Sole staff alert chime (kitchen new pending lines / checkout request). No audio file. */

type AudioContextCtor = typeof AudioContext;

let sharedCtx: AudioContext | null = null;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

function getSharedAlertAudioContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

/** Call from a user gesture (e.g. sound toggle) so later Realtime chimes can play. */
export function unlockStaffAlertSound(): void {
  const ctx = getSharedAlertAudioContext();
  if (!ctx) return;
  void ctx.resume();
}

/** Two-tone chime; reuses one AudioContext (do not close after each play). */
export function playStaffAlertChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getSharedAlertAudioContext();
    if (!ctx) return;
    void ctx.resume();

    const playTone = (
      frequency: number,
      startAt: number,
      durationSec: number,
      peakGain: number,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peakGain, startAt + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + durationSec + 0.02);
    };

    const t0 = ctx.currentTime;
    // Kitchen TV / noisy floor — keep below 1.0 to avoid hard clip.
    playTone(880, t0, 0.48, 0.62);
    playTone(1174.66, t0 + 0.52, 0.58, 0.55);
  } catch {
    /* autoplay policy or unsupported */
  }
}
