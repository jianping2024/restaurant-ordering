import type { AppendCartLineInput, CartItem, Language } from '@/types';
import { coerceCartQty } from '@/lib/cart-totals';
import {
  geoFailureFromAppendErrorCode,
  type CustomerGeoOrderFailure,
  type CustomerGeoOrderFailureDetail,
  type CustomerGeoOrderResult,
} from '@/lib/customer-geo-order';
import type { GuestOrderGateResult } from '@/lib/customer-menu-order-gate';
import type { SessionStatus } from '@/types';
import { logJsonConsoleEvent } from '@/lib/json-console-log';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import {
  composeCartLineNote,
  type MenuNotePresetCatalog,
} from '@/lib/menu-note-presets';
import {
  composeChoicePickLabels,
  type MenuChoiceCatalog,
} from '@/lib/menu-choice-options';

export type MenuOrderSubmitFlow = 'guest' | 'staff_assisted';

export type AppendOrderFailureCode =
  | 'location_too_far'
  | 'location_required'
  | 'session_billing'
  | 'individual_called'
  | 'buffet_required'
  | 'rate_limited'
  | 'append_in_progress'
  | 'invalid_client_request_id'
  | 'per_person_limit_exceeded'
  | 'limited_item_requires_headcount'
  | 'menu_item_off_time_slot'
  | 'sushi_round_required'
  | 'buffet_changed'
  | 'guest_order_stopped'
  | 'submit_failed';

export type MenuOrderSubmitSuccess = {
  flow: MenuOrderSubmitFlow;
  orderId: string;
  orderUpdatedAt?: string;
  batchId: string;
  enqueueToken: string;
  sessionId?: string;
  clientRequestId: string;
  idempotentReplay: boolean;
};

export type MenuOrderSubmitFailure =
  | { kind: 'gate'; sessionStatus: SessionStatus | null; individualHold?: boolean }
  | {
      kind: 'geo';
      reason: CustomerGeoOrderFailure;
      distanceMeters?: number;
      maxRadiusMeters?: number;
    }
  | {
      kind: 'append';
      code: AppendOrderFailureCode;
      clientRequestId: string;
      stopAt?: string;
      hoursLabel?: string;
    }
  | { kind: 'network'; clientRequestId: string };

export function geoFailureFromMenuOrderSubmitFailure(
  failure: MenuOrderSubmitFailure,
): CustomerGeoOrderFailureDetail | null {
  if (failure.kind === 'geo') {
    return {
      reason: failure.reason,
      ...(failure.distanceMeters != null ? { distanceMeters: failure.distanceMeters } : {}),
      ...(failure.maxRadiusMeters != null ? { maxRadiusMeters: failure.maxRadiusMeters } : {}),
    };
  }
  if (failure.kind === 'append') {
    return geoFailureFromAppendErrorCode(failure.code);
  }
  return null;
}

type AppendApiResponse = {
  error?: string;
  stop_at?: string;
  hours_label?: string;
  order_id?: string;
  order_updated_at?: string;
  batch_id?: string;
  enqueue_token?: string;
  session_id?: string;
  idempotent_replay?: boolean;
};

export type CartNoteComposeContext = {
  catalog: MenuNotePresetCatalog;
  lang: Language;
  /** Active choice dictionary for kitchen-visible choice labels on the main dish note. */
  choiceCatalog?: MenuChoiceCatalog;
};

/** Sole cart→wire note (choice labels + chips + free text). */
export function cartItemWireNote(item: CartItem, ctx: CartNoteComposeContext): string {
  const choiceLabels = ctx.choiceCatalog
    ? composeChoicePickLabels({
        picks: item.choicePicks || {},
        catalog: ctx.choiceCatalog,
        lang: ctx.lang,
      })
    : [];
  const notePart = composeCartLineNote({
    freeText: item.note || '',
    selectedNotePresetIds: item.selectedNotePresetIds || [],
    catalog: ctx.catalog,
    lang: ctx.lang,
  });
  return [...choiceLabels, notePart].filter(Boolean).join(' · ');
}

/** Stable fingerprint so network retries reuse the same client_request_id for one cart. */
export function appendCartFingerprint(cart: CartItem[], ctx: CartNoteComposeContext): string {
  return appendCartLinesFromCart(cart, ctx)
    .map((line) => `${line.menu_item_id}:${line.qty}:${line.note ?? ''}`)
    .join('|');
}

/**
 * Reuse the prior request id when the cart is unchanged (timeout retry);
 * otherwise mint a new intent id.
 */
export function resolveAppendClientRequestId(params: {
  cart: CartItem[];
  noteContext: CartNoteComposeContext;
  previous: { clientRequestId: string; fingerprint: string } | null;
  createId?: () => string;
}): { clientRequestId: string; fingerprint: string; reused: boolean } {
  const fingerprint = appendCartFingerprint(params.cart, params.noteContext);
  if (params.previous && params.previous.fingerprint === fingerprint) {
    return {
      clientRequestId: params.previous.clientRequestId,
      fingerprint,
      reused: true,
    };
  }
  return {
    clientRequestId: (params.createId ?? mintBrowserUuid)(),
    fingerprint,
    reused: false,
  };
}

/**
 * Trusted append lines from local cart: main dish (note includes choice labels) +
 * each topping expanded as its own menu line (qty × main qty).
 */
export function appendCartLinesFromCart(
  cart: CartItem[],
  ctx: CartNoteComposeContext,
): AppendCartLineInput[] {
  const out: AppendCartLineInput[] = [];
  for (const c of cart) {
    const note = cartItemWireNote(c, ctx);
    const mainQty = coerceCartQty(c.qty);
    out.push({
      menu_item_id: c.menuItemId,
      qty: mainQty,
      ...(note ? { note } : {}),
    });
    for (const top of c.toppingPicks ?? []) {
      if (!top.menuItemId || !(top.qty > 0)) continue;
      out.push({
        menu_item_id: top.menuItemId,
        qty: coerceCartQty(top.qty * mainQty),
      });
    }
  }
  return out;
}

export function mapAppendErrorCode(error: string | undefined): AppendOrderFailureCode {
  switch (error) {
    case 'location_too_far':
      return 'location_too_far';
    case 'location_required':
      return 'location_required';
    case 'session_billing':
      return 'session_billing';
    case 'individual_called':
      return 'individual_called';
    case 'buffet_required':
      return 'buffet_required';
    case 'per_person_limit_exceeded':
      return 'per_person_limit_exceeded';
    case 'limited_item_requires_headcount':
      return 'limited_item_requires_headcount';
    case 'menu_item_off_time_slot':
      return 'menu_item_off_time_slot';
    case 'over_limit_price_missing':
      return 'submit_failed';
    case 'rate_limited':
      return 'rate_limited';
    case 'append_in_progress':
      return 'append_in_progress';
    case 'invalid_client_request_id':
      return 'invalid_client_request_id';
    case 'sushi_round_required':
      return 'sushi_round_required';
    case 'buffet_changed':
      return 'buffet_changed';
    case 'guest_order_stopped':
      return 'guest_order_stopped';
    default:
      return 'submit_failed';
  }
}

export function appendFailureNeedsSessionRefresh(code: AppendOrderFailureCode): boolean {
  return code === 'session_billing';
}

/** POST orders/append — persist cart batch; returns signed enqueue token on success. */
export async function postMenuOrderAppend(params: {
  slug: string;
  tableId: string;
  items: AppendCartLineInput[];
  clientRequestId: string;
  latitude?: number;
  longitude?: number;
  waiterFlow: boolean;
  /** Guest phone id — lets the server refuse a phone with a called, unpaid ticket. */
  guestClientId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      orderId: string;
      orderUpdatedAt?: string;
      batchId: string;
      enqueueToken: string;
      sessionId?: string;
      idempotentReplay: boolean;
    }
  | {
      ok: false;
      code: AppendOrderFailureCode;
      stopAt?: string;
      hoursLabel?: string;
    }
> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = await fetchFn(`/api/restaurants/${params.slug}/orders/append`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      table_id: params.tableId,
      items: params.items,
      client_request_id: params.clientRequestId,
      latitude: params.latitude,
      longitude: params.longitude,
      waiter_flow: params.waiterFlow,
      ...(!params.waiterFlow && params.guestClientId
        ? { guest_client_id: params.guestClientId }
        : {}),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as AppendApiResponse;
  if (!res.ok) {
    const code = mapAppendErrorCode(data.error);
    return {
      ok: false,
      code,
      ...(code === 'guest_order_stopped'
        ? {
            stopAt: typeof data.stop_at === 'string' ? data.stop_at : undefined,
            hoursLabel: typeof data.hours_label === 'string' ? data.hours_label : undefined,
          }
        : {}),
    };
  }

  const orderId = data.order_id;
  const batchId = data.batch_id;
  const enqueueToken = data.enqueue_token;
  if (!orderId || !batchId || !enqueueToken) {
    return { ok: false, code: 'submit_failed' };
  }

  return {
    ok: true,
    orderId,
    orderUpdatedAt: typeof data.order_updated_at === 'string' ? data.order_updated_at : undefined,
    batchId,
    enqueueToken,
    sessionId: data.session_id,
    idempotentReplay: data.idempotent_replay === true,
  };
}

/**
 * Menu order submit pipeline: gate → geo (guest) → append.
 * Post-submit UI and side effects stay in the caller / outcome helpers.
 */
export async function executeMenuOrderSubmit(params: {
  flow: MenuOrderSubmitFlow;
  cart: CartItem[];
  noteContext: CartNoteComposeContext;
  slug: string;
  tableId: string;
  waiterFlow: boolean;
  clientRequestId: string;
  guestClientId?: string | null;
  ensureGate: () => Promise<GuestOrderGateResult>;
  resolveGeo: () => Promise<CustomerGeoOrderResult>;
  fetchImpl?: typeof fetch;
}): Promise<MenuOrderSubmitSuccess | MenuOrderSubmitFailure> {
  const { clientRequestId } = params;

  const gate = await params.ensureGate();
  if (!gate.canPlace) {
    return {
      kind: 'gate',
      sessionStatus: gate.sessionStatus,
      ...(gate.individualHold ? { individualHold: true } : {}),
    };
  }

  const geo = await params.resolveGeo();
  if (!geo.ok) {
    return {
      kind: 'geo',
      reason: geo.reason,
      ...(geo.distanceMeters != null ? { distanceMeters: geo.distanceMeters } : {}),
      ...(geo.maxRadiusMeters != null ? { maxRadiusMeters: geo.maxRadiusMeters } : {}),
    };
  }

  const lineCount = params.cart.length;
  logJsonConsoleEvent('order_append', 'client_submit_start', {
    client_request_id: clientRequestId,
    table_id: params.tableId,
    slug: params.slug,
    waiter_flow: params.waiterFlow,
    line_count: lineCount,
  });

  try {
    const append = await postMenuOrderAppend({
      slug: params.slug,
      tableId: params.tableId,
      items: appendCartLinesFromCart(params.cart, params.noteContext),
      clientRequestId,
      latitude: geo.latitude,
      longitude: geo.longitude,
      waiterFlow: params.waiterFlow,
      guestClientId: params.guestClientId,
      fetchImpl: params.fetchImpl,
    });
    if (!append.ok) {
      logJsonConsoleEvent('order_append', 'client_submit_failed', {
        client_request_id: clientRequestId,
        table_id: params.tableId,
        slug: params.slug,
        waiter_flow: params.waiterFlow,
        error: append.code,
      });
      return {
        kind: 'append',
        code: append.code,
        clientRequestId,
        ...(append.stopAt ? { stopAt: append.stopAt } : {}),
        ...(append.hoursLabel ? { hoursLabel: append.hoursLabel } : {}),
      };
    }

    logJsonConsoleEvent('order_append', 'client_submit_ok', {
      client_request_id: clientRequestId,
      table_id: params.tableId,
      slug: params.slug,
      order_id: append.orderId,
      batch_id: append.batchId,
      session_id: append.sessionId,
      waiter_flow: params.waiterFlow,
      idempotent_replay: append.idempotentReplay,
      line_count: lineCount,
    });

    return {
      flow: params.flow,
      orderId: append.orderId,
      ...(append.orderUpdatedAt !== undefined ? { orderUpdatedAt: append.orderUpdatedAt } : {}),
      batchId: append.batchId,
      enqueueToken: append.enqueueToken,
      sessionId: append.sessionId,
      clientRequestId,
      idempotentReplay: append.idempotentReplay,
    };
  } catch {
    logJsonConsoleEvent('order_append', 'client_submit_network', {
      client_request_id: clientRequestId,
      table_id: params.tableId,
      slug: params.slug,
      waiter_flow: params.waiterFlow,
    });
    return { kind: 'network', clientRequestId };
  }
}

export type MenuOrderSubmitFailureMessages = {
  individualCalledHint: string;
  buffetChangedRetry: string;
  billDisabledHint: string;
  buffetRequired: string;
  submitRateLimited: string;
  submitFailed: string;
  sushiRoundRequired?: string;
  limitErrorMessage: (
    code: 'per_person_limit_exceeded' | 'limited_item_requires_headcount' | 'menu_item_off_time_slot',
  ) => string;
};

/** Sole routing of menu order submit failures (gate, geo, append error codes, network). */
export async function handleMenuOrderSubmitFailure(params: {
  failure: MenuOrderSubmitFailure;
  messages: MenuOrderSubmitFailureMessages;
  gateHint: (sessionStatus: SessionStatus | null, individualHold?: boolean) => string;
  markIndividualHold: () => void;
  refreshSessionContext: () => Promise<unknown>;
  onToast: (message: string, tone: 'info' | 'error') => void;
  onGeoFailure: (detail: CustomerGeoOrderFailureDetail) => void;
  onOrderStopped: (notice: { stopAt: string; hoursLabel: string }) => void;
  clearWarmGeoSnapshot: () => void;
}): Promise<void> {
  const { failure, messages } = params;
  if (failure.kind === 'gate') {
    params.onToast(params.gateHint(failure.sessionStatus, failure.individualHold), 'info');
    return;
  }
  const geoFailure = geoFailureFromMenuOrderSubmitFailure(failure);
  if (geoFailure) {
    if (failure.kind === 'append') {
      params.clearWarmGeoSnapshot();
    }
    params.onGeoFailure(geoFailure);
    return;
  }
  if (failure.kind === 'append') {
    if (failure.code === 'individual_called') {
      params.markIndividualHold();
      params.onToast(messages.individualCalledHint, 'info');
      return;
    }
    if (failure.code === 'guest_order_stopped') {
      params.onOrderStopped({
        stopAt: failure.stopAt ?? '—',
        hoursLabel: failure.hoursLabel ?? '',
      });
      return;
    }
    if (failure.code === 'buffet_changed') {
      // Table switched buffet meanwhile: re-read session → catalog + cart reprice.
      await params.refreshSessionContext();
      params.onToast(messages.buffetChangedRetry, 'info');
      return;
    }
    if (appendFailureNeedsSessionRefresh(failure.code)) {
      await params.refreshSessionContext();
      params.onToast(messages.billDisabledHint, 'info');
      return;
    }
    if (failure.code === 'buffet_required') {
      params.onToast(messages.buffetRequired, 'info');
    } else if (
      failure.code === 'per_person_limit_exceeded' ||
      failure.code === 'limited_item_requires_headcount' ||
      failure.code === 'menu_item_off_time_slot'
    ) {
      params.onToast(messages.limitErrorMessage(failure.code), 'info');
    } else if (failure.code === 'rate_limited') {
      params.onToast(messages.submitRateLimited, 'error');
    } else if (failure.code === 'sushi_round_required' && messages.sushiRoundRequired) {
      params.onToast(messages.sushiRoundRequired, 'info');
    } else {
      params.onToast(messages.submitFailed, 'error');
    }
    return;
  }
  params.onToast(messages.submitFailed, 'error');
}
