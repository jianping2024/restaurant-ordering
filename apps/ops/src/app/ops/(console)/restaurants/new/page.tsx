'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import {
  DEFAULT_BUFFET_SERVICE_MODE,
  RESTAURANT_COUNTRY_OPTIONS,
  todayLisbonCalendarDate,
  type BuffetServiceMode,
  type DeploymentMode,
  type RestaurantCountryCode,
} from '@mesa/shared';
import { DatePicker, NativeSelect, PasswordInput } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import {
  OPS_FIELD_CLASS,
  opsRadioCardClass,
  opsRadioDotClass,
} from '@/components/ui/form-styles';
import { formatDeploymentModeLabel } from '@/lib/ops-license-status';

function RadioDot({ active }: { active: boolean }) {
  return (
    <span className={opsRadioDotClass(active)} aria-hidden>
      {active ? <span className="h-2 w-2 rounded-full bg-amber-400" /> : null}
    </span>
  );
}

export default function NewRestaurantPage() {
  const router = useRouter();
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('cloud');
  const [buffetServiceMode, setBuffetServiceMode] =
    useState<BuffetServiceMode>(DEFAULT_BUFFET_SERVICE_MODE);
  const [restaurantName, setRestaurantName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [countryCode, setCountryCode] = useState<RestaurantCountryCode>('PT');
  const [slug, setSlug] = useState('');
  const [licenseValidUntil, setLicenseValidUntil] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const minLicenseDate = todayLisbonCalendarDate();

  const onPrem = deploymentMode === 'on_prem';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/ops/restaurants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          deploymentMode,
          buffetServiceMode,
          restaurantName,
          email,
          password: onPrem ? undefined : password,
          countryCode,
          slug: slug.trim() || undefined,
          // Lisbon calendar day only; server normalizes to Europe/Lisbon EOD.
          licenseValidUntil: onPrem && licenseValidUntil ? licenseValidUntil : undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        restaurantId?: string;
        deploymentMode?: string;
      };
      if (!res.ok) {
        setError(json.error || '创建失败');
        return;
      }
      if (json.deploymentMode === 'on_prem' && json.restaurantId) {
        router.push(`/ops/licenses/${json.restaurantId}`);
      } else {
        router.push(`/ops/restaurants/${json.restaurantId}`);
      }
      router.refresh();
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg">
      <Link href="/ops" className="text-sm text-ops-subtle hover:text-ops-text-secondary">
        ← 返回列表
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">{onPrem ? '登记本地门店' : '创建云餐厅 + 店主'}</h1>
      <p className="mt-2 text-sm text-ops-subtle">
        {onPrem
          ? '只在平台登记控制面档案，不创建云 Auth 店主。装机后用安装码认领。'
          : '在云营业库创建餐厅并开通店主账号。'}
      </p>
      {error ? <p className="mt-4 text-sm text-ops-danger">{error}</p> : null}
      <form onSubmit={onSubmit} className="mt-6 space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm text-ops-muted">交付方式</legend>
          <div className="flex flex-wrap gap-2">
            <label className={opsRadioCardClass(deploymentMode === 'cloud')}>
              <input
                type="radio"
                name="mode"
                className="sr-only"
                checked={deploymentMode === 'cloud'}
                onChange={() => setDeploymentMode('cloud')}
              />
              <RadioDot active={deploymentMode === 'cloud'} />
              {formatDeploymentModeLabel('cloud')}（SaaS）
            </label>
            <label className={opsRadioCardClass(deploymentMode === 'on_prem')}>
              <input
                type="radio"
                name="mode"
                className="sr-only"
                checked={deploymentMode === 'on_prem'}
                onChange={() => setDeploymentMode('on_prem')}
              />
              <RadioDot active={deploymentMode === 'on_prem'} />
              {formatDeploymentModeLabel('on_prem')}（on-prem）
            </label>
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm text-ops-muted">自助业态</legend>
          <p className="text-xs text-ops-subtle">
            开店时选定；仅 Ops 可改。经典：菜品无限量。寿司：菜单可配置每人限量与超额价。
          </p>
          <div className="flex flex-wrap gap-2">
            <label className={opsRadioCardClass(buffetServiceMode === 'classic')}>
              <input
                type="radio"
                name="buffetServiceMode"
                className="sr-only"
                checked={buffetServiceMode === 'classic'}
                onChange={() => setBuffetServiceMode('classic')}
              />
              <RadioDot active={buffetServiceMode === 'classic'} />
              经典自助
            </label>
            <label className={opsRadioCardClass(buffetServiceMode === 'sushi')}>
              <input
                type="radio"
                name="buffetServiceMode"
                className="sr-only"
                checked={buffetServiceMode === 'sushi'}
                onChange={() => setBuffetServiceMode('sushi')}
              />
              <RadioDot active={buffetServiceMode === 'sushi'} />
              寿司自助
            </label>
          </div>
        </fieldset>
        <label className="block text-sm text-ops-muted">
          餐厅名称
          <input
            required
            value={restaurantName}
            onChange={(e) => setRestaurantName(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <label className="block text-sm text-ops-muted">
          {onPrem ? '店主邮箱（认领时创建本机账号）' : '店主邮箱'}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        {!onPrem ? (
          <PasswordInput
            variant="zinc"
            label="初始密码（至少 6 位）"
            labelClassName="block text-sm text-ops-muted"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            inputClassName={`${OPS_FIELD_CLASS} pr-10`}
          />
        ) : (
          <label className="block text-sm text-ops-muted">
            初始授权截止日（可选，里斯本日历日 · 当日 23:59:59 过期）
            <DatePicker
              variant="zinc"
              lang="zh"
              value={licenseValidUntil}
              min={minLicenseDate}
              onChange={setLicenseValidUntil}
              placeholder="可选，选择截止日"
              className="mt-1 w-full"
              triggerClassName="mt-1 w-full rounded-lg border border-ops-border-strong bg-ops-bg px-3 py-2 text-left text-sm text-ops-text transition-colors hover:border-ops-border-hover focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </label>
        )}
        <label className="block text-sm text-ops-muted">
          <span className="mb-1 block">国家/地区</span>
          <NativeSelect
            theme="zinc"
            variant="field"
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
        <label className="block text-sm text-ops-muted">
          门店标识（slug，可选，留空自动生成）
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className={`${OPS_FIELD_CLASS} font-mono`}
          />
        </label>
        <Button type="submit" loading={loading}>
          {onPrem ? '登记并前往授权' : '创建'}
        </Button>
      </form>
    </div>
  );
}
