'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getGuestWelcomeSettingsCopy } from '@/lib/i18n/guest-welcome-settings-messages';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { CustomerWelcomeSurface } from '@/components/menu/CustomerWelcomeSurface';
import {
  compressGuestWelcomePosterFile,
  defaultGuestWelcomeConfig,
  GUEST_WELCOME_LANGS,
  GUEST_WELCOME_POSTER_ACCEPT,
  resolveGuestWelcomePosterUrl,
  type GuestWelcomeBuffetCard,
  type GuestWelcomeConfig,
  type GuestWelcomeLang,
  type GuestWelcomeMode,
} from '@/lib/guest-welcome';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
  mesaSelectionChipStrongClass,
} from '@/lib/mesa-selection-chip';
import { FORM_CONTROL_PLACEHOLDER_CLASS, FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';

type Props = {
  restaurantName: string;
  restaurantLogoUrl: string | null;
  initialConfig: GuestWelcomeConfig;
  allBuffetCards: GuestWelcomeBuffetCard[];
};

const LANG_NAMES: Record<GuestWelcomeLang, string> = {
  pt: 'Português (PT)',
  en: 'English (EN)',
  zh: '中文 (ZH)',
};

const SETTINGS_TEXTAREA_CLASS = `w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 ${FORM_CONTROL_TEXT_CLASS} text-brand-text ${FORM_CONTROL_PLACEHOLDER_CLASS} focus:border-brand-gold/50 focus:outline-none focus:ring-1 focus:ring-brand-gold/30`;

export function GuestWelcomeSettingsManager({
  restaurantName,
  restaurantLogoUrl,
  initialConfig,
  allBuffetCards,
}: Props) {
  const { slug: storeSlug } = useDashboardStore();
  const router = useRouter();
  const { lang: uiLang } = useLanguage();
  const t = getGuestWelcomeSettingsCopy(uiLang);

  const [config, setConfig] = useState<GuestWelcomeConfig>(initialConfig);
  const [editLang, setEditLang] = useState<GuestWelcomeLang>('pt');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const visiblePreviewCards = useMemo(() => {
    const hidden = new Set(config.hidden_buffet_ids);
    return allBuffetCards.filter((c) => !hidden.has(c.id));
  }, [allBuffetCards, config.hidden_buffet_ids]);

  const updateI18n = (
    field:
      | 'title'
      | 'subtitle'
      | 'intro'
      | 'child_rule'
      | 'child_free'
      | 'legend_title'
      | 'legend_body'
      | 'footnote'
      | 'cta',
    value: string,
  ) => {
    setConfig((prev) => ({
      ...prev,
      [field]: { ...prev[field], [editLang]: value },
    }));
  };

  const toggleBuffetVisibility = (buffetId: string, visible: boolean) => {
    setConfig((prev) => {
      const nextHidden = visible
        ? prev.hidden_buffet_ids.filter((id) => id !== buffetId)
        : Array.from(new Set([...prev.hidden_buffet_ids, buffetId]));
      return { ...prev, hidden_buffet_ids: nextHidden };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(restaurantApiPath(storeSlug, '/welcome'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: GuestWelcomeConfig;
        error?: string;
      };
      if (!res.ok || !json.config) {
        setError(t.saveFail);
        return;
      }
      setConfig(json.config);
      setSuccess(t.saveOk);
      router.refresh();
    } catch {
      setError(t.saveFail);
    } finally {
      setSaving(false);
    }
  };

  const handlePosterFile = async (file: File | null, strip: boolean) => {
    setUploading(true);
    setError('');
    setSuccess('');
    try {
      let uploadFile = file;
      if (uploadFile && !strip) {
        uploadFile = await compressGuestWelcomePosterFile(uploadFile);
      }
      const form = new FormData();
      form.set('lang', editLang);
      if (strip) form.set('strip_image', '1');
      if (uploadFile) form.set('file', uploadFile);

      const res = await fetch(restaurantApiPath(storeSlug, '/welcome-poster'), {
        method: 'POST',
        credentials: 'include',
        body: form,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: GuestWelcomeConfig;
        error?: string;
      };
      if (!res.ok || !json.config) {
        setError(t.posterUploadFail);
        return;
      }
      setConfig((prev) => ({
        ...prev,
        poster_urls: json.config!.poster_urls,
        updated_at: json.config!.updated_at,
      }));
      setSuccess(strip ? t.posterRemoved : t.posterUploaded);
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : 'upload_failed';
      setError(code === 'image_too_large' ? t.posterTooLarge : t.posterUploadFail);
    } finally {
      setUploading(false);
    }
  };

  const currentLangPosterUrl = resolveGuestWelcomePosterUrl(
    {
      poster_urls: { pt: null, en: null, zh: null, [editLang]: config.poster_urls[editLang] },
    },
    editLang,
  );

  const defaults = useMemo(() => defaultGuestWelcomeConfig(), []);
  const langTag = editLang.toUpperCase();

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
      {/* LEFT: Editor Controls */}
      <div className="space-y-5">
        {error ? <p className="mesa-alert-danger px-4 py-2 text-sm">{error}</p> : null}
        {success ? <p className="mesa-alert-success px-4 py-2 text-sm">{success}</p> : null}

        {/* Header & Language Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-border bg-brand-card p-4">
          <div>
            <h2 className="text-base font-semibold text-brand-text">{t.title}</h2>
            <p className="mt-0.5 text-xs text-brand-text-muted">{t.subtitle}</p>
          </div>
          <div className="inline-flex items-center gap-1.5">
            {GUEST_WELCOME_LANGS.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setEditLang(code)}
                className={`${mesaSelectionChipShellClass} px-3 py-1.5 text-xs ${mesaSelectionChipStrongClass(editLang === code)}`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* 1. Master Switch & Mode */}
        <section className="space-y-4 rounded-xl border border-brand-border bg-brand-card p-4">
          <h3 className="text-sm font-semibold text-brand-text">{t.sectionSwitchMode}</h3>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-brand-border/70 bg-brand-bg/40 px-3.5 py-3">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-brand-text">{t.enabledLabel}</span>
              <span className="mt-0.5 block text-xs text-brand-text-muted">{t.enabledDesc}</span>
            </span>
          </label>

          {/* Two Mode Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                {
                  mode: 'template' as GuestWelcomeMode,
                  title: t.modeTemplateTitle,
                  desc: t.modeTemplateDesc,
                },
                {
                  mode: 'poster' as GuestWelcomeMode,
                  title: t.modePosterTitle,
                  desc: t.modePosterDesc,
                },
              ] as const
            ).map((opt) => {
              const active = config.mode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, mode: opt.mode }))}
                  className={`rounded-xl border p-3.5 text-left transition-colors ${mesaSelectionChipSoftClass(active)}`}
                >
                  <div className="text-sm font-semibold text-brand-text">{opt.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-brand-text-muted">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* MODE A: POSTER UPLOAD PANEL */}
        {config.mode === 'poster' ? (
          <section className="space-y-4 rounded-xl border border-brand-border bg-brand-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-brand-text">
                {t.sectionPoster} ({LANG_NAMES[editLang]})
              </h3>
              {currentLangPosterUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={uploading}
                  onClick={() => void handlePosterFile(null, true)}
                >
                  {t.removePoster}
                </Button>
              ) : null}
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand-gold/50 bg-brand-gold/5 px-4 py-6 text-center transition-colors hover:bg-brand-gold/10">
              <span className="text-2xl" aria-hidden>
                🖼️
              </span>
              <span className="text-sm font-semibold text-brand-gold">
                {uploading ? t.uploadingPoster : t.choosePoster}
              </span>
              <span className="text-xs text-brand-text-muted">{t.posterHint}</span>
              <input
                type="file"
                accept={GUEST_WELCOME_POSTER_ACCEPT}
                disabled={uploading}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  if (file) void handlePosterFile(file, false);
                }}
              />
            </label>

            <Input
              label={`${t.ctaLabel} (${langTag})`}
              value={config.cta[editLang]}
              placeholder={defaults.cta[editLang]}
              onChange={(e) => updateI18n('cta', e.target.value)}
            />
          </section>
        ) : (
          /* MODE B: CUSTOMIZABLE LIVE-BUFFET TEMPLATE PANELS */
          <>
            <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4">
              <h3 className="text-sm font-semibold text-brand-text">
                {t.sectionHero} ({langTag})
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={t.headlineLabel}
                  value={config.title[editLang]}
                  placeholder={defaults.title[editLang]}
                  onChange={(e) => updateI18n('title', e.target.value)}
                />
                <Input
                  label={t.subtitleLabel}
                  value={config.subtitle[editLang]}
                  placeholder={defaults.subtitle[editLang]}
                  onChange={(e) => updateI18n('subtitle', e.target.value)}
                />
              </div>
              <Input
                label={t.introLabel}
                value={config.intro[editLang]}
                placeholder={defaults.intro[editLang]}
                onChange={(e) => updateI18n('intro', e.target.value)}
              />
            </section>

            <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-brand-text">{t.sectionBuffets}</h3>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
                  {t.syncedBadge}
                </span>
              </div>

              {allBuffetCards.length === 0 ? (
                <p className="rounded-lg border border-brand-border/70 bg-brand-bg/40 p-3 text-xs text-brand-text-muted">
                  {t.emptyBuffets}
                </p>
              ) : (
                <div className="divide-y divide-brand-border rounded-lg border border-brand-border/70 bg-brand-bg/40">
                  {allBuffetCards.map((card) => {
                    const visible = !config.hidden_buffet_ids.includes(card.id);
                    return (
                      <label
                        key={card.id}
                        className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5"
                      >
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={(e) => toggleBuffetVisibility(card.id, e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-brand-text">
                            {card.name}
                          </span>
                          <span className="block text-xs text-brand-text-muted">
                            {t.syncedColumnsCount.replace('{n}', String(card.columns.length))}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={`${t.childRuleLabel} (${langTag})`}
                  value={config.child_rule[editLang]}
                  placeholder={defaults.child_rule[editLang]}
                  onChange={(e) => updateI18n('child_rule', e.target.value)}
                />
                <Input
                  label={`${t.childFreeLabel} (${langTag})`}
                  value={config.child_free[editLang]}
                  placeholder={defaults.child_free[editLang]}
                  onChange={(e) => updateI18n('child_free', e.target.value)}
                />
              </div>
            </section>

            <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4">
              <h3 className="text-sm font-semibold text-brand-text">
                {t.sectionLegendCta} ({langTag})
              </h3>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-brand-border/70 bg-brand-bg/40 px-3.5 py-2.5">
                <input
                  type="checkbox"
                  checked={config.show_legend}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, show_legend: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-brand-text">
                    {t.showLegendLabel}
                  </span>
                  <span className="block text-xs text-brand-text-muted">{t.showLegendDesc}</span>
                </span>
              </label>

              {config.show_legend ? (
                <div className="space-y-3">
                  <Input
                    label={t.legendTitleLabel}
                    value={config.legend_title[editLang]}
                    placeholder={defaults.legend_title[editLang]}
                    onChange={(e) => updateI18n('legend_title', e.target.value)}
                  />
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-brand-text-muted">
                      {t.legendBodyLabel}
                    </label>
                    <textarea
                      rows={2}
                      value={config.legend_body[editLang]}
                      placeholder={defaults.legend_body[editLang]}
                      onChange={(e) => updateI18n('legend_body', e.target.value)}
                      className={SETTINGS_TEXTAREA_CLASS}
                    />
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={t.footnoteLabel}
                  value={config.footnote[editLang]}
                  placeholder={defaults.footnote[editLang]}
                  onChange={(e) => updateI18n('footnote', e.target.value)}
                />
                <Input
                  label={t.ctaLabel}
                  value={config.cta[editLang]}
                  placeholder={defaults.cta[editLang]}
                  onChange={(e) => updateI18n('cta', e.target.value)}
                />
              </div>
            </section>
          </>
        )}

        {/* Save Bar */}
        <div className="flex justify-end">
          <Button type="button" variant="gold" loading={saving} onClick={() => void handleSave()}>
            {t.saveBtn}
          </Button>
        </div>
      </div>

      {/* RIGHT: Sticky Live Mobile Preview */}
      <div className="flex flex-col items-center gap-2 xl:sticky xl:top-6">
        <div className="flex items-center gap-2 text-xs text-brand-text-muted">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
          <span>{t.previewLabel}</span>
        </div>
        <div className="h-[740px] w-full max-w-[390px] overflow-hidden rounded-[32px] border-[7px] border-brand-border bg-brand-bg shadow-2xl">
          <CustomerWelcomeSurface
            config={config}
            buffetCards={visiblePreviewCards}
            restaurantName={restaurantName}
            restaurantLogoUrl={restaurantLogoUrl}
            tableName="Mesa 12"
            lang={editLang}
            onChangeLang={setEditLang}
            onStartOrdering={() => undefined}
            isPreview
          />
        </div>
      </div>
    </div>
  );
}
