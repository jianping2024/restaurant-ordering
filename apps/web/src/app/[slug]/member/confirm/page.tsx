import { MemberConfirmPage } from '@/components/member/MemberConfirmPage';
import { memberPageMetadata, renderMemberPage } from '@/lib/customers/member-page';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
}

/** Target of the e-mail link. The token stays in the URL fragment, so the server never sees it here. */
export default async function Page({ params }: Props) {
  return renderMemberPage((await params).slug, (store) => <MemberConfirmPage {...store} />);
}

export async function generateMetadata({ params }: Props) {
  return memberPageMetadata((await params).slug);
}
