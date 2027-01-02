'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import {
  CUSTOMER_NOTE_MAX_LENGTH,
  CUSTOMER_TAG_MAX_LENGTH,
  CUSTOMER_TAGS_MAX,
  type CustomerDetail,
} from '@/lib/customers/customer-rules';
import { FORM_CONTROL_PLACEHOLDER_CLASS, FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';
import type { CustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';

/** Editable tags and staff preference notes for one customer. */
export function CustomerNotesSection({
  customer,
  url,
  canEdit,
  onSaved,
  t,
}: {
  customer: CustomerDetail;
  url: string;
  canEdit: boolean;
  onSaved: () => Promise<void>;
  t: CustomerMessages;
}) {
  const [tags, setTags] = useState(customer.tags);
  const [tagDraft, setTagDraft] = useState('');
  const [note, setNote] = useState(customer.preference_note ?? '');
  const [busy, setBusy] = useState(false);

  const draft = tagDraft.trim();
  const nextTags = draft && !tags.includes(draft) ? [...tags, draft] : tags;
  const dirty =
    nextTags.join('\n') !== customer.tags.join('\n') ||
    note.trim() !== (customer.preference_note ?? '');

  const save = async () => {
    setBusy(true);
    const result = await customerApi(url, {
      method: 'PATCH',
      // A tag typed but not yet added is part of what staff see, so it is saved too.
      body: { tags: nextTags, preference_note: note.trim() || null },
    });
    if (result.ok) await onSaved();
    setBusy(false);
    showToast(result.ok ? t.saved : t.saveFailed, result.ok ? 'success' : 'error');
  };

  return (
    <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4">
      <h2 className="text-base font-semibold text-brand-text">{t.notesTitle}</h2>
      <div>
        <p className="text-xs text-brand-text-muted">{t.tagsLabel}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {tags.length === 0 ? (
            <span className="text-sm text-brand-text-muted">{t.tagsNone}</span>
          ) : null}
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-brand-bg px-2.5 py-1 text-sm text-brand-text"
            >
              {tag}
              {canEdit ? (
                <button
                  type="button"
                  aria-label={fillTemplate(t.tagRemove, { tag })}
                  className="text-brand-text-muted hover:text-brand-text"
                  onClick={() => setTags((prev) => prev.filter((item) => item !== tag))}
                >
                  ×
                </button>
              ) : null}
            </span>
          ))}
        </div>
        {canEdit && tags.length < CUSTOMER_TAGS_MAX ? (
          <form
            className="mt-2 flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setTags(nextTags);
              setTagDraft('');
            }}
          >
            <Input
              aria-label={t.tagsLabel}
              maxLength={CUSTOMER_TAG_MAX_LENGTH}
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
            />
            <Button type="submit" variant="outline" size="sm">
              {t.tagAdd}
            </Button>
          </form>
        ) : null}
      </div>
      {canEdit ? (
        <>
          <label className="block text-xs text-brand-text-muted">
            {t.noteLabel}
            <textarea
              rows={3}
              maxLength={CUSTOMER_NOTE_MAX_LENGTH}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={`mt-1 w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 ${FORM_CONTROL_TEXT_CLASS} text-brand-text ${FORM_CONTROL_PLACEHOLDER_CLASS} focus:border-brand-gold/50 focus:outline-none focus:ring-1 focus:ring-brand-gold/30`}
            />
          </label>
          {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：没有改动 */}
          <Button
            type="button"
            variant="gold"
            size="sm"
            disabled={!dirty}
            loading={busy}
            onClick={() => void save()}
          >
            {t.save}
          </Button>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-brand-text">
          <span className="text-brand-text-muted">{t.noteLabel}：</span>
          {customer.preference_note ?? '—'}
        </p>
      )}
    </section>
  );
}
