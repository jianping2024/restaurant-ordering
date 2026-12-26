import type { Metadata } from 'next';
import { OPS_CONSOLE_NAME, PRODUCT_NAME } from '@mesa/shared';
import { getWebAppBuildInfo } from '@mesa/shared/web-app-build';
import { WebAppBuildReconcile } from '@/components/WebAppBuildReconcile';
import './globals.css';

/** The build version is known only at runtime, so no page may be prerendered without it. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: OPS_CONSOLE_NAME,
  description: `${PRODUCT_NAME} platform operations console`,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        <WebAppBuildReconcile version={getWebAppBuildInfo().version} />
        {children}
      </body>
    </html>
  );
}
