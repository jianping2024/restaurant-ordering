import { createStaffVoiceAlert } from '@/lib/staff-voice-alert';

/**
 * Sole takeaway arrival voice asset path (placed under `apps/web/public`).
 * Falls back to `playStaffAlertChime` when the file is missing or cannot decode.
 */
export const TAKEAWAY_ALERT_AUDIO_SRC = '/sounds/togo-new.mp3';

const takeawayAlert = createStaffVoiceAlert({
  src: TAKEAWAY_ALERT_AUDIO_SRC,
  storageKey: 'mesa:takeaway-alert-sound',
});

export const loadTakeawaySoundEnabled = takeawayAlert.loadEnabled;
export const saveTakeawaySoundEnabled = takeawayAlert.saveEnabled;
export const unlockTakeawayAlertSound = takeawayAlert.unlock;
export const playTakeawayAlertSound = takeawayAlert.play;
