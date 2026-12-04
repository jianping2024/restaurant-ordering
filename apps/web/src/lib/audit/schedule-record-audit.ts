import { waitUntil } from '@vercel/functions';
import type { SupabaseClient } from '@supabase/supabase-js';
import { recordAudit } from '@/lib/audit/audit.service';
import { loadStaffAuditActor } from '@/lib/audit/resolve-actor';
import type { AuditEventKey, RecordAuditInput } from '@/lib/audit/types';

function runBackgroundAudit(
  task: () => Promise<void>,
  failMessage: string,
  meta: { eventKey: AuditEventKey; restaurantId: string },
): void {
  const promise = task().catch((err) => {
    console.error(failMessage, {
      ...meta,
      message: err instanceof Error ? err.message : String(err),
    });
  });
  waitUntil(promise);
}

/**
 * Sole non-blocking write path for staff operation logs.
 * Never awaits on the critical path — fail-open; uses `waitUntil` on Vercel.
 */
export function scheduleRecordAudit<TContext>(
  admin: SupabaseClient,
  eventKey: AuditEventKey,
  input: RecordAuditInput<TContext>,
): void {
  runBackgroundAudit(
    async () => {
      const result = await recordAudit(admin, eventKey, input);
      if (result.warnings.length > 0) {
        console.error('[audit] schedule warnings', {
          eventKey,
          restaurantId: input.restaurantId,
          warnings: result.warnings,
        });
      }
    },
    '[audit] schedule failed',
    { eventKey, restaurantId: input.restaurantId },
  );
}

/** Resolve actor then write — still never awaited on the request critical path. */
export function scheduleStaffRecordAudit<TContext>(
  admin: SupabaseClient,
  eventKey: AuditEventKey,
  params: {
    restaurantId: string;
    userId: string;
    role: string;
    fallbackEmail?: string | null;
    context: TContext;
    reason?: string | null;
    reasonDetail?: string | null;
  },
): void {
  runBackgroundAudit(
    async () => {
      const actor = await loadStaffAuditActor(admin, {
        restaurantId: params.restaurantId,
        userId: params.userId,
        role: params.role,
        fallbackEmail: params.fallbackEmail,
      });
      const result = await recordAudit(admin, eventKey, {
        restaurantId: params.restaurantId,
        actor,
        context: params.context,
        reason: params.reason,
        reasonDetail: params.reasonDetail,
      });
      if (result.warnings.length > 0) {
        console.error('[audit] schedule warnings', {
          eventKey,
          restaurantId: params.restaurantId,
          warnings: result.warnings,
        });
      }
    },
    '[audit] schedule staff actor failed',
    { eventKey, restaurantId: params.restaurantId },
  );
}
