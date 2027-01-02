import path from 'path';
import { fileURLToPath } from 'url';

const configDir = path.dirname(fileURLToPath(import.meta.url));

const isDockerBuild = process.env.DOCKER_BUILD === '1';
const isVercelBuild = process.env.VERCEL === '1';
const skipBuildChecks = isDockerBuild || isVercelBuild;

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Isolate parallel local `next dev` (e.g. UAT on :3003 while :3000 keeps `.next`).
  ...(process.env.MESA_NEXT_DIST_DIR
    ? { distDir: process.env.MESA_NEXT_DIST_DIR }
    : {}),
  // Standalone only for Docker image builds (`DOCKER_BUILD=1`). Local `next start` stays normal.
  ...(isDockerBuild ? { output: 'standalone' } : {}),
  // Skip lint+typecheck during Docker and Vercel builds:
  // - On-prem Docker: already ran on the pack machine; typecheck worker has SIGSEGV'd in-store (Yummy 2026-12-02).
  // - Vercel: commit gate (`gate.sh check`) already runs lint + typecheck locally; skipping avoids duplicating them on Hobby builders.
  ...(skipBuildChecks
    ? {
        eslint: { ignoreDuringBuilds: true },
        typescript: { ignoreBuildErrors: true },
      }
    : {}),
  transpilePackages: ['@mesa/shared', '@mesa/ui'],
  // Recommended Fiscal Agent version: NEXT_PUBLIC_PRINT_AGENT_VERSION (optional pin) or
  // runtime GitHub latest fiscal-agent-v* — never bake legacy apps/print-agent/VERSION.
  // Externalize @supabase/* on the server (avoids broken vendor-chunks paths with `@` in filenames).
  experimental: {
    serverComponentsExternalPackages: ['@supabase/supabase-js', '@supabase/ssr'],
    optimizePackageImports: ['date-fns', 'recharts'],
    ...(isDockerBuild
      ? { outputFileTracingRoot: path.join(configDir, '../..') }
      : {}),
  },
  async redirects() {
    return [
      {
        source: '/dashboard/print-assistant',
        destination: '/dashboard/settings/print-assistant',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/auth/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }],
      },
      {
        source: '/order',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/:slug/order',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
  /**
   * Local CLI / any build where the browser uses root-relative menu image URLs:
   * proxy `/storage/*` to the Supabase gateway so phones never open `:54321`.
   * Mode B edge usually terminates `/storage` before Next; rewrite is a no-op when unused.
   */
  async rewrites() {
    const supabase =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
    if (!supabase) return [];
    const base = supabase.replace(/\/$/, '');
    return [
      {
        source: '/storage/:path*',
        destination: `${base}/storage/:path*`,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
      // On-prem / local Supabase Storage (HTTP gateway).
      {
        protocol: 'http',
        hostname: 'localhost',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
      },
      {
        protocol: 'http',
        hostname: 'host.docker.internal',
      },
    ],
  },
};

export default nextConfig;
