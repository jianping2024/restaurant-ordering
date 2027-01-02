'use client';

import { useCallback, useEffect, useState } from 'react';
import { PasswordInput } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { showToast } from '@/components/ui/Toast';
import {
  OPS_CHECKBOX_CLASS,
  OPS_FIELD_CLASS,
  OPS_FIELD_INLINE_CLASS,
} from '@/components/ui/form-styles';

type RestaurantOption = {
  id: string;
  name: string;
  slug: string;
  deploymentMode: 'cloud' | 'on_prem';
  suspendedAt: string | null;
};

type ChainOwnerRow = {
  id: string;
  userId: string;
  loginName: string | null;
  email: string | null;
  displayName: string;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
  restaurantIds: string[];
};

const ERROR_MESSAGES: Record<string, string> = {
  login_name_required: '请填写登录用户名',
  login_name_reserved: '该用户名是系统保留字，请换一个',
  login_name_invalid: '用户名需 3～32 位小写字母、数字或 . _ -（以字母或数字开头）',
  login_name_taken: '该用户名已被其他老板或员工占用，请换一个',
  password_too_short: '密码至少需要 8 位',
  display_name_required: '请填写老板称呼',
};

function setsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

export function ChainOwnersClient() {
  const [owners, setOwners] = useState<ChainOwnerRow[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [displayName, setDisplayName] = useState('');
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [createSelectedIds, setCreateSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Per-owner draft checkbox selections + saving state
  const [draftBindings, setDraftBindings] = useState<Record<string, string[]>>({});
  const [savingAction, setSavingAction] = useState<{
    userId: string;
    kind: 'bindings' | 'toggle' | 'reset';
  } | null>(null);
  const [confirmDisable, setConfirmDisable] = useState<ChainOwnerRow | null>(null);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ops/chain-owners', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || data.error || '加载失败');
        return;
      }
      const nextOwners: ChainOwnerRow[] = data.owners ?? [];
      setOwners(nextOwners);
      setRestaurants(data.restaurants ?? []);
      const drafts: Record<string, string[]> = {};
      for (const o of nextOwners) {
        drafts[o.userId] = [...o.restaurantIds];
      }
      setDraftBindings(drafts);
    } catch {
      setError('网络错误，请重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleCreateStore = (id: string) => {
    setCreateSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleOwnerStore = (userId: string, restaurantId: string) => {
    setDraftBindings((prev) => {
      const current = prev[userId] ?? [];
      const next = current.includes(restaurantId)
        ? current.filter((x) => x !== restaurantId)
        : [...current, restaurantId];
      return { ...prev, [userId]: next };
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/ops/chain-owners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          displayName,
          loginName,
          password,
          restaurantIds: createSelectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(ERROR_MESSAGES[data.error] || data.detail || data.error || '创建失败', 'error');
        return;
      }
      setDisplayName('');
      setLoginName('');
      setPassword('');
      setCreateSelectedIds([]);
      showToast(
        `已创建连锁老板账号 ${data.loginName}（已绑定 ${data.restaurantIds.length} 家门店）`,
        'success',
      );
      await load();
    } finally {
      setCreating(false);
    }
  };

  const handleSaveBindings = async (owner: ChainOwnerRow) => {
    const nextIds = draftBindings[owner.userId] ?? [];
    setSavingAction({ userId: owner.userId, kind: 'bindings' });
    try {
      const res = await fetch(`/api/ops/chain-owners/${owner.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ restaurantIds: nextIds }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.detail || data.error || '保存失败', 'error');
        return;
      }
      showToast(`已更新 ${owner.displayName} 的门店配置（当前共 ${nextIds.length} 家）`, 'success');
      await load();
    } finally {
      setSavingAction(null);
    }
  };

  const handleToggleDisabled = async (owner: ChainOwnerRow) => {
    const nextDisabled = !owner.disabledAt;
    setSavingAction({ userId: owner.userId, kind: 'toggle' });
    try {
      const res = await fetch(`/api/ops/chain-owners/${owner.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ disabled: nextDisabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.detail || data.error || '状态更新失败', 'error');
        return;
      }
      showToast(nextDisabled ? `已停用 ${owner.displayName}` : `已重新启用 ${owner.displayName}`, 'success');
      await load();
    } finally {
      setSavingAction(null);
      setConfirmDisable(null);
    }
  };

  const handleResetPassword = async (owner: ChainOwnerRow) => {
    if (resetPasswordInput.length < 8) {
      showToast('新密码至少需要 8 位', 'error');
      return;
    }
    setSavingAction({ userId: owner.userId, kind: 'reset' });
    try {
      const res = await fetch(`/api/ops/chain-owners/${owner.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newPassword: resetPasswordInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.detail || data.error || '密码重置失败', 'error');
        return;
      }
      setResettingUserId(null);
      setResetPasswordInput('');
      showToast(`已重置 ${owner.displayName} 的登录密码`, 'success');
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-ops-text-strong">连锁老板账号与门店勾选</h1>
        <p className="mt-1 text-sm text-ops-muted">
          在中央端为连锁老板创建只读查看账号，并勾选其名下的本地店或云端店。
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-ops-danger-border bg-ops-danger-bg/80 px-4 py-3 text-sm text-ops-danger-deep">
          {error}
        </div>
      )}

      {/* Create Chain Owner Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-xl border border-ops-border bg-ops-surface/80 p-5"
      >
        <h2 className="text-base font-medium text-ops-text-strong">新建连锁老板账号</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block text-xs text-ops-muted">
            老板称呼
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例如：陈老板"
              className={OPS_FIELD_CLASS}
            />
          </label>
          <label className="block text-xs text-ops-muted">
            登录用户名（小写字母/数字）
            <input
              type="text"
              required
              minLength={3}
              maxLength={32}
              value={loginName}
              onChange={(e) => setLoginName(e.target.value)}
              placeholder="例如：chen"
              className={OPS_FIELD_CLASS}
            />
          </label>
          <PasswordInput
            variant="zinc"
            label="初始密码（至少 8 位）"
            labelClassName="block text-xs text-ops-muted"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="至少 8 位"
            inputClassName={`${OPS_FIELD_CLASS} pr-10`}
          />
        </div>

        <div>
          <div className="mb-2 text-xs text-ops-muted">
            勾选该老板可见的门店（已选 {createSelectedIds.length} 家）
          </div>
          {restaurants.length === 0 ? (
            <div className="text-xs text-ops-subtle">暂无门店</div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              {restaurants.map((r) => {
                const checked = createSelectedIds.includes(r.id);
                return (
                  <label
                    key={r.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                      checked
                        ? 'border-amber-500/70 bg-ops-accent-bg text-ops-text-strong'
                        : 'border-ops-border bg-ops-bg/60 text-ops-text-secondary hover:border-ops-border-strong'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCreateStore(r.id)}
                        className={OPS_CHECKBOX_CLASS}
                      />
                      <span className="truncate font-medium">{r.name}</span>
                    </span>
                    <span className="shrink-0 rounded bg-ops-surface-muted px-1.5 py-0.5 text-[11px] text-ops-text-secondary">
                      {r.deploymentMode === 'on_prem' ? '本地店' : '云店'}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <Button type="submit" loading={creating}>
            创建老板账号
          </Button>
        </div>
      </form>

      {/* Existing Chain Owners List */}
      <div className="space-y-4">
        <h2 className="text-base font-medium text-ops-text-strong">已有连锁老板（{owners.length}）</h2>

        {loading ? (
          <div className="rounded-xl border border-ops-border bg-ops-surface/50 p-6 text-sm text-ops-muted">
            加载中...
          </div>
        ) : owners.length === 0 ? (
          <div className="rounded-xl border border-ops-border bg-ops-surface/50 p-6 text-sm text-ops-muted">
            还没有创建连锁老板账号，可在上方新建并勾选门店。
          </div>
        ) : (
          owners.map((owner) => {
            const draftIds = draftBindings[owner.userId] ?? owner.restaurantIds;
            const dirty = !setsEqual(draftIds, owner.restaurantIds);
            const busy = savingAction?.userId === owner.userId;
            const busyKind = busy ? savingAction?.kind : null;

            return (
              <div
                key={owner.id}
                className="space-y-4 rounded-xl border border-ops-border bg-ops-surface/70 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-semibold text-ops-text-strong">
                        {owner.displayName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          owner.disabledAt
                            ? 'bg-ops-danger-bg text-ops-danger-soft'
                            : 'bg-ops-success-bg text-ops-success-soft'
                        }`}
                      >
                        {owner.disabledAt ? '已停用' : '启用中'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-ops-muted">
                      用户名：{owner.loginName ?? owner.email ?? owner.userId} · 已勾选 {draftIds.length} 家门店
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busy}
                      onClick={() => {
                        setResettingUserId((prev) =>
                          prev === owner.userId ? null : owner.userId,
                        );
                        setResetPasswordInput('');
                      }}
                    >
                      重置密码
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      loading={busyKind === 'toggle'}
                      disabled={busy}
                      onClick={() => {
                        if (owner.disabledAt) {
                          void handleToggleDisabled(owner);
                        } else {
                          setConfirmDisable(owner);
                        }
                      }}
                    >
                      {owner.disabledAt ? '重新启用' : '停用账号'}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      loading={busyKind === 'bindings'}
                      disabled={busy || !dirty}
                      onClick={() => handleSaveBindings(owner)}
                    >
                      {dirty ? '保存门店勾选' : '已同步'}
                    </Button>
                  </div>
                </div>

                {resettingUserId === owner.userId && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-ops-border bg-ops-bg p-3">
                    <PasswordInput
                      variant="zinc"
                      minLength={8}
                      value={resetPasswordInput}
                      onChange={(e) => setResetPasswordInput(e.target.value)}
                      placeholder="输入新密码（至少 8 位）"
                      className="min-w-[220px] flex-1"
                      inputClassName={`${OPS_FIELD_INLINE_CLASS} w-full pr-10`}
                    />
                    <Button
                      type="button"
                      size="sm"
                      loading={busyKind === 'reset'}
                      disabled={busy}
                      onClick={() => handleResetPassword(owner)}
                    >
                      确认重置
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {restaurants.map((r) => {
                    const checked = draftIds.includes(r.id);
                    return (
                      <label
                        key={r.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                          checked
                            ? 'border-amber-500/70 bg-ops-accent-bg text-ops-text-strong'
                            : 'border-ops-border bg-ops-bg/60 text-ops-muted hover:border-ops-border-strong'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOwnerStore(owner.userId, r.id)}
                            className={OPS_CHECKBOX_CLASS}
                          />
                          <span className="truncate">{r.name}</span>
                        </span>
                        <span className="shrink-0 rounded bg-ops-surface-muted px-1.5 py-0.5 text-[11px] text-ops-text-secondary">
                          {r.deploymentMode === 'on_prem' ? '本地店' : '云店'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmDisable)}
        onClose={() => {
          if (!savingAction) setConfirmDisable(null);
        }}
        title="停用连锁老板账号"
        message={
          confirmDisable
            ? `确认停用 ${confirmDisable.displayName}（${confirmDisable.loginName ?? confirmDisable.email ?? ''}）？停用后将无法登录中央查看端。`
            : ''
        }
        confirmLabel="确认停用"
        cancelLabel="取消"
        variant="danger"
        confirming={
          confirmDisable
            ? savingAction?.userId === confirmDisable.userId && savingAction.kind === 'toggle'
            : false
        }
        onConfirm={() => {
          if (confirmDisable) void handleToggleDisabled(confirmDisable);
        }}
      />
    </div>
  );
}
