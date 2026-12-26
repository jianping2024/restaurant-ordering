# Mesa ops — production image (Next.js standalone)
# Build from repo root:
#   docker build -f apps/ops/Dockerfile -t mesa-ops:local .

FROM node:20-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/ops/package.json apps/ops/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
RUN --mount=type=cache,target=/root/.npm npm ci

FROM node:20-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/ops apps/ops
COPY packages/shared packages/shared
COPY packages/ui packages/ui
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV DOCKER_BUILD=1
ARG NEXT_PUBLIC_SUPABASE_URL=
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
RUN npm run build -w @mesa/ops

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0
# Runner only, as in apps/web/Dockerfile: a new version must not bust the Next.js build layer.
ARG MESA_WEB_VERSION=
ENV MESA_WEB_VERSION=$MESA_WEB_VERSION
RUN groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 --gid nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /app/apps/ops/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/ops/.next/static ./apps/ops/.next/static
USER nextjs
EXPOSE 3001
CMD ["node", "apps/ops/server.js"]
