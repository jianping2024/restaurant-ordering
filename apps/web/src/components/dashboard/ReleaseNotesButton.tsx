'use client';

import { useState } from 'react';
import {
  RELEASE_NOTES,
  RELEASE_NOTES_COPY,
  formatReleaseTriggerLabel,
  isCurrentRelease,
} from '@mesa/shared/release-notes';
import { Modal } from '@/components/ui/Modal';

type Props = {
  /** From getWebAppBuildInfo().version */
  webAppVersion?: string;
};

export function ReleaseNotesButton({ webAppVersion = '' }: Props) {
  const [open, setOpen] = useState(false);
  const currentVersion = webAppVersion.trim();
  const hasMatchingEntry =
    Boolean(currentVersion) &&
    RELEASE_NOTES.some((entry) => isCurrentRelease(entry.version, currentVersion));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="web-app-version"
        className="mt-8 inline-flex items-center gap-1.5 rounded-md text-[12px] tabular-nums text-brand-text-muted/80 underline-offset-4 transition-colors hover:text-brand-ink hover:underline"
      >
        <span>{formatReleaseTriggerLabel(currentVersion)}</span>
        {currentVersion ? (
          <span className="text-brand-text-muted/60">· {RELEASE_NOTES_COPY.triggerFallback}</span>
        ) : null}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={RELEASE_NOTES_COPY.modalTitle}
        size="lg"
      >
        <div className="space-y-4">
          {currentVersion ? (
            <div className="rounded-xl border border-brand-border bg-brand-surface-muted/40 px-4 py-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-brand-text-muted">{RELEASE_NOTES_COPY.currentVersionLabel}</span>
                <span className="font-mono text-[12px] font-medium text-brand-ink">
                  {currentVersion}
                </span>
              </div>
              {!hasMatchingEntry ? (
                <p className="mt-1.5 text-[12px] text-brand-text-muted">
                  {RELEASE_NOTES_COPY.unlistedVersionHint}
                </p>
              ) : null}
            </div>
          ) : null}

          {RELEASE_NOTES.length === 0 ? (
            <p className="text-sm text-brand-text-muted">{RELEASE_NOTES_COPY.empty}</p>
          ) : (
            <ol className="space-y-3">
              {RELEASE_NOTES.map((entry) => {
                const isCurrent = isCurrentRelease(entry.version, currentVersion);
                return (
                  <li
                    key={entry.version}
                    className={`rounded-xl border p-4 ${
                      isCurrent
                        ? 'border-brand-accent/50 bg-brand-accent/5'
                        : 'border-brand-border bg-brand-surface'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-brand-ink">
                          {entry.version}
                        </span>
                        {isCurrent ? (
                          <span className="rounded-full bg-brand-accent/15 px-2 py-0.5 text-[11px] font-medium text-brand-accent">
                            {RELEASE_NOTES_COPY.currentBadge}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[12px] tabular-nums text-brand-text-muted">
                        {entry.date}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-brand-ink">{entry.title}</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-brand-text-muted">
                      {entry.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </Modal>
    </>
  );
}
