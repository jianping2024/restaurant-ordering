import { notFound } from 'next/navigation';
import { CustomerDetailView } from '@/components/dashboard/customers/CustomerDetailView';
import { requireCustomerPageMode } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';

export default async function CustomerPage({ params }: { params: { slug: string; id: string } }) {
  const mode = await requireCustomerPageMode(params.slug);
  if (mode !== 'full' || !isUuid(params.id)) notFound();
  return <CustomerDetailView customerId={params.id} />;
}
