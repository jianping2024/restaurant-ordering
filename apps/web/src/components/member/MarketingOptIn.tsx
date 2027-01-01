'use client';

import type { MemberMessages } from '@/lib/i18n/member-messages';

/** Consent to promotional e-mail: never ticked in advance. */
export function MarketingOptIn({
  checked,
  onChange,
  t,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  t: MemberMessages;
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-brand-text">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t.marketing}
    </label>
  );
}
