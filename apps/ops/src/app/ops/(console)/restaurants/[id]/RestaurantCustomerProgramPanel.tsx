'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';

type Props = {
  restaurantId: string;
  readOnly: boolean;
  isOnPrem: boolean;
  /** null = the switch could not be read. */
  initialEnabled: boolean | null;
};

/** Per-store customer / membership master switch, independent of plan and Pro grants. */
export function RestaurantCustomerProgramPanel({
  restaurantId,
  readOnly,
  isOnPrem,
  initialEnabled,
}: Props) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState(false);

  const save = async (next: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerProgramEnabled: next }),
      });
      if (!res.ok) {
        showToast('保存失败，请重试', 'error');
        return;
      }
      setEnabled(next);
      showToast(next ? '客户与会员功能已开启' : '客户与会员功能已关闭', 'success');
    } catch {
      showToast('保存失败，请重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="mt-8 rounded-lg border border-ops-border bg-ops-surface p-5"
      data-testid="customer-program-panel"
    >
      <h2 className="text-lg font-medium">客户与会员</h2>
      <p className="mt-1 text-sm text-ops-subtle">
        开启后，店里出现「客户」页面，客人订座或下外卖单时按手机号自动建档。关闭后不再建档，已有资料保留，店员仍可搜索并清除。
        {isOnPrem ? '本地部署门店在下次连上中央时生效。' : ''}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <span className={enabled ? 'text-ops-success-text' : 'text-ops-muted'}>
          {enabled === null ? '读取失败，请刷新页面' : enabled ? '已开启' : '已关闭'}
        </span>
        {!readOnly && enabled !== null ? (
          <Button
            type="button"
            variant="outline"
            loading={busy}
            onClick={() => void save(!enabled)}
          >
            {enabled ? '关闭' : '开启'}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
