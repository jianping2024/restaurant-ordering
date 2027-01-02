'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function RestaurantDetailTabs({
  restaurantId,
  restaurantName,
}: {
  restaurantId: string;
  restaurantName: string;
}) {
  const pathname = usePathname();
  const base = `/ops/restaurants/${restaurantId}`;
  const tabs = [
    { href: base, label: '资料', exact: true },
    { href: `${base}/staff`, label: '员工', exact: false },
  ];

  return (
    <div className="mb-6">
      <Link href="/ops" className="text-sm text-ops-subtle hover:text-ops-text-secondary">
        ← 返回列表
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">{restaurantName}</h1>
      <nav className="mt-4 flex gap-4 border-b border-ops-border text-sm">
        {tabs.map((tab) => {
          const active = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={
                active
                  ? '-mb-px border-b-2 border-ops-accent-border pb-2 text-ops-text-strong'
                  : 'pb-2 text-ops-muted hover:text-ops-text-soft'
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
