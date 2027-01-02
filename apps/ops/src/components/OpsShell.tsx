'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { OPS_CONSOLE_NAME } from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { OpsThemeToggle } from '@/components/OpsThemeToggle';
import { ReleaseNotesButton } from '@/components/ReleaseNotesButton';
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
  webAppVersion = '',
}: {
  children: React.ReactNode;
  displayName: string;
  role: 'support' | 'admin';
  webAppVersion?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const logout = async () => {
    await fetch('/api/ops/auth/logout', { method: 'POST', credentials: 'include' });
    router.push('/ops/login');
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-ops-bg text-ops-text">
      <header className="border-b border-ops-border bg-ops-surface/90">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-6">
            <span className="shrink-0 text-sm font-semibold tracking-wide text-ops-accent">
              {OPS_CONSOLE_NAME}
            </span>
            <nav className="flex min-w-0 items-center gap-3 overflow-x-auto whitespace-nowrap text-sm [scrollbar-width:none]">
              {NAV.map((item) => {
                const active = navActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`shrink-0 ${
                      active
                        ? 'font-medium text-ops-text-strong'
                        : 'text-ops-muted hover:text-ops-text-soft'
                    }`}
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
                      className={`shrink-0 ${
                        pathname.startsWith(item.href)
                          ? 'font-medium text-ops-text-strong'
                          : 'text-ops-muted hover:text-ops-text-soft'
                      }`}
                    >
                      {item.label}
                    </Link>
                  ))
                : null}
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-sm text-ops-muted">
            <span>{displayName}</span>
            <OpsThemeToggle />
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
      <footer className="mx-auto max-w-5xl border-t border-ops-border/80 px-4 py-4">
        <ReleaseNotesButton webAppVersion={webAppVersion} />
      </footer>
      <ToastContainer />
    </div>
  );
}
