'use client';

import { FormEvent, useMemo, useState } from 'react';
import {
  DECIMAL_INPUT_HTML_PROPS,
  PREMIUM_KEYS,
  normalizeDecimalInput,
  parseDecimalInput,
  parseOptionalDecimal,
  quoteRestaurantSubscriptionEur,
  quoteSubscriptionBaseEur,
  type PremiumKey,
  type ProFeatureProduct,
  type SubscriptionBaseProduct,
} from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { OPS_CHECKBOX_CLASS, OPS_FIELD_CLASS } from '@/components/ui/form-styles';
import { showToast } from '@/components/ui/Toast';
import { PREMIUM_LABELS } from '@/lib/premium-labels';

type FeatureDraft = Record<PremiumKey, { priceMonthEur: string; priceYearEur: string; active: boolean }>;

function toFeatureDraft(products: ProFeatureProduct[]): FeatureDraft {
  const draft = {} as FeatureDraft;
  for (const key of PREMIUM_KEYS) {
    const hit = products.find((p) => p.featureKey === key);
    draft[key] = {
      priceMonthEur: String(hit?.priceMonthEur ?? 0),
      priceYearEur: String(hit?.priceYearEur ?? 0),
      active: hit?.active ?? true,
    };
  }
  return draft;
}

type Props = {
  initial: { base: SubscriptionBaseProduct; products: ProFeatureProduct[] };
};

export function ProSettingsClient({ initial }: Props) {
  const [baseMonth, setBaseMonth] = useState(String(initial.base.priceMonthEur));
  const [baseYear, setBaseYear] = useState(String(initial.base.priceYearEur));
  const [draft, setDraft] = useState<FeatureDraft>(() => toFeatureDraft(initial.products));
  const [loading, setLoading] = useState(false);

  const previewProducts = useMemo((): ProFeatureProduct[] => {
    return PREMIUM_KEYS.map((key) => ({
      featureKey: key,
      priceMonthEur: parseDecimalInput(draft[key].priceMonthEur, { min: 0 }),
      priceYearEur: parseDecimalInput(draft[key].priceYearEur, { min: 0 }),
      active: draft[key].active,
    }));
  }, [draft]);

  const previewBase: SubscriptionBaseProduct = {
    priceMonthEur: parseDecimalInput(baseMonth, { min: 0 }),
    priceYearEur: parseDecimalInput(baseYear, { min: 0 }),
  };

  const allKeys = [...PREMIUM_KEYS];
  const previewMonthTotal = quoteRestaurantSubscriptionEur(
    previewBase,
    allKeys.filter((k) => draft[k].active),
    previewProducts,
    'month',
  );
  const previewYearTotal = quoteRestaurantSubscriptionEur(
    previewBase,
    allKeys.filter((k) => draft[k].active),
    previewProducts,
    'year',
  );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const month = parseOptionalDecimal(baseMonth, { min: 0 });
      const year = parseOptionalDecimal(baseYear, { min: 0 });
      if (month == null || year == null) {
        throw new Error('invalid_price:base');
      }
      const base: SubscriptionBaseProduct = {
        priceMonthEur: month,
        priceYearEur: year,
      };

      const products: ProFeatureProduct[] = PREMIUM_KEYS.map((key) => {
        const m = parseOptionalDecimal(draft[key].priceMonthEur, { min: 0 });
        const y = parseOptionalDecimal(draft[key].priceYearEur, { min: 0 });
        if (m == null || y == null) {
          throw new Error(`invalid_price:${key}`);
        }
        return {
          featureKey: key,
          priceMonthEur: m,
          priceYearEur: y,
          active: draft[key].active,
        };
      });

      const res = await fetch('/api/ops/settings/pro', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base, products }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        showToast(json.message || json.error || '保存失败', 'error');
        return;
      }
      showToast('已保存定价', 'success');
    } catch (err) {
      showToast(
        err instanceof Error && err.message.startsWith('invalid_price:')
          ? '价格须为 ≥0 的数字'
          : '保存失败',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-sm text-ops-muted">基础版定价（欧元）</legend>
        <p className="text-xs text-ops-subtle">
          每家店报价都含这一档。Pro 功能费叠在基础之上。
        </p>
        <div className="grid gap-3 rounded border border-ops-border bg-ops-bg/60 p-3 sm:grid-cols-2">
          <label className="block text-xs text-ops-subtle">
            月价 €
            <input
              {...DECIMAL_INPUT_HTML_PROPS}
              value={baseMonth}
              onChange={(e) => setBaseMonth(normalizeDecimalInput(e.target.value))}
              className={OPS_FIELD_CLASS}
            />
          </label>
          <label className="block text-xs text-ops-subtle">
            年价 €
            <input
              {...DECIMAL_INPUT_HTML_PROPS}
              value={baseYear}
              onChange={(e) => setBaseYear(normalizeDecimalInput(e.target.value))}
              className={OPS_FIELD_CLASS}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm text-ops-muted">Pro 功能定价（欧元）</legend>
        <p className="text-xs text-ops-subtle">
          加购价目。每家店在餐厅详情勾选开通项后计入报价。店能不能用还要看本店是否有效 Pro。
        </p>
        {PREMIUM_KEYS.map((key) => (
          <div
            key={key}
            className="grid gap-3 rounded border border-ops-border bg-ops-bg/60 p-3 sm:grid-cols-[1fr_7rem_7rem_auto]"
          >
            <div>
              <div className="text-sm">{PREMIUM_LABELS[key]}</div>
              <div className="font-mono text-xs text-ops-faint">{key}</div>
            </div>
            <label className="block text-xs text-ops-subtle">
              月价 €
              <input
                {...DECIMAL_INPUT_HTML_PROPS}
                value={draft[key].priceMonthEur}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], priceMonthEur: normalizeDecimalInput(e.target.value) },
                  }))
                }
                className={OPS_FIELD_CLASS}
              />
            </label>
            <label className="block text-xs text-ops-subtle">
              年价 €
              <input
                {...DECIMAL_INPUT_HTML_PROPS}
                value={draft[key].priceYearEur}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], priceYearEur: normalizeDecimalInput(e.target.value) },
                  }))
                }
                className={OPS_FIELD_CLASS}
              />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input
                type="checkbox"
                className={OPS_CHECKBOX_CLASS}
                checked={draft[key].active}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    [key]: { ...prev[key], active: e.target.checked },
                  }))
                }
              />
              在售
            </label>
          </div>
        ))}
      </fieldset>

      <div className="rounded border border-ops-border bg-ops-bg/40 px-3 py-2 text-xs text-ops-subtle">
        示意合计（基础 + 在售 Pro 全开）：基础月 €
        {quoteSubscriptionBaseEur(previewBase, 'month').toFixed(2)}
        ｜合计月 €
        {previewMonthTotal.toFixed(2)}
        ｜合计年 €
        {previewYearTotal.toFixed(2)}
      </div>

      <Button type="submit" loading={loading}>
        保存定价
      </Button>
    </form>
  );
}
