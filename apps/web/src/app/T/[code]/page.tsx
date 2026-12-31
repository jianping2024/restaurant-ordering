import { notFound, redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  buildTableMenuRedirectPath,
  parseTableShortCodeParam,
} from '@/lib/table-short-code';

export const dynamic = 'force-dynamic';

type ShortCodeTableRow = {
  id: string;
  restaurants: { slug: string } | { slug: string }[] | null;
};

function extractRestaurantSlug(restaurants: ShortCodeTableRow['restaurants']): string | null {
  if (!restaurants) return null;
  const record = Array.isArray(restaurants) ? restaurants[0] : restaurants;
  const slug = typeof record?.slug === 'string' ? record.slug.trim() : '';
  return slug || null;
}

export default async function TableShortRedirectPage({
  params,
}: {
  params: { code: string };
}) {
  const code = parseTableShortCodeParam(params.code);
  if (!code) notFound();

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('restaurant_tables')
    .select('id, restaurants!inner(slug)')
    .eq('short_code', code)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error(`table short code read failed: ${error.message}`);
  if (!data) notFound();

  const row = data as unknown as ShortCodeTableRow;
  const slug = extractRestaurantSlug(row.restaurants);
  if (!slug) notFound();

  redirect(buildTableMenuRedirectPath(slug, row.id));
}
