'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

type FiscalStatus = {
  status: 'none' | 'registered' | 'active' | 'revoked';
  installationId: string | null;
  deviceId: string | null;
  signingKeyVersion: number | null;
  activatedAt: string | null;
  revokedAt: string | null;
  hasDevicePublicKey: boolean;
};

const statusLabel: Record<FiscalStatus['status'], string> = {
  none: '未注册设备',
  registered: '设备已上报，待激活',
  active: '已激活',
  revoked: '已吊销',
};

type Props = {
  restaurantId: string;
  readOnly?: boolean;
};

export function RestaurantFiscalSigningPanel({ restaurantId, readOnly = false }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<FiscalStatus | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyAction, setBusyAction] = useState<'activate' | 'revoke' | 'refresh' | null>(null);
  const busy = busyAction !== null;
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = useCallback(async (manual = false) => {
    setError('');
    if (manual) {
      setSuccess('');
      setBusyAction('refresh');
    }
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-signing`, {
        credentials: 'include',
      });
      const json = (await res.json().catch(() => ({}))) as FiscalStatus & { error?: string };
      if (!res.ok) {
        setError(json.error || '加载失败');
        return;
      }
      setStatus(json);
      if (manual) setSuccess('状态已刷新');
    } finally {
      if (manual) setBusyAction(null);
    }
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activate = async () => {
    if (readOnly || busy) return;
    setBusyAction('activate');
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-signing/activate`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!res.ok) {
        setError(
          json.error === 'device_not_registered'
            ? '店内 Agent 尚未上报设备公钥，请先配对并打开开票页同步'
            : json.error === 'product_key_not_configured'
              ? '服务端未配置 FISCAL_PRODUCT_PRIVATE_KEY_PEM'
              : json.error === 'fiscal_profile_missing'
                ? '请先在上方「开票门店策略」保存业态后再激活'
                : json.detail || json.error || '激活失败',
        );
        return;
      }
      await load();
      router.refresh();
      setSuccess('已激活开票签名钥');
    } finally {
      setBusyAction(null);
    }
  };

  const revoke = async () => {
    if (readOnly || busy) return;
    setBusyAction('revoke');
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-signing/revoke`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || '吊销失败');
        return;
      }
      setConfirmRevoke(false);
      await load();
      router.refresh();
      setSuccess('已吊销开票签名钥');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <h2 className="text-lg font-medium">开票签名钥</h2>
      <p className="mt-1 text-sm text-zinc-500">
        激活后店内 Agent 自动领取封装私钥；吊销后须换机或重新注册再激活（不可复活旧记录）。
      </p>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-zinc-500">状态</dt>
          <dd className="text-zinc-100">
            {status ? statusLabel[status.status] : '加载中…'}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">设备</dt>
          <dd className="break-all font-mono text-xs text-zinc-300">
            {status?.deviceId || '—'}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">钥版本</dt>
          <dd>{status?.signingKeyVersion ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">激活时间</dt>
          <dd>
            {status?.activatedAt
              ? new Date(status.activatedAt).toLocaleString('zh-CN')
              : '—'}
          </dd>
        </div>
      </dl>

      {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
      {success ? <p className="mt-3 text-sm text-emerald-400">{success}</p> : null}

      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          type="button"
          loading={busyAction === 'activate'}
          disabled={readOnly || busy || status?.status !== 'registered'}
          onClick={() => void activate()}
        >
          激活开票
        </Button>
        <Button
          type="button"
          variant="danger-outline"
          loading={busyAction === 'revoke'}
          disabled={
            readOnly ||
            busy ||
            !status ||
            (status.status !== 'active' && status.status !== 'registered')
          }
          onClick={() => setConfirmRevoke(true)}
        >
          吊销
        </Button>
        <Button
          type="button"
          variant="outline"
          loading={busyAction === 'refresh'}
          disabled={busy}
          onClick={() => void load(true)}
        >
          刷新
        </Button>
      </div>

      <ConfirmModal
        open={confirmRevoke}
        onClose={() => {
          if (!busy) setConfirmRevoke(false);
        }}
        title="确认吊销开票签名钥"
        message="吊销后须换机或重新注册再激活（不可复活旧记录）。确认继续？"
        confirmLabel="确认吊销"
        cancelLabel="取消"
        variant="danger"
        confirming={busy}
        onConfirm={() => void revoke()}
      />
    </section>
  );
}
