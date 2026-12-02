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

/** Triangle mallet partials for one note of the staff alert phrase. */
function playMalletNote(
  ctx: AudioContext,
  frequency: number,
  startAt: number,
  durationSec: number,
  peakGain: number,
): void {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startAt);
  master.gain.linearRampToValueAtTime(peakGain, startAt + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
  master.connect(ctx.destination);

  const partials: Array<{ mult: number; amp: number }> = [
    { mult: 1, amp: 1 },
    { mult: 2, amp: 0.22 },
    { mult: 3, amp: 0.08 },
  ];
  const sum = partials.reduce((acc, p) => acc + p.amp, 0);

  for (const partial of partials) {
    const osc = ctx.createOscillator();
    const local = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency * partial.mult;
    local.gain.value = partial.amp / sum;
    osc.connect(local);
    local.connect(master);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.03);
  }
}

/**
 * Sole staff alert body: do–mi–sol triangle mallet phrase (C4→E4→G4).
 * Pleasant and clear on a noisy kitchen floor; peak gains stay ≤ 1.0.
 */
export function playStaffAlertChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getSharedAlertAudioContext();
    if (!ctx) return;
    void ctx.resume();

    const t0 = ctx.currentTime;
    playMalletNote(ctx, 523.25, t0, 0.5, 0.78);
    playMalletNote(ctx, 659.25, t0 + 0.16, 0.5, 0.82);
    playMalletNote(ctx, 783.99, t0 + 0.32, 0.5, 0.9);
  } catch {
    /* autoplay policy or unsupported */
  }
}
