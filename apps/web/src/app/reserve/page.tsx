import { notFound, redirect } from 'next/navigation';
import { parseReservationSource } from '@/lib/reservations/reservation-rules';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface Props {
  searchParams: Promise<{ src?: string }>;
}

/**
 * Short guest reservation entry (`/reserve`) for single-store / on-prem hosts:
 * resolves the sole restaurant and forwards to `/{slug}/reserve` (preserving `?src=`).
 */
export default async function ShortReservePage({ searchParams }: Props) {
  const { src } = await searchParams;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    notFound();
  }

  const { data: rows } = await admin
    .from('restaurants')
    .select('slug')
    .order('created_at', { ascending: true })
    .limit(2);

  if (!rows || rows.length !== 1 || !rows[0]?.slug) {
    notFound();
  }

  const parsedSource = parseReservationSource(src);
  const query = parsedSource ? `?src=${encodeURIComponent(parsedSource)}` : '';
  redirect(`/${rows[0].slug}/reserve${query}`);
}
