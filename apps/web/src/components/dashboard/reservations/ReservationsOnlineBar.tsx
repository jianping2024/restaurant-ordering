'use client';

import { useState } from 'react';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { SoundAlertToggle } from '@/components/ui/SoundAlertToggle';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  playReservationAlertSound,
  unlockReservationAlertSound,
} from '@/lib/reservations/reservation-alert-sound';

type Props = {
  onCreateNew: () => void;
};

export function ReservationsOnlineBar({ onCreateNew }: Props) {
  const { api } = useDashboardStore();
  const {
    reservationsSoundEnabled: soundEnabled,
    setReservationsSoundEnabled: setSoundEnabled,
  } = useDashboardQueueBadges();
  const { onlinePaused: paused, setOnlinePaused } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(api('/reservations/online'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: !paused }),
      });
      const json = (await res.json().catch(() => ({}))) as { online_paused?: boolean };
      if (!res.ok || typeof json.online_paused !== 'boolean') {
        setFailed(true);
        return;
      }
      setOnlinePaused(json.online_paused);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-brand-border bg-brand-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-brand-text">
          <span
            className={`h-2 w-2 rounded-full ${paused ? 'bg-red-500' : 'bg-emerald-500'}`}
            aria-hidden
          />
          {t.online}：
          <span
            className={paused ? 'font-semibold mesa-text-danger' : 'font-semibold text-emerald-700'}
          >
            {paused ? t.onlinePaused : t.onlineOpen}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <SoundAlertToggle
            checked={soundEnabled}
            onChange={setSoundEnabled}
            label={t.soundLabel}
            onTest={() => {
              unlockReservationAlertSound();
              playReservationAlertSound();
            }}
          />
          <span className="hidden h-4 w-px bg-brand-border sm:inline-block" aria-hidden />
          <Button
            type="button"
            variant={paused ? 'gold' : 'outline'}
            size="sm"
            loading={busy}
            onClick={() => void toggle()}
          >
            {paused ? t.resumeOnline : t.pauseOnline}
          </Button>
          <Button type="button" variant="gold" size="sm" onClick={onCreateNew}>
            + {t.newReservation}
          </Button>
        </div>
      </div>
      {paused ? <p className="mt-2 text-[13px] text-brand-text-muted">{t.pausedHint}</p> : null}
      {failed ? (
        <p className="mt-2 text-[13px] mesa-text-danger" role="alert">
          {t.actionFailed}
        </p>
      ) : null}
    </div>
  );
}
