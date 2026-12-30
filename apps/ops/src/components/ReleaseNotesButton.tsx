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
        data-testid="ops-app-version"
        className="inline-flex items-center gap-1.5 text-xs tabular-nums text-zinc-500 underline-offset-4 transition-colors hover:text-zinc-200 hover:underline"
      >
        <span>{formatReleaseTriggerLabel(currentVersion, 'Mesa Ops')}</span>
        {currentVersion ? (
          <span className="text-zinc-600">· {RELEASE_NOTES_COPY.triggerFallback}</span>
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
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-zinc-400">{RELEASE_NOTES_COPY.currentVersionLabel}</span>
                <span className="font-mono text-xs font-medium text-zinc-100">
                  {currentVersion}
                </span>
              </div>
              {!hasMatchingEntry ? (
                <p className="mt-1.5 text-xs text-zinc-500">
                  {RELEASE_NOTES_COPY.unlistedVersionHint}
                </p>
              ) : null}
            </div>
          ) : null}

          {RELEASE_NOTES.length === 0 ? (
            <p className="text-sm text-zinc-400">{RELEASE_NOTES_COPY.empty}</p>
          ) : (
            <ol className="space-y-3">
              {RELEASE_NOTES.map((entry) => {
                const isCurrent = isCurrentRelease(entry.version, currentVersion);
                return (
                  <li
                    key={entry.version}
                    className={`rounded-xl border p-4 ${
                      isCurrent
                        ? 'border-amber-500/50 bg-amber-500/5'
                        : 'border-zinc-800 bg-zinc-950/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-zinc-100">
                          {entry.version}
                        </span>
                        {isCurrent ? (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                            {RELEASE_NOTES_COPY.currentBadge}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs tabular-nums text-zinc-500">{entry.date}</span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-zinc-100">{entry.title}</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-zinc-400">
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
