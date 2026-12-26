import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { loadFleetUpgradesOverview } from '@/lib/fleet-upgrades';

export async function GET() {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  const overview = await loadFleetUpgradesOverview(admin);
  return NextResponse.json(overview);
}
