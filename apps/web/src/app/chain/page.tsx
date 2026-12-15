import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ChainBossClient } from './ChainBossClient';

export const dynamic = 'force-dynamic';

export default async function ChainBossPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/auth/login?next=/chain');
  }

  return <ChainBossClient />;
}
