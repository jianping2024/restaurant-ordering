import 'server-only';

import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { auditOperatorRole } from '@/lib/audit/resolve-actor';
import { ACTIVE_BILL_SPLIT_STATUSES } from '@/lib/checkout-active-bill-split';
import { authorizeCheckoutConfirmPayment } from '@/lib/checkout-confirm-payment-auth';
import { checkoutFailure } from '@/lib/checkout-error-codes';
import { checkoutErrorResponse } from '@/lib/checkout-error-response';
import {
  attachBillCoupons,
  changeBillCoupons,
  checkCouponsFitBill,
} from '@/lib/coupons/bill-coupons-server';
import { identifyCustomerForStaff } from '@/lib/customers/identify-request';
import { parseIdentifyInput } from '@/lib/customers/member-rules';
import { asRecord } from '@/lib/customers/member-rules';
import { loadCustomerSessionOrders } from '@/lib/customer-session-context';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';
import type { StaffHandler } from '@/lib/store-staff-context';

type Failure = { ok: false; status: number; error: string; message?: string };
type Scope = {
  admin: SupabaseClient;
  restaurantId: string;
  billSplitId: string;
  handler: StaffHandler;
};

/**
 * Who pays with coupons: a card or code shown now, or a member whose coupon is already on this bill.
 * A phone number names a member but never spends their coupons.
 */
export type CouponOwnerInput = { shown: unknown } | { customerId: string };
type CouponOwner = { id: string; name: string | null };

/** Gate of the two till coupon APIs: who collects payments also handles the coupons on the bill. */
export async function requireCheckoutCouponApi(
  req: Request,
  slug: string,
): Promise<(Scope & { body: Record<string, unknown> }) | NextResponse> {
  const body = asRecord(await req.json().catch(() => null));
  const billSplitId = parseUuid(body.bill_split_id);
  if (!billSplitId) return checkoutErrorResponse('missing_bill_split_id');
  const auth = await authorizeCheckoutConfirmPayment(slug, req);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { userId, displayName } = auth.actor;
  return {
    admin: auth.admin,
    restaurantId: auth.restaurantId,
    billSplitId,
    handler: { userId, displayName, role: auditOperatorRole(auth.actor) },
    body,
  };
}

/** `shown` = scanned card or typed code; `customer_id` = a member already on this bill. */
export function parseCouponOwner(body: Record<string, unknown>): CouponOwnerInput | null {
  if (typeof body.shown === 'string') return { shown: body.shown };
  const customerId = parseUuid(body.customer_id);
  return customerId ? { customerId } : null;
}

async function loadBill({ admin, restaurantId, billSplitId }: Scope) {
  const { data } = await admin
    .from('bill_splits')
    .select('id, restaurant_id, session_id')
    .eq('id', billSplitId)
    .eq('restaurant_id', restaurantId)
    .in('status', [...ACTIVE_BILL_SPLIT_STATUSES])
    .maybeSingle();
  if (!data?.session_id) return null;
  const orders = await loadCustomerSessionOrders({
    admin,
    restaurantId,
    sessionId: data.session_id as string,
  });
  const [split] = await attachBillCoupons(
    admin,
    [data as { id: string; restaurant_id: string; session_id: string }],
    { orders },
  );
  return { orders, coupons: split?.coupons ?? [] };
}

export async function resolveCouponOwner(
  scope: Scope,
  owner: CouponOwnerInput,
): Promise<{ ok: true; customer: CouponOwner } | Failure> {
  if ('customerId' in owner) {
    const bound = (await loadBill(scope))?.coupons.find(
      (coupon) => coupon.customer_id === owner.customerId,
    );
    return bound
      ? { ok: true, customer: { id: owner.customerId, name: bound.customer_name } }
      : checkoutFailure('coupon_requires_card_or_code');
  }
  // A phone number is no proof of being the member: refused before anybody is looked up.
  if (parseIdentifyInput(owner.shown)?.method === 'phone') {
    return checkoutFailure('coupon_requires_card_or_code');
  }
  const found = await identifyCustomerForStaff(
    scope.admin,
    scope.restaurantId,
    scope.handler.userId,
    owner.shown,
  );
  if (!found.ok) return found;
  const { customer } = found;
  if (customer.enrollment_status !== 'member' || customer.status !== 'active') {
    return checkoutFailure('member_not_active');
  }
  return { ok: true, customer: { id: customer.id, name: customer.name } };
}

/** Staff add, swap or remove coupons on a called bill. */
export async function changeCheckoutCoupons(
  scope: Scope,
  change: {
    addIds: string[];
    removeIds: string[];
    owner: CouponOwnerInput | null;
    replaceDiscount: boolean;
  },
): Promise<{ ok: true } | Failure> {
  const { addIds, removeIds } = change;
  let customerId: string | null = null;
  if (addIds.length > 0) {
    if (!change.owner) return checkoutFailure('coupon_requires_card_or_code');
    const owner = await resolveCouponOwner(scope, change.owner);
    if (!owner.ok) return owner;
    customerId = owner.customer.id;
    const bill = await loadBill(scope);
    if (!bill) return checkoutFailure('bill_split_not_found');
    const fit = await checkCouponsFitBill(scope.admin, {
      restaurantId: scope.restaurantId,
      orders: bill.orders,
      kept: bill.coupons.filter(
        ({ coupon_id }) => !removeIds.includes(coupon_id) && !addIds.includes(coupon_id),
      ),
      addIds,
    });
    if (!fit.ok) return fit;
  }
  return changeBillCoupons(scope.admin, {
    restaurantId: scope.restaurantId,
    billSplitId: scope.billSplitId,
    addIds,
    removeIds,
    customerId,
    replaceDiscount: change.replaceDiscount,
    handler: scope.handler,
  });
}
