'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { showToast } from '@/components/ui/Toast';

type StaffRow = {
  id: string;
  role: string;
  displayName: string;
  loginName: string;
  email: string;
  createdAt: string;
  disabledAt: string | null;
};

const ROLE_LABELS: Record<string, string> = {
  kitchen: '厨房',
  waiter: '服务员',
  cashier: '收银',
};

export function RestaurantStaffClient({
  restaurantId,
  canManage,
}: {
  restaurantId: string;
  canManage: boolean;
}) {
  const [items, setItems] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmDisable, setConfirmDisable] = useState<StaffRow | null>(null);
  const [actingKey, setActingKey] = useState<string | null>(null);
  const acting = actingKey !== null;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await fetch(`/api/ops/restaurants/${restaurantId}/staff`, {
      credentials: 'include',
    });
    if (!res.ok) {
      setError('加载失败');
      setItems([]);
      setLoading(false);
      return;
    }
    const json = (await res.json()) as { items?: StaffRow[] };
    setItems(json.items || []);
    setLoading(false);
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchStaff = async (staffId: string, action: 'disable' | 'enable') => {
    setActingKey(`${action}:${staffId}`);
    try {
      const res = await fetch(`/api/ops/restaurants/${restaurantId}/staff/${staffId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(json.error || '操作失败', 'error');
        return;
      }
      showToast(action === 'disable' ? '已停用员工账号' : '已启用员工账号', 'success');
      await load();
    } finally {
      setActingKey(null);
      setConfirmDisable(null);
    }
  };

  return (
    <div>
      <p className="text-sm text-ops-muted">
        跨店只读查看员工账号{canManage ? '；admin 可代客停用/启用' : ''}。
      </p>

      {error ? <p className="mt-3 text-sm text-ops-danger">{error}</p> : null}

      {loading ? (
        <p className="mt-6 text-sm text-ops-subtle">加载中…</p>
      ) : items.length === 0 ? (
        <p className="mt-6 text-sm text-ops-subtle">暂无员工账号</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-ops-border">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ops-surface text-ops-subtle">
              <tr>
                <th className="px-3 py-2">显示名</th>
                <th className="px-3 py-2">登录名</th>
                <th className="px-3 py-2">角色</th>
                <th className="px-3 py-2">状态</th>
                {canManage ? <th className="px-3 py-2">操作</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="border-t border-ops-border">
                  <td className="px-3 py-2">{row.displayName}</td>
                  <td className="px-3 py-2 font-mono text-xs">{row.loginName}</td>
                  <td className="px-3 py-2">{ROLE_LABELS[row.role] || row.role}</td>
                  <td className="px-3 py-2">
                    {row.disabledAt ? (
                      <span className="text-ops-danger">已停用</span>
                    ) : (
                      <span className="text-ops-success">正常</span>
                    )}
                  </td>
                  {canManage ? (
                    <td className="px-3 py-2">
                      {row.disabledAt ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="text-ops-accent hover:text-ops-accent-soft"
                          loading={actingKey === `enable:${row.id}`}
                          disabled={acting}
                          onClick={() => void patchStaff(row.id, 'enable')}
                        >
                          启用
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="text-ops-danger hover:text-ops-danger-soft"
                          loading={actingKey === `disable:${row.id}`}
                          disabled={acting}
                          onClick={() => setConfirmDisable(row)}
                        >
                          停用
                        </Button>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmModal
        open={!!confirmDisable}
        onClose={() => {
          if (!acting) setConfirmDisable(null);
        }}
        title="停用员工账号"
        message={
          confirmDisable
            ? `确认停用 ${confirmDisable.displayName}（${confirmDisable.loginName}）？只停用本店，不影响该账号在其他店。`
            : ''
        }
        confirmLabel="确认停用"
        cancelLabel="取消"
        variant="danger"
        confirming={confirmDisable ? actingKey === `disable:${confirmDisable.id}` : false}
        onConfirm={() => {
          if (confirmDisable) void patchStaff(confirmDisable.id, 'disable');
        }}
      />
    </div>
  );
}
