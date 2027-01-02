/** @type {import('next').NextConfig} */
const isDockerBuild = process.env.DOCKER_BUILD === '1';
const skipBuildChecks = isDockerBuild || process.env.VERCEL === '1';

const nextConfig = {
  ...(isDockerBuild ? { output: 'standalone' } : {}),
  transpilePackages: ['@mesa/shared', '@mesa/ui'],
  experimental: {
    serverComponentsExternalPackages: ['@supabase/supabase-js', '@supabase/ssr'],
  },
  ...(skipBuildChecks
    ? {
        eslint: { ignoreDuringBuilds: true },
        typescript: { ignoreBuildErrors: true },
      }
    : {}),
};

export default nextConfig;
