'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  linkPlanReady,
  matchRoleByName,
  planStaffMembershipLinks,
  storeMatchesSearch,
  type LinkOverride,
  type LinkableRole,
} from '@mesa/shared';
import { NativeSelect } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { OPS_CHECKBOX_CLASS, OPS_FIELD_INLINE_CLASS } from '@/components/ui/form-styles';
import { showToast } from '@/components/ui/Toast';

type Store = {
  id: string;
  name: string;
  slug: string;
  city: string;
  suspended: boolean;
  roles: LinkableRole[];
};

type Account = { userId: string; loginName: string; isPrintAgent: boolean };

type Membership = {
  membershipId: string;
  restaurantId: string;
  roleName: string;
  displayName: string;
  disabledAt: string | null;
};

type SubmitResult = { restaurantId: string; ok: boolean; error?: string; accountRetired?: boolean };

const ERROR_LABELS: Record<string, string> = {
  account_not_found: '找不到这个登录名的员工账号',
  print_agent_account: '打印设备账号只能属于一家店，不能关联或解除',
  owner_account: '这是店铺管理员账号，不能关联为员工',
  already_linked: '已经关联过这家店',
  invalid_role: '角色不存在或已停用',
  store_not_linkable: '这家店不是云端店，不能在这里关联',
  not_linked: '账号没有关联这家店',
  delete_failed: '解除失败',
  insert_failed: '写入失败',
  forbidden: '只有 admin 运营账号能关联或解除',
};

function errorLabel(code: string | undefined): string {
  return (code && ERROR_LABELS[code]) || code || '操作失败';
}

const NO_CITY = '未知城市';

export function StaffLinksClient({ canManage }: { canManage: boolean }) {
  const [stores, setStores] = useState<Store[]>([]);
  const [loadingStores, setLoadingStores] = useState(true);
  const [loginInput, setLoginInput] = useState('');
  const [account, setAccount] = useState<Account | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [lookupError, setLookupError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [roleName, setRoleName] = useState('');
  const [overrides, setOverrides] = useState<Record<string, LinkOverride>>({});
  const [unlinkSelected, setUnlinkSelected] = useState<string[]>([]);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [acting, setActing] = useState(false);
  const [failures, setFailures] = useState<SubmitResult[]>([]);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/ops/staff-links/stores', { credentials: 'include' });
      const json = (await res.json().catch(() => ({}))) as { items?: Store[] };
      setStores(json.items ?? []);
      setLoadingStores(false);
    })();
  }, []);

  const storeById = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);
  const linkedIds = useMemo(() => new Set(memberships.map((m) => m.restaurantId)), [memberships]);

  const lookup = useCallback(async (login: string) => {
    setLookupError('');
    const res = await fetch(`/api/ops/staff-links?login=${encodeURIComponent(login)}`, {
      credentials: 'include',
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      account?: Account;
      memberships?: Membership[];
    };
    if (!res.ok || !json.account) {
      setAccount(null);
      setMemberships([]);
      setLookupError(errorLabel(json.error));
      return;
    }
    setAccount(json.account);
    setMemberships(json.memberships ?? []);
  }, []);

  const startLookup = async () => {
    setLookingUp(true);
    setFailures([]);
    setSelected([]);
    setOverrides({});
    setUnlinkSelected([]);
    try {
      await lookup(loginInput.trim());
    } finally {
      setLookingUp(false);
    }
  };

  /** Role names across the selected stores, most common first. */
  const roleNameOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of selected) {
      for (const r of storeById.get(id)?.roles ?? []) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
      .map(([name]) => name);
  }, [selected, storeById]);

  const effectiveRoleName = roleNameOptions.includes(roleName) ? roleName : roleNameOptions[0] ?? '';

  const plan = useMemo(
    () =>
      planStaffMembershipLinks({
        roleName: effectiveRoleName,
        stores: selected.map((id) => ({
          restaurantId: id,
          roles: storeById.get(id)?.roles ?? [],
          linked: linkedIds.has(id),
        })),
        overrides,
      }),
    [effectiveRoleName, selected, storeById, linkedIds, overrides],
  );
  const toLink = plan.filter((r) => r.status === 'matched' || r.status === 'chosen');
  const needsChoice = plan.filter(
    (r) => r.status === 'missing' || r.status === 'chosen' || r.status === 'skipped',
  );

  const filteredByCity = useMemo(() => {
    const groups = new Map<string, Store[]>();
    for (const s of stores) {
      if (!storeMatchesSearch(s, query)) continue;
      const city = s.city || NO_CITY;
      groups.set(city, [...(groups.get(city) ?? []), s]);
    }
    return Array.from(groups.entries()).sort(([a], [b]) =>
      a === NO_CITY ? 1 : b === NO_CITY ? -1 : a.localeCompare(b, 'pt'),
    );
  }, [stores, query]);

  const toggle = (ids: string[], on: boolean) => {
    const linkable = ids.filter((id) => !linkedIds.has(id));
    setSelected((prev) =>
      on ? Array.from(new Set([...prev, ...linkable])) : prev.filter((id) => !linkable.includes(id)),
    );
  };

  const submitLink = async () => {
    if (!account) return;
    setActing(true);
    setFailures([]);
    try {
      const res = await fetch('/api/ops/staff-links', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: account.userId,
          links: toLink.map((r) => ({
            restaurant_id: r.restaurantId,
            role_id: 'roleId' in r ? r.roleId : '',
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; results?: SubmitResult[] };
      if (!res.ok) {
        showToast(errorLabel(json.error), 'error');
        return;
      }
      const results = json.results ?? [];
      const okCount = results.filter((r) => r.ok).length;
      const skipped = plan.filter((r) => r.status === 'skipped').length;
      const failed = results.filter((r) => !r.ok);
      showToast(
        `已关联 ${okCount} 家店，每家店写了一条平台审计。${skipped ? `跳过 ${skipped} 家。` : ''}`,
        failed.length ? 'info' : 'success',
      );
      setFailures(failed);
      setSelected([]);
      setOverrides({});
      await lookup(account.loginName);
    } finally {
      setActing(false);
    }
  };

  const unlinkAll = unlinkSelected.length > 0 && unlinkSelected.length === memberships.length;

  const submitUnlink = async () => {
    if (!account) return;
    setActing(true);
    setFailures([]);
    try {
      const res = await fetch('/api/ops/staff-links', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: account.userId, restaurant_ids: unlinkSelected }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; results?: SubmitResult[] };
      if (!res.ok) {
        showToast(errorLabel(json.error), 'error');
        return;
      }
      const results = json.results ?? [];
      const retired = results.some((r) => r.accountRetired);
      const failed = results.filter((r) => !r.ok);
      showToast(
        `已解除 ${results.filter((r) => r.ok).length} 家店的关联。${retired ? '账号已没有任何店，已注销。' : ''}`,
        failed.length ? 'info' : 'success',
      );
      setFailures(failed);
      setUnlinkSelected([]);
      if (retired) {
        setAccount(null);
        setMemberships([]);
      } else {
        await lookup(account.loginName);
      }
    } finally {
      setActing(false);
      setConfirmUnlink(false);
    }
  };

  const storeName = (id: string) => storeById.get(id)?.name || id;
  const disabled = !canManage || acting || !account || account.isPrintAgent;

  return (
    <div>
      <h1 className="text-xl font-semibold">关联已有账号到多家店</h1>
      <p className="mt-1 text-sm text-ops-muted">
        只有 ops 能把员工账号关联到多家店。一次勾选多家店，统一指定角色名；系统按名字匹配每家店已有的角色。
        {canManage ? '' : '（只读：需要 admin 运营账号才能提交）'}
      </p>

      <form
        className="mt-5 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void startLookup();
        }}
      >
        <input
          value={loginInput}
          onChange={(e) => setLoginInput(e.target.value)}
          placeholder="员工登录名"
          autoComplete="off"
          className={`${OPS_FIELD_INLINE_CLASS} flex-1`}
        />
        <Button type="submit" loading={lookingUp} disabled={!loginInput.trim()}>
          查找
        </Button>
      </form>
      {lookupError ? <p className="mt-2 text-sm text-ops-danger">{lookupError}</p> : null}
      {failures.length ? (
        <ul className="mt-2 text-sm text-ops-danger">
          {failures.map((f) => (
            <li key={f.restaurantId}>
              {storeName(f.restaurantId)}：{errorLabel(f.error)}
            </li>
          ))}
        </ul>
      ) : null}

      {account ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(320px,1fr)_minmax(360px,1.3fr)]">
          <div className="flex flex-col gap-4">
            <section className="rounded-xl border border-ops-border p-4">
              <h2 className="text-sm font-semibold">
                <span className="font-mono">{account.loginName}</span> 已关联 {memberships.length} 家店
              </h2>
              {account.isPrintAgent ? (
                <p className="mt-2 text-sm text-ops-danger">{errorLabel('print_agent_account')}</p>
              ) : null}
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {memberships.map((m) => (
                  <li key={m.membershipId}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className={OPS_CHECKBOX_CLASS}
                        disabled={disabled}
                        checked={unlinkSelected.includes(m.restaurantId)}
                        onChange={(e) =>
                          setUnlinkSelected((prev) =>
                            e.target.checked
                              ? [...prev, m.restaurantId]
                              : prev.filter((id) => id !== m.restaurantId),
                          )
                        }
                      />
                      <span className="flex-1">{storeName(m.restaurantId)}</span>
                      <span className="text-ops-muted">{m.roleName}</span>
                      {m.disabledAt ? <span className="text-ops-danger">本店已停用</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="danger-outline"
                size="sm"
                className="mt-3"
                disabled={disabled || unlinkSelected.length === 0}
                onClick={() => setConfirmUnlink(true)}
              >
                解除关联 {unlinkSelected.length} 家店
              </Button>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border border-ops-border p-4">
              <label className="text-sm font-semibold">
                <span className="mb-2 block">在这些店的角色</span>
                <NativeSelect
                  theme="zinc"
                  variant="field"
                  value={effectiveRoleName}
                  disabled={roleNameOptions.length === 0}
                  onChange={(e) => {
                    setRoleName(e.target.value);
                    setOverrides({});
                  }}
                >
                  {roleNameOptions.length === 0 ? <option value="">先在右侧勾选店铺</option> : null}
                  {roleNameOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <div className="text-sm font-semibold">提交前预览</div>
              <p className="text-sm text-ops-muted">
                已选 <b className="text-ops-text">{selected.length}</b> 家店，其中{' '}
                <b className="text-ops-text">{plan.filter((r) => r.status === 'matched').length}</b>{' '}
                家能匹配到「{effectiveRoleName || '—'}」。
              </p>
              {needsChoice.length ? (
                <div className="rounded-lg border border-amber-500/40 p-3 text-sm">
                  <p className="text-ops-accent-soft">
                    以下 {needsChoice.length} 家没有「{effectiveRoleName}」角色，请逐家选角色或跳过：
                  </p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {needsChoice.map((row) => {
                      const store = storeById.get(row.restaurantId);
                      const value = overrides[row.restaurantId];
                      return (
                        <li key={row.restaurantId} className="flex items-center gap-2">
                          <span className="flex-1">{store?.name}</span>
                          <NativeSelect
                            theme="zinc"
                            variant="compact"
                            aria-label={`${store?.name ?? ''} 的角色`}
                            value={value === 'skip' ? 'skip' : value?.roleId ?? ''}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.restaurantId]:
                                  e.target.value === 'skip' ? 'skip' : { roleId: e.target.value },
                              }))
                            }
                          >
                            <option value="" disabled>
                              请选择
                            </option>
                            {(store?.roles ?? []).map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                            <option value="skip">跳过这家</option>
                          </NativeSelect>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              <Button
                type="button"
                loading={acting}
                disabled={disabled || !linkPlanReady(plan)}
                onClick={() => void submitLink()}
              >
                关联 {toLink.length} 家店
              </Button>
            </section>
          </div>

          <section className="rounded-xl border border-ops-border p-4">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索店名或城市"
              autoComplete="off"
              className={`${OPS_FIELD_INLINE_CLASS} w-full`}
            />
            {loadingStores ? <p className="mt-3 text-sm text-ops-subtle">加载中…</p> : null}
            <div className="mt-2 max-h-[60vh] overflow-y-auto text-sm">
              {filteredByCity.map(([city, inCity]) => {
                const linkable = inCity.filter((s) => !linkedIds.has(s.id));
                const all = linkable.length > 0 && linkable.every((s) => selected.includes(s.id));
                return (
                  <div key={city} className="py-1">
                    <label className="flex items-center gap-2 py-1 font-semibold">
                      <input
                        type="checkbox"
                        className={OPS_CHECKBOX_CLASS}
                        disabled={linkable.length === 0}
                        checked={all}
                        onChange={(e) => toggle(inCity.map((s) => s.id), e.target.checked)}
                      />
                      {city}（全选 {linkable.length} 家）
                    </label>
                    {inCity.map((s) => {
                      const linked = linkedIds.has(s.id);
                      const missing =
                        !linked && !!effectiveRoleName && !matchRoleByName(s.roles, effectiveRoleName);
                      return (
                        <label key={s.id} className="flex items-center gap-2 py-1 pl-6">
                          <input
                            type="checkbox"
                            className={OPS_CHECKBOX_CLASS}
                            disabled={linked}
                            checked={linked || selected.includes(s.id)}
                            onChange={(e) => toggle([s.id], e.target.checked)}
                          />
                          <span className="flex-1">{s.name}</span>
                          {s.suspended ? <span className="text-xs text-ops-subtle">已暂停</span> : null}
                          {linked ? <span className="text-xs text-ops-success">已关联</span> : null}
                          {missing ? (
                            <span className="rounded bg-ops-accent-bg px-1.5 text-xs text-ops-accent-soft">
                              无「{effectiveRoleName}」角色
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}

      <ConfirmModal
        open={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        title="解除关联"
        message={
          account
            ? `确认解除 ${account.loginName} 在 ${unlinkSelected.length} 家店的关联？${
                unlinkAll
                  ? '这是该账号剩下的全部店，解除后账号会被注销。'
                  : '只影响这些店，其他店不受影响。'
              }`
            : ''
        }
        confirmLabel="确认解除"
        cancelLabel="取消"
        variant="danger"
        confirming={acting}
        onConfirm={() => void submitUnlink()}
      />
    </div>
  );
}
