import { createStaffVoiceAlert } from '@/lib/staff-voice-alert';

/**
 * Sole reservation arrival voice asset path (placed under `apps/web/public`).
 * Falls back to `playStaffAlertChime` when the file is missing or cannot decode.
 */
export const RESERVATION_ALERT_AUDIO_SRC = '/sounds/reservation-new.mp3';

const reservationAlert = createStaffVoiceAlert({
  src: RESERVATION_ALERT_AUDIO_SRC,
  storageKey: 'mesa:reservation-alert-sound',
});

export const loadReservationSoundEnabled = reservationAlert.loadEnabled;
export const saveReservationSoundEnabled = reservationAlert.saveEnabled;
export const unlockReservationAlertSound = reservationAlert.unlock;
export const playReservationAlertSound = reservationAlert.play;
