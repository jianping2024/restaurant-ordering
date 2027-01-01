import { checkoutIntentFromDraftSplitMode } from '@/lib/checkout-split-intent';
import type { SplitMode, SplitPerson, SplitResult } from '@/types';

export async function requestCheckoutRequest(params: {
  slug: string;
  tableId: string;
  splitMode: SplitMode | null;
  persons: SplitPerson[];
  result: SplitResult[];
  allowPartialByItem?: boolean;
  /** Staff collect write only — see `submitCheckoutRequestForTable` `allowCutChange`. */
  allowCutChange?: boolean;
  /** Guest phone id — individual-checkout sessions bind the called tickets to it. */
  guestClientId?: string | null;
  /** Guest whole-table call: coupons of the member on this phone, saved together with the call. */
  couponIds?: string[];
}): Promise<
  | { ok: true; bill_split_id: string; session_id: string; result: SplitResult[] }
  | { ok: false; error: string; lineKeys?: string[]; names?: string[] }
> {
  const {
    slug,
    tableId,
    splitMode,
    persons,
    result,
    allowPartialByItem,
    allowCutChange,
    guestClientId,
    couponIds,
  } = params;
  try {
    const res = await fetch(
      `/api/restaurants/${encodeURIComponent(slug)}/checkout/request`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table_id: tableId,
          split_mode: checkoutIntentFromDraftSplitMode(splitMode),
          persons,
          result,
          ...(allowPartialByItem ? { allow_partial_by_item: true } : {}),
          ...(allowCutChange ? { allow_cut_change: true } : {}),
          ...(guestClientId ? { guest_client_id: guestClientId } : {}),
          ...(couponIds?.length ? { coupon_ids: couponIds } : {}),
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      bill_split_id?: string;
      session_id?: string;
      error?: string;
      result?: SplitResult[];
      line_keys?: string[];
      names?: string[];
    };
    if (!res.ok || !data.bill_split_id || !data.session_id) {
      return {
        ok: false,
        error: data.error || 'checkout_request_failed',
        ...(data.line_keys ? { lineKeys: data.line_keys } : {}),
        ...(data.names ? { names: data.names } : {}),
      };
    }
    return {
      ok: true,
      bill_split_id: data.bill_split_id,
      session_id: data.session_id,
      result: (data.result || result) as SplitResult[],
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}
