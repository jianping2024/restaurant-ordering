'use client';

import { useCallback, useMemo, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { upsertCartLineByConfig } from '@/lib/customer-cart-lines';
import { bumpCartAddFeedbackKeyIfIncreased } from '@/lib/customer-cart-add-feedback';
import { resolveDetailBrowseItems } from '@/lib/customer-menu-item-detail-browse';
import {
  guestOrderingActionHint,
  type GuestOrderGateResult,
} from '@/lib/customer-menu-order-gate';
import type { TablePriced } from '@/lib/instore-takeaway';
import type { MenuChoiceCatalog } from '@/lib/menu-choice-options';
import {
  configuredDishDraftWarn,
  dishNeedsOrderConfig,
} from '@/lib/menu-dish-order-config';
import { sushiLimitHintParts } from '@/lib/sushi-buffet-limits';
import type { BuffetServiceMode, CartItem, Language, MenuItem } from '@/types';

export type DraftToppingPick = { menuItemId: string; qty: number };

/** Sole update helper for draft topping selections in the dish detail sheet. */
export function applyDraftToppingQty(
  prev: DraftToppingPick[],
  menuItemId: string,
  qty: number,
): DraftToppingPick[] {
  const next = prev.filter((p) => p.menuItemId !== menuItemId);
  if (qty > 0) next.push({ menuItemId, qty });
  return next;
}

/** Sole formatted sushi per-person limit hint string for a dish detail sheet. */
export function formatSushiDetailLimitHint(
  buffetServiceMode: BuffetServiceMode | null | undefined,
  item: MenuItem | null,
  template: string,
): string | null {
  if (!item) return null;
  const hintParts = sushiLimitHintParts(buffetServiceMode, item);
  if (!hintParts) return null;
  return template
    .replace('{perPerson}', String(hintParts.perPerson))
    .replace('{price}', hintParts.overLimitPrice.toFixed(2));
}

export type ConfiguredDetailAddOutcome =
  | { status: 'ignored' }
  | { status: 'blocked'; message: string }
  | { status: 'invalid'; warn: string }
  | { status: 'rejected_by_guard' }
  | { status: 'committed'; prev: CartItem[]; next: CartItem[] };

/** Sole decision flow for adding a configured dish from the detail sheet to the cart. */
export async function executeConfiguredDetailAdd(params: {
  detailItem: TablePriced<MenuItem> | null;
  detailNeedsConfig: boolean;
  lang: Language;
  choiceCatalog: MenuChoiceCatalog;
  choicePicks: Record<string, string>;
  toppingPicks: DraftToppingPick[];
  note: string;
  selectedNotePresetIds: string[];
  menuItems: TablePriced<MenuItem>[];
  currentCart: CartItem[];
  ensureGate: () => Promise<GuestOrderGateResult>;
  canCommitCart?: (item: TablePriced<MenuItem>, nextCart: CartItem[]) => boolean;
}): Promise<ConfiguredDetailAddOutcome> {
  if (!params.detailItem || !params.detailNeedsConfig) {
    return { status: 'ignored' };
  }
  const gate = await params.ensureGate();
  if (!gate.canPlace) {
    return {
      status: 'blocked',
      message: guestOrderingActionHint(params.lang, gate.sessionStatus, gate.individualHold),
    };
  }
  const warn = configuredDishDraftWarn({
    lang: params.lang,
    choiceBindings: params.detailItem.choice_bindings,
    choiceCatalog: params.choiceCatalog,
    choicePicks: params.choicePicks,
    toppingBinding: params.detailItem.topping_binding,
    toppingPicks: params.toppingPicks,
  });
  if (warn) {
    return { status: 'invalid', warn };
  }
  const next = upsertCartLineByConfig(
    params.currentCart,
    params.detailItem,
    {
      choicePicks: params.choicePicks,
      toppingPicks: params.toppingPicks,
      note: params.note,
      selectedNotePresetIds: params.selectedNotePresetIds,
    },
    1,
    params.menuItems,
  );
  if (params.canCommitCart && !params.canCommitCart(params.detailItem, next)) {
    return { status: 'rejected_by_guard' };
  }
  return { status: 'committed', prev: params.currentCart, next };
}

/** Shared dish detail sheet draft state and configured add flow for classic & sushi menus. */
export function useCustomerDishDetailDraft(params: {
  lang: Language;
  menuItems: TablePriced<MenuItem>[];
  resolveDetailItem: (itemId: string) => TablePriced<MenuItem> | null;
  currentItems: MenuItem[];
  recommendedItems: MenuItem[];
  servedItems: MenuItem[];
  choiceCatalog: MenuChoiceCatalog;
  buffetServiceMode: BuffetServiceMode | null | undefined;
  sushiLimitHintTemplate: string;
  cartRef: MutableRefObject<CartItem[]>;
  setCart: Dispatch<SetStateAction<CartItem[]>>;
  setCartAddFeedbackKey: Dispatch<SetStateAction<number>>;
  ensureGuestCanPlaceOrder: () => Promise<GuestOrderGateResult>;
  onBlockedToast: (message: string) => void;
  canCommitCart?: (item: TablePriced<MenuItem>, nextCart: CartItem[]) => boolean;
}) {
  const {
    lang,
    menuItems,
    resolveDetailItem,
    currentItems,
    recommendedItems,
    servedItems,
    choiceCatalog,
    buffetServiceMode,
    sushiLimitHintTemplate,
    cartRef,
    setCart,
    setCartAddFeedbackKey,
    ensureGuestCanPlaceOrder,
    onBlockedToast,
    canCommitCart,
  } = params;

  const [detailMenuItemId, setDetailMenuItemId] = useState<string | null>(null);
  const [draftChoicePicks, setDraftChoicePicks] = useState<Record<string, string>>({});
  const [draftToppingPicks, setDraftToppingPicks] = useState<DraftToppingPick[]>([]);
  const [draftNote, setDraftNote] = useState('');
  const [draftNotePresets, setDraftNotePresets] = useState<string[]>([]);
  const [draftConfigWarn, setDraftConfigWarn] = useState('');

  const detailItem = useMemo(
    () => (detailMenuItemId ? resolveDetailItem(detailMenuItemId) : null),
    [detailMenuItemId, resolveDetailItem],
  );

  const detailBrowseItems = useMemo(
    () =>
      resolveDetailBrowseItems({
        detailItemId: detailItem?.id ?? null,
        currentItems,
        recommendedItems,
        servedItems,
      }),
    [currentItems, detailItem, recommendedItems, servedItems],
  );

  const detailNeedsConfig = detailItem
    ? dishNeedsOrderConfig({
        choiceBindings: detailItem.choice_bindings,
        toppingBinding: detailItem.topping_binding,
        choiceCatalog,
      })
    : false;

  const detailLimitHint = useMemo(
    () => formatSushiDetailLimitHint(buffetServiceMode, detailItem, sushiLimitHintTemplate),
    [buffetServiceMode, detailItem, sushiLimitHintTemplate],
  );

  const openDishDetail = useCallback((itemId: string) => {
    setDraftChoicePicks({});
    setDraftToppingPicks([]);
    setDraftNote('');
    setDraftNotePresets([]);
    setDraftConfigWarn('');
    setDetailMenuItemId(itemId);
  }, []);

  const closeDishDetail = useCallback(() => {
    setDetailMenuItemId(null);
  }, []);

  const handleChoicePick = useCallback((groupId: string, optionId: string) => {
    setDraftChoicePicks((prev) => ({ ...prev, [groupId]: optionId }));
    setDraftConfigWarn('');
  }, []);

  const handleToppingQty = useCallback((menuItemId: string, qty: number) => {
    setDraftToppingPicks((prev) => applyDraftToppingQty(prev, menuItemId, qty));
    setDraftConfigWarn('');
  }, []);

  const confirmConfiguredDetailAdd = useCallback(async () => {
    const outcome = await executeConfiguredDetailAdd({
      detailItem,
      detailNeedsConfig,
      lang,
      choiceCatalog,
      choicePicks: draftChoicePicks,
      toppingPicks: draftToppingPicks,
      note: draftNote,
      selectedNotePresetIds: draftNotePresets,
      menuItems,
      currentCart: cartRef.current,
      ensureGate: ensureGuestCanPlaceOrder,
      canCommitCart,
    });
    if (outcome.status === 'blocked') {
      onBlockedToast(outcome.message);
      return;
    }
    if (outcome.status === 'invalid') {
      setDraftConfigWarn(outcome.warn);
      return;
    }
    if (outcome.status === 'committed') {
      cartRef.current = outcome.next;
      setCart(outcome.next);
      bumpCartAddFeedbackKeyIfIncreased(setCartAddFeedbackKey, outcome.prev, outcome.next);
      setDetailMenuItemId(null);
    }
  }, [
    canCommitCart,
    cartRef,
    choiceCatalog,
    detailItem,
    detailNeedsConfig,
    draftChoicePicks,
    draftNote,
    draftNotePresets,
    draftToppingPicks,
    ensureGuestCanPlaceOrder,
    lang,
    menuItems,
    onBlockedToast,
    setCart,
    setCartAddFeedbackKey,
  ]);

  return {
    detailMenuItemId,
    setDetailMenuItemId,
    detailItem,
    detailBrowseItems,
    detailNeedsConfig,
    detailLimitHint,
    draftChoicePicks,
    draftToppingPicks,
    draftNote,
    setDraftNote,
    draftNotePresets,
    setDraftNotePresets,
    draftConfigWarn,
    openDishDetail,
    closeDishDetail,
    handleChoicePick,
    handleToppingQty,
    confirmConfiguredDetailAdd,
  };
}
