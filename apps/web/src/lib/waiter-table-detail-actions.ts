import type { FloorBoardCapabilities } from '@/lib/floor-board-capabilities';

/**
 * Buffet package fact for the live session:
 * - `locked` — an order line carries the session's buffet package
 * - `pending` — open session, authoritative lines not loaded yet
 * - `none` — no open session, or open session whose loaded lines carry no package
 *   (e.g. à-la-carte dine-in session)
 */
export type WaiterSessionBuffetState = 'locked' | 'pending' | 'none';

/**
 * Buffet panel slot: `shown` (open-table picker, locked package headcount, or a takeaway
 * session — same panel as dine-in from the first paint, headcount frozen at 0),
 * `pending` (dine-in open session waiting for its package — skeleton, never unlocked multi-pick),
 * `hidden` (no buffet config / demo / checkout / dine-in session without a package).
 */
export type WaiterBuffetPanelState = 'shown' | 'pending' | 'hidden';

/** Which table-detail controls are available for the current session context. */
export type WaiterTableDetailActionFlags = {
  /** Buffet open / guest-count panel (production only, not during checkout). */
  buffetPanel: WaiterBuffetPanelState;
  /**
   * Takeaway desk / takeaway session: show headcount UI but steppers frozen;
   * open uses open-takeaway; no buffet autosave.
   */
  buffetHeadcountLocked: boolean;
  /** Occupied-table toolbar: continue ordering, transfer, merge, etc. */
  showOccupiedToolbar: boolean;
  /** Capability-gated transfer button. */
  showTransfer: boolean;
  /** Capability-gated merge button. */
  showMerge: boolean;
  /**
   * Desk roles (tables.checkout_close) may 呼叫结账 → dashboard checkout.
   * Hidden when quick_table_close is on (then showCheckoutClose instead).
   */
  showCallCheckout: boolean;
  /**
   * Desk roles (tables.checkout_close) may 关台结账 (settled close).
   * Only when feature quick_table_close is on.
   */
  showCheckoutClose: boolean;
  /** Unpaid / force 关台 (tables.force_close); stays available during checkout lock. */
  showForceClose: boolean;
};

/** Session-context flags for table detail — all toolbar gates from floor caps here. */
export function resolveWaiterTableDetailActions(input: {
  caps: Pick<
    FloorBoardCapabilities,
    'canCallCheckout' | 'canTransfer' | 'canMerge' | 'canForceClose' | 'canOpenTableSession'
  >;
  isDemo: boolean;
  isCheckoutPending: boolean;
  hasOpenSession: boolean;
  hasActiveBuffets: boolean;
  /** Sole buffet-package fact for the open session (ignored when no session). */
  sessionBuffet: WaiterSessionBuffetState;
  /** Feature quick_table_close — mutual with call-checkout button. */
  quickTableClose?: boolean;
  /**
   * True when this desk opens as takeaway (group + flag) or the live session
   * is already stamped takeaway — sole UI lock for buffet headcount.
   */
  takeawayHeadcountLock?: boolean;
}): WaiterTableDetailActionFlags {
  const {
    caps,
    isDemo,
    isCheckoutPending,
    hasOpenSession,
    hasActiveBuffets,
    sessionBuffet,
    quickTableClose = false,
    takeawayHeadcountLock = false,
  } = input;
  const openAndEditable = hasOpenSession && !isCheckoutPending;
  const mayDeskCheckout = caps.canCallCheckout && openAndEditable;
  const buffetPanel = resolveBuffetPanel({
    eligible: hasActiveBuffets && !isDemo && !isCheckoutPending && caps.canOpenTableSession,
    hasOpenSession,
    sessionBuffet,
    takeaway: takeawayHeadcountLock,
  });

  return {
    buffetPanel,
    buffetHeadcountLocked: buffetPanel === 'shown' && takeawayHeadcountLock,
    showOccupiedToolbar: hasOpenSession,
    showTransfer: caps.canTransfer && openAndEditable,
    showMerge: caps.canMerge && openAndEditable,
    showCallCheckout: mayDeskCheckout && !quickTableClose,
    showCheckoutClose: mayDeskCheckout && quickTableClose,
    showForceClose: caps.canForceClose && hasOpenSession,
  };
}

function resolveBuffetPanel(input: {
  eligible: boolean;
  hasOpenSession: boolean;
  sessionBuffet: WaiterSessionBuffetState;
  /** Takeaway never carries a package; its panel is known from session meta, not lines. */
  takeaway: boolean;
}): WaiterBuffetPanelState {
  if (!input.eligible) return 'hidden';
  if (!input.hasOpenSession || input.takeaway) return 'shown';
  if (input.sessionBuffet === 'locked') return 'shown';
  if (input.sessionBuffet === 'pending') return 'pending';
  return 'hidden';
}
