import { notFound } from 'next/navigation';
import { CouponsManager } from '@/components/dashboard/coupons/CouponsManager';
import { requireCustomerPageMode } from '@/lib/customers/staff-context';

export default async function CouponsPage({ params }: { params: { slug: string } }) {
  if ((await requireCustomerPageMode(params.slug)) !== 'full') notFound();
  return <CouponsManager />;
}
