'use client';

import { useCallback, useEffect, useState } from 'react';
import { extraLanFiscalTerminalSlots } from '@mesa/shared';
import { NativeSelect } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { OPS_FIELD_CLASS } from '@/components/ui/form-styles';

type FiscalPolicy = {
  fiscal_profile: 'restaurant' | 'retail' | null;
  max_fiscal_terminals: number;
  terminals_used: number;
};

type Terminal = {
  id: string;
  ops_terminal_ref: string;
  label: string | null;
  active: boolean;
};

type Props = {
  restaurantId: string;
  readOnly?: boolean;
  signingStatus?: 'none' | 'registered' | 'active' | 'revoked';
};

export function RestaurantFiscalPolicyPanel({
  restaurantId,
  readOnly = false,
  signingStatus = 'none',
}: Props) {
  const [policy, setPolicy] = useState<FiscalPolicy | null>(null);
  const [terminals, setTerminals] = useState<Terminal[]>([]);
  const [profileDraft, setProfileDraft] = useState<'restaurant' | 'retail' | ''>('');
  const [maxDraft, setMaxDraft] = useState('1');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingExpiresAt, setPairingExpiresAt] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const busy = busyAction !== null;

  const load = useCallback(async () => {
    setError('');
    const [pRes, tRes] = await Promise.all([
      fetch(`/api/ops/restaurants/${restaurantId}/fiscal-policy`, { credentials: 'include' }),
      fetch(`/api/ops/restaurants/${restaurantId}/fiscal-terminals`, { credentials: 'include' }),
    ]);
    const pJson = (await pRes.json().catch(() => ({}))) as FiscalPolicy & { error?: string };
    const tJson = (await tRes.json().catch(() => ({}))) as { terminals?: Terminal[]; error?: string };
    if (!pRes.ok) {
      setError(pJson.error || '加载策略失败');
      return;
    }
    setPolicy(pJson);
    setProfileDraft(pJson.fiscal_profile ?? '');
    setMaxDraft(String(pJson.max_fiscal_terminals ?? 1));
    if (tRes.ok) {
      setTerminals(tJson.terminals ?? []);
    }
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const savePolicy = async () => {
    if (readOnly || busy) return;
    if (!profileDraft) {
      setError('请先选择开票业态（餐馆 / 商超）');
      return;
    }
    setBusyAction('policy');
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-policy`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiscal_profile: profileDraft,
          max_fiscal_terminals: Number(maxDraft),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as FiscalPolicy & { error?: string };
      if (!res.ok) {
        setError(json.error || '保存失败');
        return;
      }
      setPolicy(json);
      setProfileDraft(json.fiscal_profile ?? '');
      setMaxDraft(String(json.max_fiscal_terminals));
      if (extraLanFiscalTerminalSlots(json.max_fiscal_terminals) === 0) {
        setPairingCode(null);
        setPairingExpiresAt(null);
        setCopied(false);
      }
      setSuccess('策略已保存');
    } finally {
      setBusyAction(null);
    }
  };

  const createPairing = async () => {
    if (readOnly || busy) return;
    setBusyAction('pairing');
    setError('');
    setSuccess('');
    setPairingCode(null);
    setPairingExpiresAt(null);
    setCopied(false);
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-terminals/pairing`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json().catch(() => ({}))) as {
        code?: string;
        expires_at?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(
          json.error === 'fiscal_profile_missing'
            ? '请先保存开票业态后再生成终端配对码'
            : json.error === 'fiscal_signing_not_active'
              ? '请先完成设备注册并激活开票签名钥后再生成配对码'
              : json.error === 'lan_terminals_disabled'
                ? '当前最大开票终端数为 1（仅本机），请先调至 2 及以上并保存'
                : json.error === 'terminals_full'
                  ? '已达额外局域网终端上限，请吊销旧终端或提高上限'
                  : json.error || '生成配对码失败',
        );
        return;
      }
      setPairingCode(json.code ?? null);
      setPairingExpiresAt(json.expires_at ?? null);
      setSuccess('终端配对码已生成');
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  const copyPairingCode = async () => {
    if (!pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopied(true);
    } catch {
      setError('复制失败，请手动选中复制');
    }
  };

  const revokeTerminal = async (terminalId: string) => {
    if (readOnly || busy) return;
    setBusyAction(terminalId);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/fiscal-terminals`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminal_id: terminalId }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || '吊销失败');
        return;
      }
      setSuccess('终端已吊销');
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  const profileOk = Boolean(policy?.fiscal_profile);
  const signingActive = signingStatus === 'active';
  const terminalsUsed = policy?.terminals_used ?? 0;
  const maxTerminals = policy?.max_fiscal_terminals ?? 1;
  const extraLanSlots = extraLanFiscalTerminalSlots(maxTerminals);
  const terminalsFull = terminalsUsed >= extraLanSlots;
  const policyDirty =
    policy !== null &&
    (profileDraft !== (policy.fiscal_profile ?? '') || Number(maxDraft) !== policy.max_fiscal_terminals);
  const activateBlocked = signingStatus === 'registered' && !profileOk;

  return (
    <section className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <h2 className="text-lg font-medium">开票门店策略（Ops）</h2>
      <p className="mt-1 text-sm text-zinc-500">
        业态与终端上限由 Ops 配置；店内登录页不再选择业态。激活签名前必须保存业态。
      </p>

      {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
      {success ? <p className="mt-3 text-sm text-emerald-400">{success}</p> : null}
      {activateBlocked ? (
        <p className="mt-3 text-sm text-amber-400">设备已注册，但尚未配置业态 — 下方保存后再点「激活」。</p>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-zinc-400">
          <span className="mb-1 block font-medium">开票业态</span>
          <NativeSelect
            theme="zinc"
            variant="field"
            value={profileDraft}
            disabled={readOnly || busy}
            onChange={(e) => setProfileDraft(e.target.value as 'restaurant' | 'retail' | '')}
          >
            <option value="">未设置</option>
            <option value="restaurant">餐馆</option>
            <option value="retail">商超</option>
          </NativeSelect>
        </label>
        <label className="block text-sm text-zinc-400">
          <span className="font-medium">最大开票终端数（含本机）</span>
          <input
            type="number"
            min={1}
            className={OPS_FIELD_CLASS}
            value={maxDraft}
            disabled={readOnly || busy}
            onChange={(e) => setMaxDraft(e.target.value)}
          />
        </label>
      </div>

      {!readOnly ? (
        <Button
          type="button"
          variant="outline"
          className="mt-4"
          loading={busyAction === 'policy'}
          disabled={busy || !policyDirty}
          onClick={() => void savePolicy()}
        >
          保存策略
        </Button>
      ) : null}

      <div className="mt-6 border-t border-zinc-800 pt-4">
        <h3 className="text-sm font-medium text-zinc-200">LAN 开票终端（可选）</h3>
        {extraLanSlots === 0 && terminals.length === 0 ? (
          <p className="mt-1 text-xs text-zinc-500">
            当前为单机模式（含本机 127.0.0.1 共 1 台），无需局域网终端配对。如需增加其他开票设备，请将上方「最大开票终端数」调至 2 及以上并保存。
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-zinc-500">
              本机 127.0.0.1 固定占 1 台；已配对额外局域网终端 {terminalsUsed} / {extraLanSlots} 台
            </p>
            <ul className="mt-2 space-y-1 text-sm text-zinc-300">
              {terminals.length === 0 ? (
                <li className="text-zinc-500">暂无已注册额外终端</li>
              ) : (
                terminals.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2">
                    <span>
                      {t.label || t.ops_terminal_ref.slice(0, 8)}
                      {!t.active ? '（已吊销）' : ''}
                    </span>
                    {!readOnly && t.active ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="text-red-400 hover:text-red-300"
                        loading={busyAction === t.id}
                        disabled={busy}
                        onClick={() => void revokeTerminal(t.id)}
                      >
                        吊销
                      </Button>
                    ) : null}
                  </li>
                ))
              )}
            </ul>
            {!readOnly && extraLanSlots > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  loading={busyAction === 'pairing'}
                  disabled={busy || !profileOk || !signingActive || terminalsFull}
                  onClick={() => void createPairing()}
                >
                  生成终端配对码
                </Button>
                {!profileOk ? (
                  <span className="text-xs text-zinc-500">请先在上方保存开票业态</span>
                ) : !signingActive ? (
                  <span className="text-xs text-zinc-500">
                    请先在下方完成设备注册并激活开票签名钥
                  </span>
                ) : terminalsFull ? (
                  <span className="text-xs text-amber-400">
                    已达额外局域网终端上限，请吊销旧终端或提高上限
                  </span>
                ) : null}
              </div>
            ) : null}
            {pairingCode ? (
              <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-lg tracking-widest text-emerald-400">
                    {pairingCode}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void copyPairingCode()}
                  >
                    {copied ? '已复制' : '复制'}
                  </Button>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  一次性配对码
                  {pairingExpiresAt
                    ? ` · 有效期至 ${new Date(pairingExpiresAt).toLocaleString('zh-CN')}`
                    : ' · 30 分钟内有效'}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
