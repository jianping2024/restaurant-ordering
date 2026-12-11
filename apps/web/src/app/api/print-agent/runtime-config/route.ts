import { NextResponse } from 'next/server';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  defaultPrintAgentCloudConfig,
  normalizePrintAgentCloudConfig,
  printAgentRuntimeConfig,
} from '@/lib/print-agent-config';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';
import { resolveRecommendedAgentVersion } from '@/lib/print-agent-download';

export const runtime = 'nodejs';

/** Agent pulls once at startup (Bearer JWT). Overrides local schedule + poll only. */
export async function GET(req: Request) {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const ctx = await verifyActiveAgentBearer(req, admin);
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { data: row, error } = await admin
    .from('restaurants')
    .select('print_agent_config, timezone')
    .eq('id', ctx.restaurant_id)
    .single();

  if (error) {
    return NextResponse.json({ error: 'query_failed', message: error.message }, { status: 500 });
  }

  const raw = row?.print_agent_config;
  const config =
    raw && typeof raw === 'object' && Object.keys(raw as object).length > 0
      ? normalizePrintAgentCloudConfig(raw)
      : defaultPrintAgentCloudConfig();

  const recommended = await resolveRecommendedAgentVersion();
  return NextResponse.json({
    ...printAgentRuntimeConfig(config, parseRestaurantTimeZone(row?.timezone)),
    ...(recommended ? { recommended_agent_version: recommended } : {}),
  });
}
