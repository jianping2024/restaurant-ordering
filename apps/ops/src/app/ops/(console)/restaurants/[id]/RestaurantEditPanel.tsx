'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import {
  RESTAURANT_COUNTRY_OPTIONS,
  normalizeBuffetServiceMode,
  type BuffetServiceMode,
  type RestaurantCountryCode,
} from '@mesa/shared';
import { NativeSelect } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import {
  OPS_FIELD_CLASS,
  opsRadioCardClass,
  opsRadioDotClass,
} from '@/components/ui/form-styles';

type Props = {
  restaurantId: string;
  readOnly?: boolean;
  initial: {
    name: string;
    slug: string;
    ownerEmail: string | null;
    address: string | null;
    phone: string | null;
    countryCode: RestaurantCountryCode;
    buffetServiceMode: BuffetServiceMode;
  };
  isOnPrem?: boolean;
};

function RadioDot({ active }: { active: boolean }) {
  return (
    <span className={opsRadioDotClass(active)} aria-hidden>
      {active ? <span className="h-2 w-2 rounded-full bg-amber-400" /> : null}
    </span>
  );
}

export function RestaurantEditPanel({
  restaurantId,
  initial,
  readOnly = false,
  isOnPrem = false,
}: Props) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [slug, setSlug] = useState(initial.slug);
  const [ownerEmail, setOwnerEmail] = useState(initial.ownerEmail || '');
  const [address, setAddress] = useState(initial.address || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const [countryCode, setCountryCode] = useState<RestaurantCountryCode>(initial.countryCode);
  const [buffetServiceMode, setBuffetServiceMode] = useState<BuffetServiceMode>(
    normalizeBuffetServiceMode(initial.buffetServiceMode),
  );

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [slugConfirmOpen, setSlugConfirmOpen] = useState(false);
  const [pendingSlug, setPendingSlug] = useState<string | null>(null);

  const save = async (confirmSlugChange = false) => {
    if (readOnly) return;
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug: pendingSlug ?? slug,
          ownerEmail: ownerEmail.trim() ? ownerEmail.trim().toLowerCase() : undefined,
          address: address.trim() || null,
          phone: phone.trim() || null,
          countryCode,
          buffetServiceMode,
          confirmSlugChange: confirmSlugChange || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (res.status === 409 && json.error === 'slug_change_requires_confirmation') {
        setPendingSlug(slug);
        setSlugConfirmOpen(true);
        return;
      }
      if (!res.ok) {
        setError(json.message || json.error || '保存失败');
        return;
      }
      if (pendingSlug) {
        setSlug(pendingSlug);
        setPendingSlug(null);
      }
      setSuccess('已保存');
      router.refresh();
    } finally {
      setLoading(false);
      setSlugConfirmOpen(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <h2 className="text-lg font-medium">基本信息</h2>
      <p className="mt-1 text-sm text-zinc-500">
        {readOnly ? 'support 账号只读；编辑请使用 admin。' : '仅 admin 可修改；操作写入审计日志'}
      </p>

      {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
      {success ? <p className="mt-3 text-sm text-emerald-400">{success}</p> : null}

      <form onSubmit={onSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm text-zinc-400 sm:col-span-2">
          餐厅名称
          <input
            required
            disabled={readOnly}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <label className="block text-sm text-zinc-400">
          门店标识（slug）
          <input
            required
            disabled={readOnly}
            value={slug}
            onChange={(e) => setSlug(e.target.value.trim().toLowerCase())}
            className={`${OPS_FIELD_CLASS} font-mono`}
          />
        </label>
        <label className="block text-sm text-zinc-400">
          <span className="mb-1 block">国家/地区</span>
          <NativeSelect
            theme="zinc"
            variant="field"
            disabled={readOnly}
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value as RestaurantCountryCode)}
          >
            {RESTAURANT_COUNTRY_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="block text-sm text-zinc-400 sm:col-span-2">
          {isOnPrem ? '店主邮箱（本地认领账号邮箱）' : '店主邮箱（同步更新登录邮箱）'}
          <input
            type="email"
            required
            disabled={readOnly}
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <label className="block text-sm text-zinc-400 sm:col-span-2">
          地址
          <input
            disabled={readOnly}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <label className="block text-sm text-zinc-400 sm:col-span-2">
          电话
          <input
            disabled={readOnly}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>

        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm text-zinc-400">自助业态（仅 Ops 可改）</legend>
          <div className="flex flex-wrap gap-2">
            <label className={opsRadioCardClass(buffetServiceMode === 'classic', readOnly)}>
              <input
                type="radio"
                name="buffetServiceMode"
                className="sr-only"
                disabled={readOnly}
                checked={buffetServiceMode === 'classic'}
                onChange={() => setBuffetServiceMode('classic')}
              />
              <RadioDot active={buffetServiceMode === 'classic'} />
              经典自助
            </label>
            <label className={opsRadioCardClass(buffetServiceMode === 'sushi', readOnly)}>
              <input
                type="radio"
                name="buffetServiceMode"
                className="sr-only"
                disabled={readOnly}
                checked={buffetServiceMode === 'sushi'}
                onChange={() => setBuffetServiceMode('sushi')}
              />
              <RadioDot active={buffetServiceMode === 'sushi'} />
              寿司自助
            </label>
          </div>
        </fieldset>

        {!readOnly ? (
          <div className="sm:col-span-2">
            <Button type="submit" loading={loading}>
              保存更改
            </Button>
          </div>
        ) : null}
      </form>

      <ConfirmModal
        open={slugConfirmOpen}
        onClose={() => {
          setSlugConfirmOpen(false);
          setPendingSlug(null);
        }}
        title="确认更改门店标识"
        message="更改门店标识（slug）会使现有顾客二维码失效。确认仍要修改吗？"
        confirmLabel="确认修改"
        cancelLabel="取消"
        variant="danger"
        confirming={loading}
        onConfirm={() => void save(true)}
      />
    </section>
  );
}
