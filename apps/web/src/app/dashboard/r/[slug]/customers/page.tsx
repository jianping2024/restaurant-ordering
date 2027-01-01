import { CustomersManager } from '@/components/dashboard/customers/CustomersManager';
import { requireCustomerPageMode } from '@/lib/customers/staff-context';

export default async function CustomersPage({ params }: { params: { slug: string } }) {
  const mode = await requireCustomerPageMode(params.slug);
  return <CustomersManager eraseOnly={mode === 'erase_only'} />;
}
