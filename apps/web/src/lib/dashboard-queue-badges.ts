export type DashboardQueueBadgeItem = {
  id: string;
  createdAt: string;
};

export type DashboardQueueBadgesResponse = {
  checkoutPendingCount: number | null;
  reservationNew: DashboardQueueBadgeItem[] | null;
  onlineTakeawayPending: DashboardQueueBadgeItem[] | null;
  serverNow: string;
};

export type BadgeArrivalState = {
  baselineServerNowMs: number | null;
  seenIds: Set<string>;
  lastActiveIds: Set<string>;
};

export function createEmptyBadgeArrivalState(): BadgeArrivalState {
  return {
    baselineServerNowMs: null,
    seenIds: new Set(),
    lastActiveIds: new Set(),
  };
}

export type BadgeArrivalEvaluation = {
  hasNewArrival: boolean;
  listChanged: boolean;
};

/**
 * Evaluates a fresh badge list against prior session state:
 * - First successful load sets `baselineServerNowMs` and marks current items as seen (never rings).
 * - Subsequent loads ring only when an item has an unseen `id` AND `createdAt > baselineServerNowMs`.
 * - Seen IDs are never evicted when items leave the pending list.
 * - `listChanged` reports whether the active ID set changed (so detail views catch up after focus/online).
 */
export function evaluateBadgeChannelArrival(
  state: BadgeArrivalState,
  items: readonly DashboardQueueBadgeItem[],
  serverNowIso: string,
): BadgeArrivalEvaluation {
  const nextActiveIds = new Set(items.map((item) => item.id));

  if (state.baselineServerNowMs === null) {
    const parsedNow = Date.parse(serverNowIso);
    state.baselineServerNowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
    for (const item of items) {
      state.seenIds.add(item.id);
    }
    state.lastActiveIds = nextActiveIds;
    return { hasNewArrival: false, listChanged: false };
  }

  let hasNewArrival = false;
  for (const item of items) {
    if (state.seenIds.has(item.id)) continue;
    const createdMs = Date.parse(item.createdAt);
    if (Number.isFinite(createdMs) && createdMs > state.baselineServerNowMs) {
      hasNewArrival = true;
    }
    state.seenIds.add(item.id);
  }

  let listChanged = nextActiveIds.size !== state.lastActiveIds.size;
  if (!listChanged) {
    for (const id of Array.from(nextActiveIds)) {
      if (!state.lastActiveIds.has(id)) {
        listChanged = true;
        break;
      }
    }
  }
  state.lastActiveIds = nextActiveIds;

  return { hasNewArrival, listChanged };
}
