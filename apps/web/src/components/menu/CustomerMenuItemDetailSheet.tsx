'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import useEmblaCarousel from 'embla-carousel-react';
import { APPEND_CART_QTY_MAX, type Language, type MenuItem } from '@/types';
import { Button } from '@/components/ui/Button';
import { CartQtyStepper } from '@/components/menu/CartQtyStepper';
import { CustomerCartItemNoteFields } from '@/components/menu/CustomerCartItemNoteFields';
import type { MenuNotePresetCatalog } from '@/lib/menu-note-presets';
import { CUSTOMER_MENU_TYPE } from '@/lib/customer-menu-type';
import {
  CUSTOMER_MENU_ITEM_DETAIL_HERO_CLASS,
  customerMenuItemDetailBackdropClass,
  customerMenuItemDetailBodyClass,
  customerMenuItemDetailCarouselSlideClass,
  customerMenuItemDetailCarouselTrackClass,
  customerMenuItemDetailCarouselViewportClass,
  customerMenuItemDetailCloseButtonClass,
  customerMenuItemDetailContentClass,
  customerMenuItemDetailFooterClass,
  customerMenuItemDetailFooterRowClass,
  customerMenuItemDetailHeaderClass,
  customerMenuItemDetailHostClass,
  customerMenuItemDetailNavButtonClass,
  customerMenuItemDetailPageBadgeClass,
  customerMenuItemDetailPagerGroupClass,
  customerMenuItemDetailPanelClass,
  customerMenuItemDetailPanelEnteredClass,
  customerMenuItemDetailPanelExitedClass,
} from '@/lib/customer-menu-item-detail-layout';
import { shouldMountDetailSlide } from '@/lib/customer-menu-item-detail-browse';
import { MENU_IMAGE_OBJECT_FIT_CLASS, MENU_IMAGE_UNOPTIMIZED, resolveMenuImageDisplayUrl } from '@/lib/menu-image';
import { DishMotionVideo } from '@/components/menu/DishMotionVideo';
import {
  formatMenuCatalogItemLabel,
  resolveMenuItemLocalizedDescription,
} from '@/lib/menu-item-display';
import { formatCustomerMenuItemPrice } from '@/lib/menu-item-price-display';
import { resolveMenuItemAllergenPresentation } from '@/lib/allergens';
import { MenuItemFlavorChips } from '@/components/menu/MenuItemFlavorChips';
import { VegetarianMark } from '@/components/menu/VegetarianMark';
import { isSushiRoundFreeMenuPrice } from '@/lib/table-order-round/settings';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';
import { MENU_PAGE_MESSAGES } from '@/lib/i18n/menu-page-messages';
import { CustomerDishOrderConfigFields } from '@/components/menu/CustomerDishOrderConfigFields';
import type { MenuChoiceCatalog } from '@/lib/menu-choice-options';
import { dishNeedsOrderConfig } from '@/lib/menu-dish-order-config';

type DetailLabels = Pick<
  (typeof MENU_PAGE_MESSAGES)[Language],
  | 'itemDetailClose'
  | 'itemDetailPrevDish'
  | 'itemDetailNextDish'
  | 'itemFree'
  | 'itemBadgeRound'
  | 'itemBadgePaid'
  | 'itemAllergensTitle'
  | 'itemAllergensUnmarked'
  | 'itemVegetarianBadge'
  | 'itemDetailNotesTitle'
  | 'itemDetailDescriptionTitle'
  | 'itemDetailDescriptionEmpty'
  | 'itemDetailAddToRound'
  | 'itemDetailAddToCart'
  | 'itemDetailDone'
  | 'itemDetailChoicesTitle'
  | 'itemDetailRelatedDishesTitle'
  | 'itemDetailRelatedDishesOptional'
  | 'itemDetailRelatedDishesRequired'
  | 'itemSoldOut'
>;

type Props = {
  open: boolean;
  item: MenuItem | null;
  /** Ordered browsable dishes for horizontal swipe; defaults to `[item]`. */
  items?: readonly MenuItem[];
  onSelectItem?: (itemId: string) => void;
  lang: Language;
  cartQty: number;
  treatZeroAsFree: boolean;
  limitHint?: string | null;
  incrementDisabled?: boolean;
  /** Store feature menu_flavor_hints_enabled. */
  flavorHintsEnabled?: boolean;
  notePresetCatalog: MenuNotePresetCatalog;
  note: string;
  selectedNotePresetIds: readonly string[];
  onUpdateNote: (note: string) => void;
  onToggleNotePreset: (presetId: string) => void;
  onClose: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  /** When set, dish uses draft choice/topping before add. */
  choiceCatalog?: MenuChoiceCatalog;
  allMenuItems?: readonly MenuItem[];
  choicePicks?: Readonly<Record<string, string>>;
  toppingPicks?: readonly { menuItemId: string; qty: number }[];
  orderConfigWarn?: string;
  onChoicePick?: (groupId: string, optionId: string) => void;
  onToppingQty?: (menuItemId: string, qty: number) => void;
  /** Configured dish: primary confirms draft into cart instead of qty stepper. */
  onConfirmConfiguredAdd?: () => void;
};

type SlideProps = {
  slideItem: MenuItem;
  isActive: boolean;
  lang: Language;
  t: DetailLabels;
  treatZeroAsFree: boolean;
  flavorHintsEnabled: boolean;
  notePresetCatalog: MenuNotePresetCatalog;
  note: string;
  selectedNotePresetIds: readonly string[];
  limitHint?: string | null;
  onUpdateNote: (note: string) => void;
  onToggleNotePreset: (presetId: string) => void;
  choiceCatalog?: MenuChoiceCatalog;
  allMenuItems: readonly MenuItem[];
  choicePicks: Readonly<Record<string, string>>;
  toppingPicks: readonly { menuItemId: string; qty: number }[];
  orderConfigWarn?: string;
  onChoicePick?: (groupId: string, optionId: string) => void;
  onToppingQty?: (menuItemId: string, qty: number) => void;
};

function DetailSlideContent({
  slideItem,
  isActive,
  lang,
  t,
  treatZeroAsFree,
  flavorHintsEnabled,
  notePresetCatalog,
  note,
  selectedNotePresetIds,
  limitHint,
  onUpdateNote,
  onToggleNotePreset,
  choiceCatalog,
  allMenuItems,
  choicePicks,
  toppingPicks,
  orderConfigWarn,
  onChoicePick,
  onToppingQty,
}: SlideProps) {
  const label = formatMenuCatalogItemLabel(slideItem, lang);
  const desc = resolveMenuItemLocalizedDescription(slideItem, lang);
  const imageSrc = resolveMenuImageDisplayUrl(slideItem.image_url);
  const priceText = formatCustomerMenuItemPrice(slideItem.price, {
    freeLabel: t.itemFree,
    treatZeroAsFree,
  });
  const isRoundFree = treatZeroAsFree && isSushiRoundFreeMenuPrice(slideItem.price);
  const allergens = resolveMenuItemAllergenPresentation(slideItem.allergen_codes, lang);

  return (
    <div className={customerMenuItemDetailBodyClass}>
      <div className={CUSTOMER_MENU_ITEM_DETAIL_HERO_CLASS}>
        <DishMotionVideo key={slideItem.id} layer="detail" src={imageSrc ? slideItem.video_url : null}>
          {imageSrc ? (
            <Image
              src={imageSrc}
              alt={label}
              fill
              className={MENU_IMAGE_OBJECT_FIT_CLASS}
              sizes="(max-width: 1023px) 100vw, 32rem"
              priority={isActive}
              unoptimized={MENU_IMAGE_UNOPTIMIZED}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-7xl">{slideItem.emoji}</div>
          )}
        </DishMotionVideo>
        <MenuItemFlavorChips
          flavorCodes={slideItem.flavor_codes}
          lang={lang}
          enabled={flavorHintsEnabled}
          variant="onImage"
          className="absolute bottom-2.5 left-2.5 right-12 z-[1] max-w-[calc(100%-3.5rem)]"
        />
      </div>

      <div className={customerMenuItemDetailContentClass}>
        <h1 className={`text-brand-text ${CUSTOMER_MENU_TYPE.drawerTitle}`}>{label}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className={CUSTOMER_MENU_TYPE.moneyAmount}>{priceText}</span>
          {slideItem.is_vegetarian ? (
            <VegetarianMark variant="label" label={t.itemVegetarianBadge} />
          ) : null}
          {treatZeroAsFree ? (
            <span className="rounded-full border border-brand-border bg-brand-border/25 px-2.5 py-0.5 text-xs font-medium text-brand-text-muted">
              {isRoundFree ? t.itemBadgeRound : t.itemBadgePaid}
            </span>
          ) : null}
        </div>

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-brand-text">{t.itemDetailDescriptionTitle}</h2>
          {desc ? (
            <p className={`mt-2 text-brand-text ${CUSTOMER_MENU_TYPE.itemDesc}`}>{desc}</p>
          ) : (
            <p className="mt-2 text-sm text-brand-text-muted">{t.itemDetailDescriptionEmpty}</p>
          )}
        </div>

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-brand-text">{t.itemAllergensTitle}</h2>
          {allergens.status === 'unmarked' ? (
            <p className="mt-2 text-sm text-brand-text-muted">{t.itemAllergensUnmarked}</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {allergens.items.map((entry) => (
                <span
                  key={entry.code}
                  className="rounded-full border border-amber-600/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-brand-text"
                >
                  {entry.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {choiceCatalog && onChoicePick && onToppingQty ? (
          <CustomerDishOrderConfigFields
            lang={lang}
            item={slideItem}
            choiceCatalog={choiceCatalog}
            choicePicks={isActive ? choicePicks : {}}
            toppingPicks={isActive ? toppingPicks : []}
            allMenuItems={allMenuItems}
            disabled={!slideItem.available || !isActive}
            warn={isActive ? orderConfigWarn : undefined}
            labels={{
              choicesTitle: t.itemDetailChoicesTitle,
              toppingsTitle: t.itemDetailRelatedDishesTitle,
              toppingsOptional: t.itemDetailRelatedDishesOptional,
              toppingsRequired: t.itemDetailRelatedDishesRequired,
            }}
            onChoicePick={isActive ? onChoicePick : () => {}}
            onToppingQty={isActive ? onToppingQty : () => {}}
          />
        ) : null}

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-brand-text">{t.itemDetailNotesTitle}</h2>
          <div className="mt-2">
            <CustomerCartItemNoteFields
              lang={lang}
              notePresetCatalog={notePresetCatalog}
              notePresetGroupIds={slideItem.note_preset_group_ids || []}
              selectedNotePresetIds={isActive ? selectedNotePresetIds : []}
              note={isActive ? note : ''}
              disabled={!slideItem.available || !isActive}
              onUpdateNote={isActive ? onUpdateNote : () => {}}
              onToggleNotePreset={isActive ? onToggleNotePreset : () => {}}
            />
          </div>
        </div>

        {isActive && limitHint ? (
          <p className="mt-4 text-[13px] leading-snug text-brand-text-muted">{limitHint}</p>
        ) : null}
      </div>
    </div>
  );
}

type CarouselShellProps = Omit<Props, 'open' | 'item' | 'items'> & {
  item: MenuItem;
  slides: readonly MenuItem[];
  activeIndex: number;
  entered: boolean;
  t: DetailLabels;
};

function DetailCarouselShell({
  item,
  slides,
  activeIndex,
  entered,
  t,
  onSelectItem,
  lang,
  cartQty,
  treatZeroAsFree,
  limitHint,
  incrementDisabled,
  flavorHintsEnabled = false,
  notePresetCatalog,
  note,
  selectedNotePresetIds,
  onUpdateNote,
  onToggleNotePreset,
  onClose,
  onIncrement,
  onDecrement,
  choiceCatalog,
  allMenuItems = [],
  choicePicks = {},
  toppingPicks = [],
  orderConfigWarn,
  onChoicePick,
  onToppingQty,
  onConfirmConfiguredAdd,
}: CarouselShellProps) {
  const canBrowse = slides.length > 1;
  const [emblaRef, emblaApi] = useEmblaCarousel({
    startIndex: activeIndex,
    loop: false,
    skipSnaps: false,
    watchDrag: canBrowse,
  });

  const slidesRef = useRef(slides);
  const activeItemIdRef = useRef(item.id);
  const onSelectItemRef = useRef(onSelectItem);
  slidesRef.current = slides;
  activeItemIdRef.current = item.id;
  onSelectItemRef.current = onSelectItem;

  useEffect(() => {
    if (!emblaApi) return;
    const handleSelect = () => {
      const idx = emblaApi.selectedScrollSnap();
      const next = slidesRef.current[idx];
      if (next && next.id !== activeItemIdRef.current) {
        onSelectItemRef.current?.(next.id);
      }
    };
    emblaApi.on('select', handleSelect);
    return () => {
      emblaApi.off('select', handleSelect);
    };
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    if (emblaApi.selectedScrollSnap() !== activeIndex) {
      emblaApi.scrollTo(activeIndex);
    }
  }, [emblaApi, activeIndex]);

  useEffect(() => {
    if (!emblaApi) return;
    emblaApi.reInit({ watchDrag: canBrowse });
  }, [emblaApi, canBrowse, slides.length]);

  const scrollPrev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi]);
  const scrollNext = useCallback(() => emblaApi?.scrollNext(), [emblaApi]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (!canBrowse) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scrollPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        scrollNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canBrowse, onClose, scrollPrev, scrollNext]);

  const needsConfig = dishNeedsOrderConfig({
    choiceBindings: item.choice_bindings,
    toppingBinding: item.topping_binding,
    choiceCatalog,
  });
  const label = formatMenuCatalogItemLabel(item, lang);
  const isRoundFree = treatZeroAsFree && isSushiRoundFreeMenuPrice(item.price);

  const primaryLabel = !item.available
    ? t.itemSoldOut
    : needsConfig
      ? t.itemDetailAddToCart
      : cartQty > 0
        ? t.itemDetailDone
        : isRoundFree
          ? t.itemDetailAddToRound
          : t.itemDetailAddToCart;

  const onPrimary = () => {
    if (!item.available) return;
    if (needsConfig) {
      onConfirmConfiguredAdd?.();
      return;
    }
    if (cartQty <= 0) onIncrement();
    onClose();
  };

  return (
    <div className={customerMenuItemDetailHostClass} role="presentation">
      <div
        className={customerMenuItemDetailBackdropClass}
        onClick={onClose}
        aria-hidden
      />
      <div
        className={`${customerMenuItemDetailPanelClass} ${
          entered
            ? customerMenuItemDetailPanelEnteredClass
            : customerMenuItemDetailPanelExitedClass
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <div className={customerMenuItemDetailHeaderClass}>
          {canBrowse ? (
            <div className={customerMenuItemDetailPagerGroupClass}>
              <button
                type="button"
                onClick={scrollPrev}
                disabled={activeIndex <= 0}
                aria-label={t.itemDetailPrevDish}
                className={customerMenuItemDetailNavButtonClass}
              >
                ‹
              </button>
              <span className={customerMenuItemDetailPageBadgeClass} aria-live="polite">
                {activeIndex + 1} / {slides.length}
              </span>
              <button
                type="button"
                onClick={scrollNext}
                disabled={activeIndex >= slides.length - 1}
                aria-label={t.itemDetailNextDish}
                className={customerMenuItemDetailNavButtonClass}
              >
                ›
              </button>
            </div>
          ) : (
            <span aria-hidden />
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t.itemDetailClose}
            className={customerMenuItemDetailCloseButtonClass}
          >
            ✕
          </button>
        </div>

        <div ref={emblaRef} className={customerMenuItemDetailCarouselViewportClass}>
          <div className={customerMenuItemDetailCarouselTrackClass}>
            {slides.map((slideItem, index) => {
              const isActive = index === activeIndex;
              return (
                <div key={slideItem.id} className={customerMenuItemDetailCarouselSlideClass}>
                  {shouldMountDetailSlide(index, activeIndex) ? (
                    <DetailSlideContent
                      slideItem={slideItem}
                      isActive={isActive}
                      lang={lang}
                      t={t}
                      treatZeroAsFree={treatZeroAsFree}
                      flavorHintsEnabled={flavorHintsEnabled}
                      notePresetCatalog={notePresetCatalog}
                      note={note}
                      selectedNotePresetIds={selectedNotePresetIds}
                      limitHint={limitHint}
                      onUpdateNote={onUpdateNote}
                      onToggleNotePreset={onToggleNotePreset}
                      choiceCatalog={choiceCatalog}
                      allMenuItems={allMenuItems}
                      choicePicks={choicePicks}
                      toppingPicks={toppingPicks}
                      orderConfigWarn={orderConfigWarn}
                      onChoicePick={onChoicePick}
                      onToppingQty={onToppingQty}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className={customerMenuItemDetailFooterClass}>
          <div className={customerMenuItemDetailFooterRowClass}>
            {!needsConfig ? (
              <div className="min-w-[6.75rem] shrink-0">
                {item.available ? (
                  <CartQtyStepper
                    qty={cartQty}
                    max={APPEND_CART_QTY_MAX}
                    onDecrement={onDecrement}
                    onIncrement={onIncrement}
                    incrementDisabled={incrementDisabled}
                  />
                ) : (
                  <span className={CUSTOMER_MENU_TYPE.itemSoldOut}>{t.itemSoldOut}</span>
                )}
              </div>
            ) : null}
            <Button
              type="button"
              variant="gold"
              size="action"
              className="flex-1"
              disabled={!item.available}
              onClick={onPrimary}
            >
              {primaryLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Sole customer dish detail (phone fullscreen / lg+ centered dialog, with horizontal dish swipe). */
export function CustomerMenuItemDetailSheet(props: Props) {
  const { open, item, items, lang } = props;
  const t = MENU_PAGE_MESSAGES[lang] as DetailLabels;
  const [entered, setEntered] = useState(false);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => {
      cancelAnimationFrame(id);
    };
  }, [open]);

  if (!open || !item) return null;

  const slides = items && items.length > 0 ? items : [item];
  const foundIndex = slides.findIndex((s) => s.id === item.id);
  const resolvedSlides = foundIndex >= 0 ? slides : [item];
  const activeIndex = foundIndex >= 0 ? foundIndex : 0;

  return (
    <DetailCarouselShell
      {...props}
      item={item}
      slides={resolvedSlides}
      activeIndex={activeIndex}
      entered={entered}
      t={t}
    />
  );
}
