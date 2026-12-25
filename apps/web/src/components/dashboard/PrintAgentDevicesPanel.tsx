'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Button } from '@/components/ui/Button';
import { getMessages, UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import { printAssistantPanelShell } from '@/components/dashboard/print-assistant/print-assistant-ui';
import { PrintNotifyModeText } from '@/components/print-agent/PrintNotifyModeText';
import {
  formatLastSeenRelative,
  isPrintAgentDeviceOnline,
  parsePrintAgentNotificationMode,
  type PrintAgentDeviceHeartbeatRow,
} from '@/lib/print-agent-heartbeat';
import { formatOrderHistoryInstant } from '@/lib/order-history/build-lifecycle-presentation';
import { agentVersionOlderThan } from '@/lib/print-agent-version-compare';

function deviceLabel(d: PrintAgentDeviceHeartbeatRow, fallback: string): string {
  const label = d.label?.trim();
  if (label) return label;
  return `${fallback} ${d.id.slice(0, 8)}…`;
}

export function PrintAgentDevicesPanel({
  initialDevices,
  recommendedVersion = '',
}: {
  initialDevices: PrintAgentDeviceHeartbeatRow[];
  recommendedVersion?: string;
}) {
  const { lang } = useLanguage();
  const store = useDashboardStore();
  const t = getMessages(lang).printAssistant;
  const locale = UI_LOCALE_BY_LANG[lang];
  const [devices, setDevices] = useState(initialDevices);
  const [loading, setLoading] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<PrintAgentDeviceHeartbeatRow | null>(null);
  const [error, setError] = useState('');

  const [nowMs, setNowMs] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(store.api('/print-agent/devices'), { credentials: 'include' });
      if (!res.ok) return;
      const json = (await res.json()) as { devices?: PrintAgentDeviceHeartbeatRow[] };
      setDevices(json.devices || []);
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const runRevoke = async () => {
    const target = revokeTarget;
    if (!target) return;
    setRevokingId(target.id);
    setError('');
    try {
      const res = await fetch(store.api(`/print-agent/devices/${target.id}/revoke`), {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json()) as { error?: string; id?: string };
      if (!res.ok) {
        setError(json.error || 'revoke_failed');
        return;
      }
      const revokedId = json.id ?? target.id;
      setRevokeTarget(null);
      setDevices((prev) => prev.filter((d) => d.id !== revokedId));
    } catch {
      setError('network');
    } finally {
      setRevokingId(null);
    }
  };

  function deviceHasMappedStations(d: PrintAgentDeviceHeartbeatRow): boolean {
    if (d.mapped_station_labels && d.mapped_station_labels.length > 0) return true;
    return (d.mapped_station_count ?? 0) > 0;
  }

  function revokeConfirmMessage(d: PrintAgentDeviceHeartbeatRow): string {
    const name = deviceLabel(d, t.devicesUnlabeled);
    if (!deviceHasMappedStations(d)) {
      return t.devicesRevokeMessageUnmapped.replace('{name}', name);
    }
    return t.devicesRevokeMessage.replace('{name}', name);
  }

  if (devices.length === 0) {
    return (
      <section className={printAssistantPanelShell}>
        <h2 className="text-lg font-semibold text-brand-text">{t.devicesTitle}</h2>
        <p className="mt-2 text-sm text-brand-text-muted">{t.devicesEmpty}</p>
      </section>
    );
  }

  return (
    <section className={printAssistantPanelShell}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-brand-text">{t.devicesTitle}</h2>
          <p className="mt-1 text-sm text-brand-text-muted">{t.devicesSubtitle}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto px-0 py-0 text-sm text-brand-primary hover:underline"
          loading={loading}
          onClick={() => void refresh()}
        >
          {t.devicesRefresh}
        </Button>
      </div>
      {error ? <p className="mt-3 text-sm mesa-text-danger">{error}</p> : null}
      <ul className="modal-scroll mt-4 max-h-96 space-y-3 overflow-y-auto">
        {devices.map((d) => {
          const online = isPrintAgentDeviceOnline(d.last_seen, nowMs);
          const versionBehind =
            Boolean(recommendedVersion) &&
            Boolean(d.agent_version) &&
            agentVersionOlderThan(d.agent_version!, recommendedVersion);
          const name = deviceLabel(d, t.devicesUnlabeled);
          return (
            <li
              key={d.id}
              className="rounded-lg border border-brand-border/80 bg-brand-bg/40 px-4 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-gray-400'}`}
                    aria-hidden
                  />
                  <span className="font-medium text-brand-text">{name}</span>
                  <span className={online ? 'mesa-text-success' : 'text-brand-text-muted'}>
                    {online ? t.devicesOnline : t.devicesOffline}
                  </span>
                  {d.schedule_open === false && online ? (
                    <span className="mesa-text-warning">{t.devicesOutsideSchedule}</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={revokingId === d.id}
                  onClick={() => setRevokeTarget(d)}
                  className="text-sm mesa-text-danger hover:underline disabled:opacity-50"
                >
                  {t.devicesRevoke}
                </button>
              </div>
              <dl className="mt-2 grid gap-1 text-brand-text-muted sm:grid-cols-2">
                <div>
                  <dt className="inline">{t.devicesNotificationMode}: </dt>
                  <dd className="inline">
                    <PrintNotifyModeText mode={parsePrintAgentNotificationMode(d.notification_mode)} />
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t.devicesLastSeen}: </dt>
                  <dd className="inline text-brand-text">
                    {formatLastSeenRelative(d.last_seen, locale, nowMs)}
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t.devicesVersion}: </dt>
                  <dd className="inline text-brand-text">
                    {d.agent_version || '—'}
                    {versionBehind ? (
                      <span className="ml-1 mesa-text-warning">
                        ({t.devicesVersionBehind.replace('{ver}', recommendedVersion!)})
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t.devicesMappedStations}: </dt>
                  <dd className="inline text-brand-text">
                    {d.mapped_station_labels?.length
                      ? d.mapped_station_labels.join(' · ')
                      : d.mapped_station_count != null && d.mapped_station_count > 0
                        ? String(d.mapped_station_count)
                        : t.devicesUnmapped}
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t.devicesLastPrint}: </dt>
                  <dd className="inline text-brand-text">
                    {d.last_print_at
                      ? `${formatLastSeenRelative(d.last_print_at, locale, nowMs)} — ${
                          d.last_print_status === 'done'
                            ? t.statusDone
                            : d.last_print_status === 'failed'
                              ? t.statusFailed
                              : d.last_print_status || '—'
                        }`
                      : '—'}
                  </dd>
                </div>
              </dl>
              {d.version_changes?.length ? (
                <details className="mt-2 text-brand-text-muted">
                  <summary className="cursor-pointer hover:text-brand-text">{t.devicesVersionHistory}</summary>
                  <ul className="mt-1 space-y-0.5">
                    {d.version_changes.map((change) => (
                      <li key={change.changed_at}>
                        {formatOrderHistoryInstant(change.changed_at, store.timeZone)}{' '}
                        <span className="text-brand-text">
                          {change.from_version
                            ? `${change.from_version} → ${change.to_version}`
                            : t.devicesVersionFirst.replace('{ver}', change.to_version)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>

      <ConfirmModal
        open={revokeTarget != null}
        onClose={() => setRevokeTarget(null)}
        title={t.devicesRevokeTitle}
        message={revokeTarget ? revokeConfirmMessage(revokeTarget) : ''}
        confirmLabel={t.devicesRevokeConfirm}
        cancelLabel={t.devicesRevokeCancel}
        variant="danger"
        confirming={revokingId != null}
        onConfirm={runRevoke}
      />
    </section>
  );
}
