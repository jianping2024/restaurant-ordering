'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { PasswordInput } from '@mesa/ui';
import { OPS_CONSOLE_NAME } from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { OpsThemeToggle } from '@/components/OpsThemeToggle';
import { OPS_FIELD_CLASS } from '@/components/ui/form-styles';

function OpsLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/ops';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/ops/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(
          json.error === 'not_platform_admin'
            ? '该账号不是平台运营账号'
            : '邮箱或密码错误',
        );
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError('网络错误，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="w-full max-w-sm rounded-lg border border-ops-border bg-ops-surface p-6 shadow-sm dark:shadow-none"
    >
      <h1 className="text-xl font-semibold text-ops-text-strong">{OPS_CONSOLE_NAME} 登录</h1>
      <p className="mt-1 text-sm text-ops-subtle">平台内部账号，与店主后台分离</p>
      {error ? <p className="mt-4 text-sm text-ops-danger">{error}</p> : null}
      <label className="mt-6 block text-sm text-ops-muted">
        邮箱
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
        label="密码"
        labelClassName="mt-4 block text-sm text-ops-muted"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        inputClassName={`${OPS_FIELD_CLASS} pr-10`}
      />
      <Button type="submit" loading={loading} className="mt-6 w-full">
        登录
      </Button>
    </form>
  );
}

export default function OpsLoginPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-ops-bg px-4">
      <div className="absolute right-4 top-4">
        <OpsThemeToggle />
      </div>
      <Suspense fallback={<div className="text-ops-subtle">加载中…</div>}>
        <OpsLoginForm />
      </Suspense>
    </div>
  );
}
