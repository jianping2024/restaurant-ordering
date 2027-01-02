'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { OPS_FIELD_INLINE_CLASS } from '@/components/ui/form-styles';

export function RestaurantDetailActions({
  restaurantId,
  embedded = false,
}: {
  restaurantId: string;
  /** When true, omit outer card chrome (parent already provides section). */
  embedded?: boolean;
}) {
  const [password, setPassword] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState<'custom' | 'random' | null>(null);
  const loading = busyAction !== null;
  const [confirmRandomOpen, setConfirmRandomOpen] = useState(false);

  const resetPassword = async (useRandom: boolean) => {
    setError('');
    setResult('');
    setBusyAction(useRandom ? 'random' : 'custom');
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/reset-owner-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          password: useRandom ? undefined : password,
          forceChange: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        detail?: string;
        temporaryPassword?: string;
      };
      if (!res.ok) {
        setError(json.message || json.detail || json.error || '重置失败');
        if (useRandom) setConfirmRandomOpen(false);
        return;
      }
      setResult(json.temporaryPassword || '已更新');
      if (useRandom) {
        setPassword('');
        setConfirmRandomOpen(false);
      }
    } catch {
      setError('网络错误');
      if (useRandom) setConfirmRandomOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const body = (
    <>
      {!embedded ? (
        <>
          <h2 className="text-lg font-medium">重置店主密码</h2>
          <p className="mt-1 text-sm text-ops-subtle">操作会写入审计日志</p>
        </>
      ) : (
        <h3 className="mt-6 text-sm font-medium text-ops-text-secondary">重置密码</h3>
      )}
      {error ? <p className="mt-3 text-sm text-ops-danger">{error}</p> : null}
      {result ? (
        <p className="mt-3 text-sm text-ops-success">
          新密码：<code className="rounded bg-ops-bg px-1">{result}</code>（请安全传达给店主）
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="指定密码（至少 6 位）"
          className={`${OPS_FIELD_INLINE_CLASS} min-w-[200px] flex-1`}
        />
        <Button
          type="button"
          variant="outline"
          loading={busyAction === 'custom'}
          disabled={loading || password.length < 6}
          onClick={() => void resetPassword(false)}
        >
          设为指定密码
        </Button>
        <Button
          type="button"
          variant="outline"
          loading={busyAction === 'random'}
          disabled={loading}
          onClick={() => setConfirmRandomOpen(true)}
        >
          生成随机密码
        </Button>
      </div>
      <ConfirmModal
        open={confirmRandomOpen}
        onClose={() => {
          if (!loading) setConfirmRandomOpen(false);
        }}
        title="确认重置店主密码"
        message="将立即为店主生成新的随机密码，原密码将失效并强制下次登录修改。确认继续？"
        confirmLabel="确认重置"
        cancelLabel="取消"
        variant="danger"
        confirming={busyAction === 'random'}
        onConfirm={() => void resetPassword(true)}
      />
    </>
  );

  if (embedded) return <div>{body}</div>;

  return (
    <section className="mt-10 rounded-lg border border-ops-border bg-ops-surface p-5">{body}</section>
  );
}
