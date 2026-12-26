'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Modal } from '@/components/ui/Modal';

type ChainLink = { id: string; createdAt: string; lastUsedAt: string | null };
type LinkCode = { code: string; expiresAt: string };

const DATE_TIME = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function ChainMiniProgramLinkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [links, setLinks] = useState<ChainLink[] | null>(null);
  const [linkCode, setLinkCode] = useState<LinkCode | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ChainLink | null>(null);

  const loadLinks = useCallback(async () => {
    try {
      const res = await fetch('/api/chain/links');
      if (!res.ok) throw new Error();
      setLinks(((await res.json()) as { links: ChainLink[] }).links);
    } catch {
      setError('绑定列表加载失败，请关闭后重试。');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setLinkCode(null);
    setError(null);
    void loadLinks();
    // The boss binds on the phone, then comes back to this window.
    const onFocus = () => void loadLinks();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [open, loadLinks]);

  useEffect(() => {
    if (!open || !linkCode) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, linkCode]);

  const createCode = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch('/api/chain/link-codes', { method: 'POST' });
      if (!res.ok) throw new Error();
      setLinkCode((await res.json()) as LinkCode);
      setNow(Date.now());
    } catch {
      setError('绑定码生成失败，请重试。');
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(linkCode.code);
      setCopied(true);
    } catch {
      setError('无法自动复制，请手动输入绑定码。');
    }
  };

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/chain/links/${revoking.id}`, { method: 'DELETE' });
      // 404 = already unlinked on the phone; the reload below shows the truth.
      if (!res.ok && res.status !== 404) throw new Error();
      await loadLinks();
    } catch {
      setError('解绑失败，请重试。');
    } finally {
      setRevoking(null);
      setBusy(false);
    }
  };

  const remainingMs = linkCode ? Date.parse(linkCode.expiresAt) - now : 0;
  const codeLive = linkCode !== null && remainingMs > 0;

  return (
    <>
      <Modal open={open} onClose={onClose} title="小程序绑定" size="sm">
        <div className="space-y-5 text-sm">
          <p className="text-brand-text-muted">
            打开微信小程序「欧邻」→ 我的 → 门店数据，输入绑定码，就能在微信里看门店数据。
          </p>

          {error && (
            <p role="alert" className="text-status-danger">
              {error}
            </p>
          )}

          <div className="rounded-xl border border-brand-border bg-brand-bg p-4 text-center">
            {codeLive ? (
              <>
                <div className="select-all font-mono text-3xl font-semibold tracking-widest text-brand-gold">
                  {linkCode.code}
                </div>
                <p className="mt-1 tabular-nums text-xs text-brand-text-muted">
                  {formatCountdown(remainingMs)} 后失效，只能使用一次
                </p>
              </>
            ) : (
              <p className="text-brand-text-muted">
                {linkCode ? '绑定码已失效，请重新生成。' : '绑定码 10 分钟内有效，只能使用一次。'}
              </p>
            )}
            <div className="mt-3 flex justify-center gap-2">
              {codeLive && (
                <Button size="sm" onClick={() => void copyCode()}>
                  {copied ? '已复制' : '复制'}
                </Button>
              )}
              <Button
                size="sm"
                variant={codeLive ? 'ghost' : 'gold'}
                disabled={busy}
                onClick={() => void createCode()}
              >
                {linkCode ? '重新生成' : '生成绑定码'}
              </Button>
            </div>
          </div>

          <div>
            <h3 className="font-semibold text-brand-text">已绑定的微信（{links?.length ?? 0}/5）</h3>
            {links?.length === 0 && <p className="mt-2 text-brand-text-muted">还没有绑定。</p>}
            <ul className="mt-1 divide-y divide-brand-border">
              {(links ?? []).map((link, idx) => (
                <li key={link.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="text-brand-text">微信 {idx + 1}</div>
                    <div className="tabular-nums text-xs text-brand-text-muted">
                      {DATE_TIME.format(new Date(link.createdAt))} 绑定 ·{' '}
                      {link.lastUsedAt
                        ? `${DATE_TIME.format(new Date(link.lastUsedAt))} 使用过`
                        : '还没使用'}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRevoking(link)}>
                    解绑
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Modal>
      <ConfirmModal
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title="解绑这个微信？"
        message="解绑后，它将不能再查看门店数据，需要新的绑定码才能重新绑定。"
        confirmLabel="解绑"
        cancelLabel="取消"
        variant="danger"
        confirming={busy}
        onConfirm={revoke}
      />
    </>
  );
}
