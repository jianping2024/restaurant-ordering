import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';
import { bumpFleetUpgradeSignal } from '@/lib/fleet-upgrades';

type ReleaseBody = {
  releaseId?: string;
  webDigest?: string | null;
  releaseDigest?: string | null;
  migrationsHead?: string | null;
  rollbackCompatibleTo?: string | null;
  printAgentMinVersion?: string | null;
  signed?: boolean;
  notes?: string | null;
};

function matchesCiReleaseToken(req: Request): boolean {
  const expected = process.env.OPS_RELEASE_TOKEN?.trim();
  if (!expected) return false;
  const auth = req.headers.get('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return false;
  const provided = auth.slice(7).trim();
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const isCiToken = matchesCiReleaseToken(req);
  let actorUserId: string | null = null;
  let admin;

  if (isCiToken) {
    admin = createAdminClient();
  } else {
    const auth = await requirePlatformAdmin();
    if (auth.error || !auth.ctx || !auth.admin) return auth.error!;
    actorUserId = auth.ctx.userId;
    admin = auth.admin;
  }

  let body: ReleaseBody;
  try {
    body = (await req.json()) as ReleaseBody;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const releaseId = typeof body.releaseId === 'string' ? body.releaseId.trim() : '';
  if (!releaseId) {
    return NextResponse.json({ error: 'release_id_required' }, { status: 400 });
  }

  const { data: release, error: upsertError } = await admin
    .from('fleet_releases')
    .upsert(
      {
        release_id: releaseId,
        web_digest: body.webDigest?.trim() || null,
        release_digest: body.releaseDigest?.trim() || null,
        migrations_head: body.migrationsHead?.trim() || null,
        rollback_compatible_to: body.rollbackCompatibleTo?.trim() || null,
        print_agent_min_version: body.printAgentMinVersion?.trim() || null,
        signed: body.signed !== false,
        notes: body.notes?.trim() || null,
        created_by: actorUserId,
      },
      { onConflict: 'release_id' },
    )
    .select('*')
    .single();

  if (upsertError) {
    return NextResponse.json(
      { error: 'release_upsert_failed', detail: upsertError.message },
      { status: 500 },
    );
  }

  if (actorUserId) {
    await writePlatformAudit(admin, {
      actorUserId,
      action: 'fleet_release.register',
      targetType: 'fleet_release',
      targetId: releaseId,
      metadata: { releaseId, signed: release.signed, source: 'ops_ui' },
    });
  }

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, release }, { status: 201 });
}
