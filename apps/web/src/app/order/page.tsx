import { notFound, redirect } from 'next/navigation';
import { parseOnlineTakeawaySource } from '@/lib/online-takeaway/online-takeaway-rules';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface Props {
  searchParams: Promise<{ src?: string }>;
}

/**
 * Short guest online takeaway entry (`/order`) for single-store / on-prem hosts:
 * resolves the sole restaurant and forwards to `/{slug}/order` (preserving `?src=`).
 */
export default async function ShortOrderPage({ searchParams }: Props) {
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

  const parsedSource = parseOnlineTakeawaySource(src);
  const query = parsedSource ? `?src=${encodeURIComponent(parsedSource)}` : '';
  redirect(`/${rows[0].slug}/order${query}`);
}
