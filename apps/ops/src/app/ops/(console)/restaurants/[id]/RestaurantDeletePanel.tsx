'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { OPS_FIELD_CLASS } from '@/components/ui/form-styles';
import { BUSINESS_STATUS_LABEL } from '@/lib/ops-license-status';

export function RestaurantDeletePanel({
  restaurantId,
  slug,
  deletable,
  readOnly = false,
}: {
  restaurantId: string;
  slug: string;
  /** Server-resolved via isOpsRestaurantDeletable — sole gate mirrored in UI. */
  deletable: boolean;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [confirmSlug, setConfirmSlug] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const slugMatches = confirmSlug.trim().toLowerCase() === slug.toLowerCase();

  const runDelete = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ confirmSlug }),
      });
      const json = (await res.json()) as {
        error?: string;
        message?: string;
        detail?: string;
      };
      if (!res.ok) {
        setError(json.message || json.detail || json.error || '删除失败');
        setConfirmOpen(false);
        return;
      }
      router.replace('/ops');
      router.refresh();
    } catch {
      setError('网络错误');
      setConfirmOpen(false);
    } finally {
      setLoading(false);
    }
  };

  if (readOnly) return null;

  return (
    <section className="mt-10 rounded-lg border border-ops-danger-border/70 bg-ops-surface p-5">
      <h2 className="text-lg font-medium text-ops-danger-soft">删除餐厅</h2>
      <p className="mt-1 text-sm text-ops-subtle">
        不可恢复。将清除平台侧该店全部业务数据、本店店籍与菜单图片；只属于本店的员工账号和本店管理员账号会注销，同时关联其他店的员工账号保留、其他店照常使用。本地安装门店的本机数据不会自动清除。
      </p>

      {!deletable ? (
        <p className="mt-4 text-sm text-ops-accent">
          当前状态为「{BUSINESS_STATUS_LABEL.open}」，不可删除。请先在授权管理中暂停后再删。
        </p>
      ) : (
        <>
          <label className="mt-4 block text-sm text-ops-muted">
            输入门店标识（slug）<code className="text-ops-text-soft">{slug}</code> 确认
            <input
              type="text"
              value={confirmSlug}
              onChange={(e) => setConfirmSlug(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className={`${OPS_FIELD_CLASS} font-mono`}
              placeholder={slug}
            />
          </label>
          <Button
            type="button"
            variant="danger"
            className="mt-4"
            loading={loading}
            disabled={!slugMatches}
            onClick={() => setConfirmOpen(true)}
          >
            删除此餐厅
          </Button>
        </>
      )}

      {error ? <p className="mt-3 text-sm text-ops-danger">{error}</p> : null}

      <ConfirmModal
        open={confirmOpen}
        onClose={() => {
          if (!loading) setConfirmOpen(false);
        }}
        title="确认删除餐厅"
        message={`将永久删除「${slug}」及其平台侧全部数据。此操作不可撤销。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="danger"
        confirming={loading}
        onConfirm={() => void runDelete()}
      />
    </section>
  );
}
