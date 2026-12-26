'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { OPS_CONSOLE_NAME } from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { ToastContainer } from '@/components/ui/Toast';

const NAV = [
  { href: '/ops', label: '餐厅', match: 'restaurants' as const },
  { href: '/ops/staff-links', label: '多店关联', match: 'prefix' as const },
  { href: '/ops/licenses', label: '授权', match: 'prefix' as const },
  { href: '/ops/upgrades', label: '升级', match: 'prefix' as const },
  { href: '/ops/audit', label: '审计', match: 'prefix' as const },
];

const ADMIN_NAV = [
  { href: '/ops/chain-owners', label: '连锁老板' },
  { href: '/ops/settings/pro', label: '定价' },
  { href: '/ops/settings/admins', label: '账号' },
];

function navActive(pathname: string, item: (typeof NAV)[number]): boolean {
  if (item.match === 'restaurants') {
    return (
      pathname === '/ops' ||
      pathname.startsWith('/ops/restaurants')
    );
  }
  return pathname.startsWith(item.href);
}

export function OpsShell({
  children,
  displayName,
  role,
}: {
  children: React.ReactNode;
  displayName: string;
  role: 'support' | 'admin';
}) {
  const pathname = usePathname();
  const router = useRouter();

  const logout = async () => {
    await fetch('/api/ops/auth/logout', { method: 'POST', credentials: 'include' });
    router.push('/ops/login');
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-900/80">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <span className="text-sm font-semibold tracking-wide text-amber-400">{OPS_CONSOLE_NAME}</span>
            <nav className="flex gap-3 text-sm">
              {NAV.map((item) => {
                const active = navActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'}
                  >
                    {item.label}
                  </Link>
                );
              })}
              {role === 'admin'
                ? ADMIN_NAV.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={
                        pathname.startsWith(item.href)
                          ? 'text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }
                    >
                      {item.label}
                    </Link>
                  ))
                : null}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-zinc-400">
            <span>{displayName}</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void logout()}
            >
              登出
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      <ToastContainer />
    </div>
  );
}
