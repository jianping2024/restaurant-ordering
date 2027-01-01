import { MemberPage } from '@/components/member/MemberPage';
import { memberPageMetadata, renderMemberPage } from '@/lib/customers/member-page';
import { parseReservationSource } from '@/lib/reservations/reservation-rules';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ src?: string }>;
}

/** Guest membership card: reached from the menu, takeaway, booking and checkout pages. */
export default async function Page({ params, searchParams }: Props) {
  const source = parseReservationSource((await searchParams).src);
  return renderMemberPage((await params).slug, (store) => <MemberPage {...store} source={source} />);
}

export async function generateMetadata({ params }: Props) {
  return memberPageMetadata((await params).slug);
}
