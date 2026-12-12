'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  MenuOrderingController,
} from '@/components/menu/MenuOrderingController';
import { StaffOrderingShell } from '@/components/waiter/StaffOrderingShell';
import type { CustomerSessionContext } from '@/lib/customer-session-context';
import { customerSessionContextFromWaiterDetail } from '@/lib/customer-session-context';
import {
  customerMenuCatalogOrderingFields,
  ensureCustomerMenuCatalog,
  peekCustomerMenuCatalogCache,
  type CustomerMenuCatalog,
} from '@/lib/customer-menu-catalog-client-cache';
import { getDemoMenuCatalog } from '@/lib/demo-menu-catalog';
import { clampOrderCooldownSeconds } from '@/lib/order-submit-cooldown-client';
import type { MenuOrderSubmitSuccess } from '@/lib/menu-order-submit';
import type { StaffAssistedFlow } from '@/lib/staff-routes';
import { waiterTableHref } from '@/lib/staff-routes';
import type { WaiterTableSessionMeta } from '@/lib/waiter-board-session';
import type { CartItem, Order } from '@/types';
import type { FloorBoardRestaurant } from '@/lib/floor-board-restaurant';
import { useRestaurantStaffEntryReconcile } from '@/lib/use-restaurant-staff-entry-reconcile';

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  restaurant: FloorBoardRestaurant;
  tableId: string;
  displayName: string;
  sessionMeta: WaiterTableSessionMeta | null;
  orders: Order[];
  cartDraft: CartItem[];
  onCartDraftChange: (cart: CartItem[]) => void;
  onStaffAppendSuccess: (result: MenuOrderSubmitSuccess, cart: CartItem[], catalog: CustomerMenuCatalog) => void;
  isDemo?: boolean;
  embeddedInDashboard?: boolean;
};

export function WaiterStaffOrderingPanel({
  open,
  title,
  onClose,
  restaurant,
  tableId,
  displayName,
  sessionMeta,
  orders,
  cartDraft,
  onCartDraftChange,
  onStaffAppendSuccess,
  isDemo = false,
  embeddedInDashboard = false,
}: Props) {
  const [catalog, setCatalog] = useState<CustomerMenuCatalog | null>(() =>
    isDemo ? getDemoMenuCatalog() : peekCustomerMenuCatalogCache(restaurant.id),
  );
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !isDemo) return;
    setCatalog(getDemoMenuCatalog());
    setCatalogError(false);
    setCatalogLoading(false);
  }, [isDemo, open]);

  // Paint warm/prefetch cache when Continue ordering opens (and catch late warm writes).
  useLayoutEffect(() => {
    if (!open || isDemo) return;
    const syncFromCache = () => {
      const cached = peekCustomerMenuCatalogCache(restaurant.id);
      if (!cached) return;
      setCatalog(cached);
      setCatalogLoading(false);
      setCatalogError(false);
    };
    syncFromCache();
    const t0 = window.setTimeout(syncFromCache, 0);
    const t1 = window.setTimeout(syncFromCache, 400);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
    };
  }, [isDemo, open, restaurant.id]);

  const refreshCatalog = useCallback(() => {
    setCatalogError(false);
    const cached = peekCustomerMenuCatalogCache(restaurant.id);
    if (cached) {
      setCatalog(cached);
      setCatalogLoading(false);
    } else {
      setCatalogLoading(true);
    }

    return ensureCustomerMenuCatalog({
      restaurantId: restaurant.id,
      slug: restaurant.slug,
    })
      .then((loaded) => {
        setCatalog(loaded);
        setCatalogError(false);
      })
      .catch(() => {
        if (!peekCustomerMenuCatalogCache(restaurant.id)) {
          setCatalogError(true);
        }
      })
      .finally(() => {
        setCatalogLoading(false);
      });
  }, [restaurant.id, restaurant.slug]);

  useRestaurantStaffEntryReconcile(open && !isDemo, refreshCatalog, restaurant.id, true);

  const staffAssisted = useMemo((): StaffAssistedFlow => ({
    returnHref: waiterTableHref(restaurant.slug, tableId, { isDemo, embeddedInDashboard }),
    variant: isDemo ? 'demo' : 'staff',
    redirectAfterSubmit: false,
    showBillCta: false,
    skipGeoFence: true,
  }), [embeddedInDashboard, isDemo, restaurant.slug, tableId]);

  /** Sole staff→menu session seed — includes open-stamped ordering_channel. */
  const initialSessionContext = useMemo((): CustomerSessionContext | null => {
    return customerSessionContextFromWaiterDetail(tableId, {
      table: {
        id: tableId,
        display_name: displayName,
        sort_order: 0,
        seat_min: 1,
        seat_max: 1,
      },
      sessionMeta,
      orders,
    });
  }, [displayName, orders, sessionMeta, tableId]);

  const handleStaffAppendSuccess = (result: MenuOrderSubmitSuccess, submittedCart: CartItem[]) => {
    if (!catalog) return;
    onStaffAppendSuccess(result, submittedCart, catalog);
    onClose();
  };

  const ordering = catalog ? customerMenuCatalogOrderingFields(catalog) : null;

  return (
    <StaffOrderingShell
      open={open}
      title={title}
      onClose={onClose}
      closeDisabled={submitting}
    >
      {catalogLoading && !catalog ? (
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-brand-text-muted">
          …
        </div>
      ) : catalogError && !catalog ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm text-brand-text-muted">菜单加载失败</p>
          <button
            type="button"
            className="rounded-lg border border-brand-border px-4 py-2 text-sm text-brand-text hover:border-brand-gold/40"
            onClick={() => {
              setCatalogError(false);
              if (isDemo) {
                setCatalog(getDemoMenuCatalog());
                return;
              }
              setCatalogLoading(true);
              void ensureCustomerMenuCatalog({
                restaurantId: restaurant.id,
                slug: restaurant.slug,
                forceRefresh: true,
              })
                .then(setCatalog)
                .catch(() => setCatalogError(true))
                .finally(() => setCatalogLoading(false));
            }}
          >
            重试
          </button>
        </div>
      ) : !ordering ? (
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-brand-text-muted">
          …
        </div>
      ) : (
        <MenuOrderingController
          restaurant={restaurant}
          menuItems={ordering.menuItems}
          menuItemBuffetPrices={ordering.menuItemBuffetPrices}
          menuItemBuffetAvailability={ordering.menuItemBuffetAvailability}
          menuCategories={ordering.menuCategories}
          recommendedItemIds={ordering.recommendedItemIds}
          menuTimeSlots={ordering.menuTimeSlots}
          menuCalendarConfig={ordering.menuCalendarConfig}
          notePresetCatalog={ordering.notePresetCatalog}
          choiceCatalog={ordering.choiceCatalog}
          guestListMotionEnabled={ordering.guestListMotionEnabled}
          tableId={tableId}
          displayName={displayName}
          orderCooldownSeconds={clampOrderCooldownSeconds(undefined)}
          initialSessionContext={initialSessionContext}
          isDemo={isDemo}
          staffAssisted={staffAssisted}
          presentationMode="embedded"
          staffSubmitMode="overlay"
          initialCart={cartDraft}
          onCartDraftChange={onCartDraftChange}
          onStaffAppendSuccess={handleStaffAppendSuccess}
          onSubmittingChange={setSubmitting}
        />
      )}
    </StaffOrderingShell>
  );
}
