'use client';

import { APPEND_CART_QTY_MAX, type CartItem, type Language, type MenuItem } from '@/types';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { CustomerMenuBottomSheet } from '@/components/menu/CustomerMenuBottomSheet';
import { CustomerCartItemNoteFields } from '@/components/menu/CustomerCartItemNoteFields';
import { CustomerCartLineConfigSummary } from '@/components/menu/CustomerCartLineConfigSummary';
import { PeerFloatDishThumb } from '@/components/menu/PeerFloatDishThumb';
import type { MenuNotePresetCatalog } from '@/lib/menu-note-presets';
import type { MenuChoiceCatalog } from '@/lib/menu-choice-options';
import { lineTotal, sumLineTotals } from '@/lib/cart-totals';
import { CartQtyStepper } from '@/components/menu/CartQtyStepper';
import { RowRemoveIconButton } from '@/components/menu/RowRemoveIconButton';
import { formatSubmitCooldownWaitMessage } from '@/lib/order-submit-cooldown-client';
import { MENU_PAGE_MESSAGES } from '@/lib/i18n/menu-page-messages';
import { formatLocalizedMenuItemLabel } from '@/lib/menu-item-display';
import { CUSTOMER_MENU_TYPE } from '@/lib/customer-menu-type';
import { resolvePeerFloatThumb } from '@/lib/table-order-round/sushi-peer-float-display';

interface CartDrawerProps {
  open: boolean;
  cart: CartItem[];
  /** Live catalog — thumbs + topping name/price resolve from here. */
  menuItems: readonly Pick<
    MenuItem,
    'id' | 'image_url' | 'list_image_url' | 'emoji' | 'name_pt' | 'name_en' | 'name_zh' | 'price'
  >[];
  menuItemCodeById: Record<string, string>;
  notePresetCatalog: MenuNotePresetCatalog;
  choiceCatalog: MenuChoiceCatalog;
  lang: Language;
  onClose: () => void;
  onUpdateQty: (lineId: string, qty: number) => void;
  /** Empty cart + close drawer (same path as post-submit clear). */
  onClearCart: () => void;
  onUpdateNote: (lineId: string, note: string) => void;
  onToggleNotePreset: (lineId: string, presetId: string) => void;
  onSubmit: () => void;
  submitting: boolean;
  submitCooldownRemaining?: number;
  /** Submit button label override (sushi: 加入本轮 / 下单并加入本轮); default placeOrder. */
  submitActionLabel?: string;
}

export function CartDrawer({
  open,
  cart,
  menuItems,
  menuItemCodeById,
  notePresetCatalog,
  choiceCatalog,
  lang,
  onClose,
  onUpdateQty,
  onClearCart,
  onUpdateNote,
  onToggleNotePreset,
  onSubmit,
  submitting,
  submitCooldownRemaining = 0,
  submitActionLabel,
}: CartDrawerProps) {
  const t = MENU_PAGE_MESSAGES[lang];
  const menuById = new Map(menuItems.map((row) => [row.id, row]));
  const cartTotal = sumLineTotals(cart);
  const cooldownActive = submitCooldownRemaining > 0;
  const cartLocked = submitting;
  const submitLabel = cooldownActive
    ? formatSubmitCooldownWaitMessage(t.submitCooldownWait, submitCooldownRemaining)
    : (submitActionLabel ?? t.placeOrder);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  useEffect(() => {
    if (!open) setClearConfirmOpen(false);
  }, [open]);

  return (
    <>
      <CustomerMenuBottomSheet
        open={open}
        onClose={onClose}
        title={t.cartTitle}
        headerActions={
          cart.length > 0 ? (
            <button
              type="button"
              disabled={cartLocked}
              onClick={() => setClearConfirmOpen(true)}
              className="text-sm font-medium text-brand-gold hover:text-brand-gold-dark disabled:opacity-40 disabled:pointer-events-none"
            >
              {t.cartClear}
            </button>
          ) : null
        }
        footer={
          <>
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-medium text-brand-text">{t.cartTotalLabel}</span>
              <span className={CUSTOMER_MENU_TYPE.cartDrawerTotal}>€{cartTotal.toFixed(2)}</span>
            </div>
            <Button
              className="w-full"
              size="lg"
              onClick={onSubmit}
              loading={submitting}
              disabled={cart.length === 0 || cooldownActive}
            >
              {submitLabel}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {cart.map((item) => (
            <div key={item.lineId} className="rounded-xl border border-brand-border p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <PeerFloatDishThumb
                    thumb={resolvePeerFloatThumb({
                      menu: menuById.get(item.menuItemId),
                      fallbackEmoji: item.emoji,
                    })}
                  />
                  <div className="min-w-0">
                    <p className={`truncate text-brand-text ${CUSTOMER_MENU_TYPE.cartLineName}`}>
                      {formatLocalizedMenuItemLabel(item, lang, menuItemCodeById[item.menuItemId])}
                    </p>
                    <p className={CUSTOMER_MENU_TYPE.moneyAmount}>€{lineTotal(item).toFixed(2)}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <CartQtyStepper
                    qty={item.qty}
                    max={APPEND_CART_QTY_MAX}
                    density="compact"
                    disabled={cartLocked}
                    onDecrement={() => {
                      const q = Number(item.qty);
                      onUpdateQty(item.lineId, (Number.isFinite(q) ? q : 0) - 1);
                    }}
                    onIncrement={() => {
                      const q = Number(item.qty);
                      onUpdateQty(item.lineId, (Number.isFinite(q) ? q : 0) + 1);
                    }}
                  />
                  <RowRemoveIconButton
                    removable
                    disabled={cartLocked}
                    ariaLabel={t.cartRemoveLineAria}
                    onRemove={() => onUpdateQty(item.lineId, 0)}
                  />
                </div>
              </div>

              <CustomerCartLineConfigSummary
                lang={lang}
                choiceCatalog={choiceCatalog}
                choicePicks={item.choicePicks}
                toppingPicks={item.toppingPicks}
                menuItems={menuItems}
              />

              <div className="mt-3">
                <CustomerCartItemNoteFields
                  lang={lang}
                  notePresetCatalog={notePresetCatalog}
                  notePresetGroupIds={item.notePresetGroupIds || []}
                  selectedNotePresetIds={item.selectedNotePresetIds || []}
                  note={item.note || ''}
                  onUpdateNote={(note) => onUpdateNote(item.lineId, note)}
                  onToggleNotePreset={(presetId) => onToggleNotePreset(item.lineId, presetId)}
                />
              </div>
            </div>
          ))}
        </div>
      </CustomerMenuBottomSheet>

      <ConfirmModal
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title={t.cartClearConfirmTitle}
        message={t.cartClearConfirmMessage}
        confirmLabel={t.cartClearConfirm}
        cancelLabel={t.cartClearCancel}
        variant="danger"
        confirming={cartLocked}
        onConfirm={() => {
          setClearConfirmOpen(false);
          onClearCart();
        }}
      />
    </>
  );
}
