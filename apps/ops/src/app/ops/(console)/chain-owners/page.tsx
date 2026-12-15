import { redirect } from 'next/navigation';
import { getPlatformAdmin } from '@/lib/platform-auth';
import { ChainOwnersClient } from './ChainOwnersClient';

export const dynamic = 'force-dynamic';

export default async function ChainOwnersPage() {
  const admin = await getPlatformAdmin();
  if (!admin) {
    redirect('/ops/login');
  }
  if (admin.account.role !== 'admin') {
    redirect('/ops');
  }

  return <ChainOwnersClient />;
}
