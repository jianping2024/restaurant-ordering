'use client';

import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { validateSplitDraft } from '@/lib/bill-split-draft';
import type { BillSplitDraftInput } from '@/lib/bill-split-draft';
import {
  buildByItemAllocationsFromRows,
  buildSplitPersonsFromAllocations,
  withDefaultByItemLineRows,
} from '@/lib/bill-split-by-item';
import {
  billSplitDraftAuthorityKey,
  billSplitHasServerItemShares,
  billSplitLocalDraftOwnerKey,
  clearBillSplitLocalDraft,
  loadBillSplitLocalDraft,
  mayPersistBillSplitLocalDraft,
  resolveBillSplitDraftHydrateAction,
  resolveByItemLocalDraftApplyAction,
  saveBillSplitLocalDraft,
  shouldRestoreBillSplitLocalDraft,
  type BillSplitLocalDraft,
} from '@/lib/bill-split-local-draft';
import {
  isWholeTableSplit,
  resolvePersistedSplitModeForDraft,
  resolveWholeTablePartyIdFromSplit,
} from '@/lib/checkout-split-intent';
import {
  allocationLockedPersonNames,
  buildLockedPersonLineMins,
  commitAllByItemAllocations,
  isCheckoutSplitLocked,
  isStaffCheckoutSplitModeFrozen,
  resolveContinuationSplitShape,
  splitDraftPersonCount,
  staffMayChangeCheckoutSplitMode,
} from '@/lib/checkout-split-continuation';
import {
  allocationLockedEvenPartyIds,
  defaultEvenPersonDrafts,
  ensureEvenPersonDrafts,
  type EvenPersonDraft,
} from '@/lib/even-split-party';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { buildSplitSettlementRows } from '@/lib/checkout-split-settlement';
import { useByItemSplitState } from '@/lib/use-by-item-split-state';
import type { BillSplitOrderLine, ByItemLineSpec } from '@/lib/bill-split-by-item-lines';
import { mintSplitPartyId } from '@/lib/split-party-id';
import type { BillSplit, SplitMode } from '@/types';
import type { UILanguage } from '@/lib/i18n';

/** Sole draft holder seed: plan id when whole_table, else mint once for a new whole-table intent. */
function initialWholeTablePartyId(split: BillSplit | null | undefined): string {
  return resolveWholeTablePartyIdFromSplit(split) ?? mintSplitPartyId();
}

export type SplitPersonSlot = EvenPersonDraft & {
  /** @deprecated Use partyId — kept equal to partyId for local-draft id field. */
  id: string;
};

/** Sole mapper: even drafts → UI slots (id === partyId). */
function slotsFromEvenDrafts(drafts: readonly EvenPersonDraft[]): SplitPersonSlot[] {
  return drafts.map((row) => ({
    id: row.partyId,
    partyId: row.partyId,
    name: row.name,
  }));
}

function initialEvenPersonCount(existingSplit: BillSplit | null, guestName: (n: number) => string): number {
  const shape = resolveContinuationSplitShape(existingSplit, guestName);
  return splitDraftPersonCount(shape?.personCount);
}

function initialSplitPeople(
  existingSplit: BillSplit | null,
  guestName: (n: number) => string,
): SplitPersonSlot[] {
  const shape = resolveContinuationSplitShape(existingSplit, guestName);
  if (shape?.personPartyIds?.length) {
    return slotsFromEvenDrafts(
      ensureEvenPersonDrafts(
        shape.personNames.map((name, index) => ({
          name,
          partyId: shape.personPartyIds?.[index],
        })),
        shape.personCount,
        guestName,
      ),
    );
  }
  return slotsFromEvenDrafts(defaultEvenPersonDrafts(guestName));
}

export function useBillSplitDraft(params: {
  restaurantId: string;
  sessionId: string | null;
  existingSplit: BillSplit | null;
  continuationSplit: BillSplit | null;
  collectedPayments: SessionCollectedPayment[];
  total: number;
  orderLines: BillSplitOrderLine[];
  lineSpecs: ByItemLineSpec[];
  guestName: (n: number) => string;
  submitting: boolean;
  lang: UILanguage;
  /** Bill-level discount % — settlement display obligation is fold-discounted. */
  discountRate?: number;
}) {
  const {
    restaurantId,
    sessionId,
    existingSplit,
    continuationSplit,
    collectedPayments,
    total,
    orderLines,
    lineSpecs,
    guestName,
    submitting,
    lang,
    discountRate: discountRateParam,
  } = params;

  const discountRate =
    discountRateParam ??
    (typeof existingSplit?.discount_rate === 'number' ? existingSplit.discount_rate : 0);

  const splitSeed = continuationSplit ?? existingSplit;

  const [splitMode, setSplitMode] = useState<SplitMode | null>(() =>
    resolvePersistedSplitModeForDraft(existingSplit),
  );
  const [personCount, setPersonCount] = useState(() => {
    if (existingSplit?.split_mode === 'even') {
      return initialEvenPersonCount(splitSeed, guestName);
    }
    return splitDraftPersonCount();
  });
  const [splitPeople, setSplitPeople] = useState<SplitPersonSlot[]>(() =>
    initialSplitPeople(splitSeed, guestName),
  );
  /** Stable whole-table payer id — never remint on amount recompute (even seats pattern). */
  const [wholeTablePartyId, setWholeTablePartyId] = useState(() =>
    initialWholeTablePartyId(
      existingSplit && isWholeTableSplit(existingSplit) ? existingSplit : null,
    ),
  );
  const [storageReady, setStorageReady] = useState(false);

  const [editingSplitNameIndex, setEditingSplitNameIndex] = useState<number | null>(null);
  const [editingSplitNameValue, setEditingSplitNameValue] = useState('');
  /** Which session's local draft was applied into memory — sole gate for persist. */
  const hydratedOwnerKeyRef = useRef<string | null>(null);
  /** Sole applied server-authority fingerprint — change forces reseed (resume continuation). */
  const appliedAuthorityKeyRef = useRef<string | null>(null);
  const loadedLocalDraftRef = useRef<BillSplitLocalDraft | null | undefined>(undefined);
  const byItemLocalAppliedRef = useRef(false);

  const applyServerSeedToMemory = useCallback(() => {
    const seed = continuationSplit ?? existingSplit;
    const mode = resolvePersistedSplitModeForDraft(existingSplit);
    setSplitMode(mode);
    if (existingSplit?.split_mode === 'even') {
      setPersonCount(initialEvenPersonCount(seed, guestName));
    } else {
      setPersonCount(splitDraftPersonCount());
    }
    setSplitPeople(initialSplitPeople(seed, guestName));
    if (existingSplit && isWholeTableSplit(existingSplit)) {
      setWholeTablePartyId(initialWholeTablePartyId(existingSplit));
    } else if (!existingSplit) {
      setWholeTablePartyId(mintSplitPartyId());
    }
    setEditingSplitNameIndex(null);
    setEditingSplitNameValue('');
  }, [continuationSplit, existingSplit, guestName]);

  const applyLocalDraftToMemory = useCallback(
    (draft: BillSplitLocalDraft) => {
      setSplitMode(draft.splitMode);
      if (draft.splitMode === 'even') {
        const count = splitDraftPersonCount(draft.personCount);
        setPersonCount(count);
        setSplitPeople(
          slotsFromEvenDrafts(
            ensureEvenPersonDrafts(
              draft.splitPeople.map((person) => ({
                name: person.name,
                partyId: person.partyId,
              })),
              count,
              guestName,
            ),
          ),
        );
      } else {
        setPersonCount(splitDraftPersonCount(draft.personCount));
        if (draft.splitPeople.length > 0) {
          setSplitPeople(
            slotsFromEvenDrafts(
              ensureEvenPersonDrafts(
                draft.splitPeople.map((person) => ({
                  name: person.name,
                  partyId: person.partyId,
                })),
                Math.max(1, draft.splitPeople.length),
                guestName,
              ),
            ),
          );
        } else {
          setSplitPeople(initialSplitPeople(null, guestName));
        }
      }
      setEditingSplitNameIndex(null);
      setEditingSplitNameValue('');
    },
    [guestName],
  );

  /** Sole server-plan fingerprint for hydrate + staff unpaid draft wipe. */
  const splitAuthorityKey = useMemo(
    () =>
      billSplitDraftAuthorityKey({
        existingSplit,
        collectedPaymentCount: collectedPayments.length,
      }),
    [existingSplit, collectedPayments.length],
  );

  const draftOwnerKey = sessionId
    ? billSplitLocalDraftOwnerKey(restaurantId, sessionId)
    : null;

  useLayoutEffect(() => {
    const canRestore = shouldRestoreBillSplitLocalDraft({
      existingSplit,
      collectedPaymentCount: collectedPayments.length,
    });

    if (sessionId) {
      const ownerKey = billSplitLocalDraftOwnerKey(restaurantId, sessionId);
      if (hydratedOwnerKeyRef.current !== ownerKey) {
        // New open-session: never keep the previous session's roster / authority.
        hydratedOwnerKeyRef.current = ownerKey;
        appliedAuthorityKeyRef.current = null;
        loadedLocalDraftRef.current = undefined;
        byItemLocalAppliedRef.current = false;
      }
    }

    const action = resolveBillSplitDraftHydrateAction({
      sessionId,
      appliedAuthorityKey: appliedAuthorityKeyRef.current,
      authorityKey: splitAuthorityKey,
      canRestore,
    });

    if (action === 'reset_no_session') {
      hydratedOwnerKeyRef.current = null;
      appliedAuthorityKeyRef.current = null;
      loadedLocalDraftRef.current = null;
      byItemLocalAppliedRef.current = false;
      setStorageReady(true);
      return;
    }

    if (action === 'noop') {
      if (!canRestore && sessionId) {
        clearBillSplitLocalDraft(restaurantId, sessionId);
      }
      setStorageReady(true);
      return;
    }

    setStorageReady(false);
    byItemLocalAppliedRef.current = false;

    if (action === 'apply_server') {
      if (sessionId) clearBillSplitLocalDraft(restaurantId, sessionId);
      loadedLocalDraftRef.current = null;
      applyServerSeedToMemory();
    } else {
      // apply_local_or_server
      const draft = sessionId ? loadBillSplitLocalDraft(restaurantId, sessionId) : null;
      loadedLocalDraftRef.current = draft;
      if (draft) {
        applyLocalDraftToMemory(draft);
      } else {
        applyServerSeedToMemory();
      }
    }

    appliedAuthorityKeyRef.current = splitAuthorityKey;
    setStorageReady(true);
  }, [
    restaurantId,
    sessionId,
    existingSplit,
    collectedPayments.length,
    splitAuthorityKey,
    applyServerSeedToMemory,
    applyLocalDraftToMemory,
  ]);

  const {
    byItemAllocations,
    setByItemAllocations,
    parsedByItemAllocations,
    renameByItemConsumer,
    buildPersonsForSubmit,
    recordStaffByItemShareOmit,
    clearStaffByItemShareOmit,
  } = useByItemSplitState({
    splitMode,
    lineSpecs,
    existingSplit: continuationSplit,
    collectedPayments,
    draftOwnerKey,
    authorityKey: splitAuthorityKey,
  });

  useLayoutEffect(() => {
    if (!sessionId || !storageReady || byItemLocalAppliedRef.current) return;

    const draft = loadedLocalDraftRef.current;
    const canRestore = shouldRestoreBillSplitLocalDraft({
      existingSplit,
      collectedPaymentCount: collectedPayments.length,
    });
    const action = resolveByItemLocalDraftApplyAction({
      canRestore,
      hasServerItemShares: billSplitHasServerItemShares(existingSplit),
      hasByItemLocalDraft: draft?.splitMode === 'by_item',
    });

    byItemLocalAppliedRef.current = true;
    // leave_reconcile: staff sole hydrate — never setByItemAllocations({}) here.
    if (action !== 'apply_local' || !draft) return;
    setByItemAllocations(withDefaultByItemLineRows(draft.byItemAllocations, lineSpecs));
  }, [
    sessionId,
    storageReady,
    lineSpecs,
    setByItemAllocations,
    existingSplit,
    collectedPayments.length,
  ]);

  /** Keep even roster length === personCount (sole even people source for compute/submit). */
  useLayoutEffect(() => {
    if (splitMode !== 'even') return;
    const drafts = ensureEvenPersonDrafts(splitPeople, personCount, guestName);
    const same =
      splitPeople.length === drafts.length &&
      splitPeople.every(
        (person, idx) =>
          person.name === drafts[idx]?.name && person.partyId === drafts[idx]?.partyId,
      );
    if (!same) {
      setSplitPeople(slotsFromEvenDrafts(drafts));
    }
  }, [splitMode, personCount, splitPeople, guestName]);

  useEffect(() => {
    if (!storageReady || !sessionId) return;
    if (
      !mayPersistBillSplitLocalDraft({
        hydratedOwnerKey: hydratedOwnerKeyRef.current,
        restaurantId,
        sessionId,
      })
    ) {
      return;
    }
    if (
      !shouldRestoreBillSplitLocalDraft({
        existingSplit,
        collectedPaymentCount: collectedPayments.length,
      })
    ) {
      return;
    }
    const ownerKey = billSplitLocalDraftOwnerKey(restaurantId, sessionId);
    const timer = window.setTimeout(() => {
      // Re-check after debounce — session may have changed while the timer was armed.
      if (
        !mayPersistBillSplitLocalDraft({
          hydratedOwnerKey: hydratedOwnerKeyRef.current,
          restaurantId,
          sessionId,
        })
      ) {
        return;
      }
      if (hydratedOwnerKeyRef.current !== ownerKey) return;
      saveBillSplitLocalDraft(restaurantId, sessionId, {
        splitMode,
        personCount,
        splitPeople,
        byItemAllocations,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    storageReady,
    restaurantId,
    sessionId,
    existingSplit,
    collectedPayments.length,
    splitMode,
    personCount,
    splitPeople,
    byItemAllocations,
  ]);

  const collectedLedgerActive = collectedPayments.length > 0;
  /** Server snapshot at page load — paid floors must not follow client submit state. */
  const lockAnchorSplit = existingSplit;
  const splitLocked = useMemo(
    () => isCheckoutSplitLocked(lockAnchorSplit, collectedLedgerActive),
    [lockAnchorSplit, collectedLedgerActive],
  );
  /** Mode chips: money lock or even/by_item already submitted. */
  const modeChipsLocked = useMemo(
    () =>
      splitLocked || isStaffCheckoutSplitModeFrozen(lockAnchorSplit),
    [splitLocked, lockAnchorSplit],
  );
  const lockedPersonLineMins = useMemo(
    () =>
      splitLocked
        ? buildLockedPersonLineMins(lockAnchorSplit, collectedLedgerActive, collectedPayments)
        : { menu: new Map(), buffet: new Map() },
    [splitLocked, lockAnchorSplit, collectedLedgerActive, collectedPayments],
  );
  const lockedPersonNames = useMemo(
    () => allocationLockedPersonNames(lockAnchorSplit, collectedPayments),
    [lockAnchorSplit, collectedPayments],
  );
  /** Even rename lock — paid seats by party_id (sole; not name). */
  const lockedEvenPartyIds = useMemo(
    () => allocationLockedEvenPartyIds(lockAnchorSplit, collectedPayments),
    [lockAnchorSplit, collectedPayments],
  );

  /** Sole by-item draft roster: ledger `result` order + party_id (same as collect person_index). */
  const byItemLedgerRoster = useMemo(() => {
    const rows = continuationSplit?.result ?? existingSplit?.result ?? [];
    return rows
      .filter((row) => !!row.name.trim())
      .map((row) => ({
        name: row.name,
        partyId: row.party_id?.trim() || undefined,
      }));
  }, [continuationSplit?.result, existingSplit?.result]);

  const byItemPersonOrder = useMemo(
    () => byItemLedgerRoster.map((row) => row.name),
    [byItemLedgerRoster],
  );
  const byItemPersonPartyIds = useMemo(
    () => byItemLedgerRoster.map((row) => row.partyId),
    [byItemLedgerRoster],
  );

  const splitDraftInput = useMemo<BillSplitDraftInput>(
    () => ({
      splitMode,
      total,
      orderLines,
      lineSpecs,
      personCount,
      splitPeople,
      byItemDraftRows: byItemAllocations,
      parsedByItemAllocations,
      lang,
      byItemPersonOrder,
      byItemPersonPartyIds,
      wholeTablePartyId,
    }),
    [
      splitMode,
      total,
      orderLines,
      lineSpecs,
      personCount,
      splitPeople,
      byItemAllocations,
      parsedByItemAllocations,
      lang,
      byItemPersonOrder,
      byItemPersonPartyIds,
      wholeTablePartyId,
    ],
  );

  const { results: computedResults, validation: splitValidation } = useMemo(
    () => validateSplitDraft(splitDraftInput),
    [splitDraftInput],
  );

  const results = computedResults;

  const selectedCouponAmount = billCouponTotal(existingSplit?.coupons);
  const splitDisplayRows = useMemo(
    () =>
      buildSplitSettlementRows(
        results,
        collectedPayments,
        discountRate,
        total,
        splitMode == null || splitMode === 'whole_table' ? selectedCouponAmount : 0,
      ),
    [results, collectedPayments, discountRate, total, splitMode, selectedCouponAmount],
  );

  const syncNameAcrossModes = useCallback((index: number, name: string) => {
    setSplitPeople((prev) =>
      prev.map((person, idx) => (idx === index ? { ...person, name } : person)),
    );
  }, []);

  const handleSplitModeClick = useCallback(
    (mode: SplitMode) => {
      if (submitting || modeChipsLocked) return;
      if (
        !staffMayChangeCheckoutSplitMode({
          existing: lockAnchorSplit,
          nextMode: mode,
          hasCollectedLedger: collectedLedgerActive,
        })
      ) {
        return;
      }
      // Same chip: keep selection (no null toggle that paints 整桌 while DB is even).
      if (splitMode === mode || (mode === 'whole_table' && splitMode == null)) {
        return;
      }
      setSplitMode(mode === 'whole_table' ? null : mode);
      if (mode === 'whole_table') {
        // New whole-table intent — mint once; do not reuse even/by_item seat ids.
        setWholeTablePartyId(
          resolveWholeTablePartyIdFromSplit(lockAnchorSplit) ?? mintSplitPartyId(),
        );
      }
      if (mode === 'even') {
        setPersonCount(
          splitDraftPersonCount(Math.max(personCount, splitPeople.length, 1)),
        );
      }
    },
    [
      submitting,
      modeChipsLocked,
      lockAnchorSplit,
      collectedLedgerActive,
      splitMode,
      personCount,
      splitPeople,
    ],
  );

  const startInlineRename = useCallback(
    (index: number) => {
      const current = splitPeople[index];
      if (!current) return;
      if (splitMode === 'even') {
        if (splitLocked && lockedEvenPartyIds.has(current.partyId)) return;
      } else if (splitLocked && lockedPersonNames.has(current.name.trim().toLowerCase())) {
        return;
      }
      setEditingSplitNameIndex(index);
      setEditingSplitNameValue(current.name);
    },
    [splitPeople, splitMode, splitLocked, lockedEvenPartyIds, lockedPersonNames],
  );

  const commitInlineRename = useCallback(
    (index: number) => {
      const normalized = editingSplitNameValue.trim();
      if (splitMode === 'by_item') {
        const oldName = results[index]?.name;
        if (oldName && normalized) {
          if (splitLocked && lockedPersonNames.has(oldName.trim().toLowerCase())) {
            setEditingSplitNameIndex(null);
            setEditingSplitNameValue('');
            return;
          }
          renameByItemConsumer(oldName, normalized);
        }
      } else {
        const current = splitPeople[index];
        if (
          splitMode === 'even' &&
          current &&
          splitLocked &&
          lockedEvenPartyIds.has(current.partyId)
        ) {
          setEditingSplitNameIndex(null);
          setEditingSplitNameValue('');
          return;
        }
        // Rename keeps partyId — never mint a new seat.
        syncNameAcrossModes(index, normalized || guestName(index + 1));
      }
      setEditingSplitNameIndex(null);
      setEditingSplitNameValue('');
    },
    [
      editingSplitNameValue,
      splitMode,
      results,
      splitPeople,
      splitLocked,
      lockedPersonNames,
      lockedEvenPartyIds,
      renameByItemConsumer,
      syncNameAcrossModes,
      guestName,
    ],
  );

  const decrementPersonCount = useCallback(() => {
    const n = splitDraftPersonCount(personCount - 1);
    setPersonCount(n);
    setSplitPeople((prev) => slotsFromEvenDrafts(ensureEvenPersonDrafts(prev, n, guestName)));
  }, [personCount, guestName]);

  const incrementPersonCount = useCallback(() => {
    const n = splitDraftPersonCount(personCount + 1);
    setPersonCount(n);
    setSplitPeople((prev) => slotsFromEvenDrafts(ensureEvenPersonDrafts(prev, n, guestName)));
  }, [personCount, guestName]);

  const commitByItemDraft = useCallback(() => {
    const committed = commitAllByItemAllocations({
      allocations: byItemAllocations,
      lineSpecs,
      locks: lockedPersonLineMins,
    });
    const parsed = buildByItemAllocationsFromRows(lineSpecs, committed);
    return { committed, parsed };
  }, [byItemAllocations, lineSpecs, lockedPersonLineMins]);

  const buildPersonsForSubmitCommitted = useCallback(() => {
    if (splitMode !== 'by_item') return buildPersonsForSubmit();
    return buildSplitPersonsFromAllocations(commitByItemDraft().parsed);
  }, [splitMode, buildPersonsForSubmit, commitByItemDraft]);

  const resolveSplitDraftInputForSubmit = useCallback((): BillSplitDraftInput => {
    if (splitMode !== 'by_item') return splitDraftInput;
    const committed = commitByItemDraft();
    return {
      ...splitDraftInput,
      byItemDraftRows: committed.committed,
      parsedByItemAllocations: committed.parsed,
    };
  }, [splitMode, splitDraftInput, commitByItemDraft]);

  return {
    splitMode,
    personCount,
    splitPeople,
    splitLocked,
    modeChipsLocked,
    lockedPersonLineMins,
    lockedPersonNames,
    lockedEvenPartyIds,
    splitDraftInput,
    splitValidation,
    results,
    splitDisplayRows,
    byItemAllocations,
    setByItemAllocations,
    renameByItemConsumer,
    recordStaffByItemShareOmit,
    clearStaffByItemShareOmit,
    buildPersonsForSubmit: buildPersonsForSubmitCommitted,
    resolveSplitDraftInputForSubmit,
    handleSplitModeClick,
    editingSplitNameIndex,
    editingSplitNameValue,
    setEditingSplitNameValue,
    startInlineRename,
    commitInlineRename,
    decrementPersonCount,
    incrementPersonCount,
    setEditingSplitNameIndex,
  };
}
