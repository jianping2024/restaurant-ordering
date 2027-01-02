'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { PasswordInput } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { OpsThemeToggle } from '@/components/OpsThemeToggle';
import { OPS_FIELD_CLASS } from '@/components/ui/form-styles';

export default function OpsBootstrapPage() {
  const router = useRouter();
  const [adminSecret, setAdminSecret] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const res = await fetch('/api/ops/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminSecret, email, password, displayName }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; email?: string };
      if (!res.ok) {
        if (json.error === 'bootstrap_already_done') {
          setError('已有运营账号，请直接登录');
        } else if (json.error === 'invalid_secret') {
          setError('管理员密钥错误');
        } else {
          setError('创建失败，请检查输入');
        }
        return;
      }
      setSuccess(`已创建运营账号 ${json.email}，请登录`);
      setTimeout(() => router.push('/ops/login'), 1500);
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-ops-bg px-4">
      <div className="absolute right-4 top-4">
        <OpsThemeToggle />
      </div>
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-lg border border-ops-border bg-ops-surface p-6 shadow-sm dark:shadow-none"
      >
        <h1 className="text-xl font-semibold text-ops-text-strong">初始化运营账号</h1>
        <p className="mt-2 text-sm text-ops-subtle">
          仅当尚无运营账号时可用。需环境变量 <code className="text-ops-text-secondary">ADMIN_BOOTSTRAP_SECRET</code>。
        </p>
        {error ? <p className="mt-4 text-sm text-ops-danger">{error}</p> : null}
        {success ? <p className="mt-4 text-sm text-ops-success">{success}</p> : null}
        <PasswordInput
          variant="zinc"
          label="管理员密钥"
          labelClassName="mt-4 block text-sm text-ops-muted"
          required
          value={adminSecret}
          onChange={(e) => setAdminSecret(e.target.value)}
          inputClassName={`${OPS_FIELD_CLASS} pr-10`}
        />
        <label className="mt-4 block text-sm text-ops-muted">
          显示名称
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <label className="mt-4 block text-sm text-ops-muted">
          运营邮箱
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={OPS_FIELD_CLASS}
          />
        </label>
        <PasswordInput
          variant="zinc"
          label="初始密码（至少 8 位）"
          labelClassName="mt-4 block text-sm text-ops-muted"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          inputClassName={`${OPS_FIELD_CLASS} pr-10`}
        />
        <Button type="submit" loading={loading} className="mt-6 w-full">
          创建首个运营管理员
        </Button>
        <p className="mt-4 text-center text-sm text-ops-subtle">
          已有账号？<Link href="/ops/login" className="text-ops-accent hover:underline">去登录</Link>
        </p>
      </form>
    </div>
  );
}
