'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import type { KitchenScreen, Order, PrintStation } from '@/types';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { SoundAlertToggle } from '@/components/ui/SoundAlertToggle';
import { StaffAuthenticatedShell, type StaffShellContext } from '@/components/staff/StaffAuthenticatedShell';
import { PersonalSettingsMenu } from '@/components/staff/PersonalSettingsMenu';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { fetchKitchenBoardClient } from '@/lib/staff-board-client';
import { classifyStaffBoardFetchFailure } from '@/lib/staff-board-fetch-failure';
import {
  isKitchenPrepRequestTimeout,
  kitchenPrepRequestSignal,
} from '@/lib/kitchen-prep-request';
import { topBarRoleLabel } from '@/lib/top-bar-role-label';
import { useRestaurantStaffEntryReconcile } from '@/lib/use-restaurant-staff-entry-reconcile';
import { playStaffAlertChime, unlockStaffAlertSound } from '@/lib/staff-alert-sound';
import {
  loadKitchenSoundEnabled,
  saveKitchenSoundEnabled,
} from '@/lib/receipt-printer-preference';
import { getPrintStationDisplayName } from '@/lib/print-station-admin';
import { KitchenStationPane } from '@/components/kitchen/KitchenStationPane';
import { KitchenPrepTray, type PrepTraySection } from '@/components/kitchen/KitchenPrepTray';
import { KitchenMenuItemDetailModal } from '@/components/kitchen/KitchenMenuItemDetailModal';
import { useKitchenPrepTrays } from '@/components/kitchen/use-kitchen-prep-trays';
import {
  buildPrepTrayCards,
  collectScreenPendingLineKeys,
  collectStationBoardLines,
  collectStationPrepBatches,
  partitionStationLines,
  removeTrayKeys,
  setTrayKeysSelected,
  toggleTrayChip,
  type KitchenBoardLine,
} from '@/components/kitchen/kitchen-board-lines';
import { KITCHEN_SCREEN_TEXT } from '@/components/kitchen/kitchen-screen-labels';
import { KITCHEN_SCREEN_MAX_STATIONS } from '@/lib/kitchen-screen-limits';
import { KITCHEN_READY_AFTER_MINUTES_DEFAULT } from '@/lib/print-agent-config';
import {
  collectKitchenBoardMenuItemIds,
  kitchenBoardMenuCatalogFromMenuItems,
  resolveKitchenBoardDishCatalogEntry,
  resolveKitchenBoardDishThumb,
  type KitchenBoardMenuCatalogById,
  type KitchenBoardMenuCatalogEntry,
} from '@/lib/kitchen-board-menu-catalog';
import { getDemoMenuCatalog } from '@/lib/demo-menu-catalog';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import type { UILanguage } from '@/lib/i18n';

function kitchenPaneGridClass(paneCount: number): string {
  if (paneCount <= 1) return 'grid-cols-1';
  if (paneCount === 2) return 'grid-cols-1 lg:grid-cols-2';
  if (paneCount === 3) return 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';
  return 'grid-cols-1 md:grid-cols-2';
}

/** Shared prep tray column width (≥72rem screens): narrower with 4 stations so lists keep room. */
function sharedTrayWidth(stationCount: number): string {
  return stationCount >= 4 ? '30%' : '36%';
}

const KitchenScreenRealtime = dynamic(
  () =>
    import('@/components/kitchen/KitchenScreenRealtime').then((m) => m.KitchenScreenRealtime),
  { ssr: false },
);

const KITCHEN_DEMO_TEXT: Record<
  UILanguage,
  { step: string; openCustomer: string; openWaiter: string; backHub: string }
> = {
  zh: {
    step: '演示：后厨档口大屏 — 勾选菜品点「备餐」。',
    openCustomer: '顾客菜单',
    openWaiter: '楼面看板',
    backHub: '演示首页',
  },
  en: {
    step: 'Demo: station kitchen board — select lines, then Prep.',
    openCustomer: 'Customer menu',
    openWaiter: 'Waiter board',
    backHub: 'Demo hub',
  },
  pt: {
    step: 'Demo: ecrã de cozinha por estação — selecione e prepare.',
    openCustomer: 'Menu cliente',
    openWaiter: 'Quadro salão',
    backHub: 'Início demo',
  },
  es: {
    step: 'Demo: pantalla de cocina por estación — seleccione y prepare.',
    openCustomer: 'Menú cliente',
    openWaiter: 'Panel salón',
    backHub: 'Inicio demo',
  },
  fr: {
    step: 'Démo : écran cuisine par station — sélectionnez puis préparez.',
    openCustomer: 'Menu client',
    openWaiter: 'Tableau salle',
    backHub: 'Accueil démo',
  },
  de: {
    step: 'Demo: Küchen-Screen nach Station — Zeilen wählen, dann Vorbereitung.',
    openCustomer: 'Gästemenu',
    openWaiter: 'Service-Board',
    backHub: 'Demo-Start',
  },
};

type Props = {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    feature_flags?: Record<string, unknown> | null;
  };
  asOwner?: boolean;
  isDemo?: boolean;
  /** ≥2 enterable stores → «切换店铺» in the account menu. */
  showSwitchStore?: boolean;
  screen: KitchenScreen;
  stations: PrintStation[];
  initialOrders?: Order[];
  initialReadyAfterMinutes?: number;
  initialMenuCatalogById?: KitchenBoardMenuCatalogById;
};

export function KitchenScreenBoard(props: Props) {
  return (
    <StaffAuthenticatedShell
      restaurant={props.restaurant}
      expectedRole="kitchen"
      asOwner={props.asOwner}
      isDemo={props.isDemo}
    >
      {(ctx) => <KitchenScreenBoardInner {...props} {...ctx} />}
    </StaffAuthenticatedShell>
  );
}

/** Same live kitchen rows (id + updated_at) — skip React replace when Realtime re-pulled identical board. */
function kitchenBoardOrdersUnchanged(prev: Order[], next: Order[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (!a || !b) return false;
    if (a.id !== b.id || a.updated_at !== b.updated_at) return false;
  }
  return true;
}

function applyDemoPrep(
  orders: Order[],
  selections: Array<{ order_id: string; item_index: number }>,
): Order[] {
  const nowIso = new Date().toISOString();
  const byOrder = new Map<string, number[]>();
  for (const sel of selections) {
    const list = byOrder.get(sel.order_id) ?? [];
    list.push(sel.item_index);
    byOrder.set(sel.order_id, list);
  }
  return orders.map((order) => {
    const idxs = byOrder.get(order.id);
    if (!idxs?.length) return order;
    const items = order.items.map((item, index) => {
      if (!idxs.includes(index)) return item;
      if (item.item_status === 'voided' || item.item_status === 'done') return item;
      return {
        ...item,
        item_status: 'cooking' as const,
        started_at: item.started_at || nowIso,
      };
    });
    return { ...order, items, updated_at: nowIso, status: 'cooking' };
  });
}

function KitchenScreenBoardInner({
  restaurant,
  asOwner = false,
  isDemo = false,
  showSwitchStore = false,
  screen,
  stations,
  initialOrders = [],
  initialReadyAfterMinutes = KITCHEN_READY_AFTER_MINUTES_DEFAULT,
  initialMenuCatalogById,
  handleSignOut,
  exitLabel,
  confirmBeforeSignOut,
}: Props & StaffShellContext) {
  const { lang } = useLanguage();
  const t = KITCHEN_SCREEN_TEXT[lang];
  const demoText = KITCHEN_DEMO_TEXT[lang];
  const roleLabel = topBarRoleLabel(lang, asOwner ? 'backend_admin' : 'kitchen');
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [menuCatalogById, setMenuCatalogById] = useState<KitchenBoardMenuCatalogById>(() => {
    if (initialMenuCatalogById) return initialMenuCatalogById;
    if (isDemo) {
      const demoItems = getDemoMenuCatalog().menuItems;
      const ids = collectKitchenBoardMenuItemIds(initialOrders);
      return kitchenBoardMenuCatalogFromMenuItems(demoItems, ids);
    }
    return {};
  });
  const [readyAfterMinutes, setReadyAfterMinutes] = useState(initialReadyAfterMinutes);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [maximizedStationId, setMaximizedStationId] = useState<string | null>(null);
  const [printBusyStationIds, setPrintBusyStationIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const supabase = useMemo(() => createClient(), []);
  /** Coalesce Realtime / focus doorbells into one in-flight board GET (+ one follow-up). */
  const boardRefreshGate = useRef<{ inflight: Promise<void> | null; queued: boolean }>({
    inflight: null,
    queued: false,
  });

  useEffect(() => {
    setSoundEnabled(loadKitchenSoundEnabled());
  }, []);

  // Kitchen TVs: first pointer on the page unlocks the shared AudioContext (browser autoplay).
  useEffect(() => {
    const arm = () => {
      unlockStaffAlertSound();
      window.removeEventListener('pointerdown', arm);
    };
    window.addEventListener('pointerdown', arm);
    return () => window.removeEventListener('pointerdown', arm);
  }, []);

  const flavorHintsEnabled = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'menu_flavor_hints_enabled',
  );

  /** Frozen at open so Realtime board churn cannot empty the modal mid-view (one per screen). */
  const [detailEntry, setDetailEntry] = useState<KitchenBoardMenuCatalogEntry | null>(null);

  const stationById = useMemo(() => new Map(stations.map((s) => [s.id, s])), [stations]);
  const paneStationIds = useMemo(
    () =>
      screen.station_ids
        .filter((id) => stationById.has(id))
        .slice(0, KITCHEN_SCREEN_MAX_STATIONS),
    [screen.station_ids, stationById],
  );
  /** Shared tray only means something with ≥2 stations on the screen. */
  const sharedTray = screen.shared_prep_tray && paneStationIds.length > 1;

  /** Seen workbench pending line keys (`orderId:itemIndex`) — chime when this set grows. */
  const prevPendingLineKeys = useRef<Set<string> | null>(null);

  const linesByStation = useMemo(
    () =>
      new Map<string, KitchenBoardLine[]>(
        paneStationIds.map((stationId) => [
          stationId,
          collectStationBoardLines({
            orders,
            printStationId: stationId,
            lang,
          }),
        ]),
      ),
    [paneStationIds, orders, lang],
  );

  const applyKitchenBoard = useCallback(
    (board: Awaited<ReturnType<typeof fetchKitchenBoardClient>>) => {
      const nextPending = collectScreenPendingLineKeys({
        orders: board.orders,
        stationIds: paneStationIds,
        lang,
      });
      const prev = prevPendingLineKeys.current;
      if (prev == null) {
        // First reconcile: seed only — do not chime for rows already on the board.
        prevPendingLineKeys.current = nextPending;
      } else {
        let grew = false;
        nextPending.forEach((key) => {
          if (!grew && !prev.has(key)) grew = true;
        });
        if (grew && soundEnabledRef.current) playStaffAlertChime();
        prevPendingLineKeys.current = nextPending;
      }
      setOrders((prevOrders) =>
        kitchenBoardOrdersUnchanged(prevOrders, board.orders) ? prevOrders : board.orders,
      );
      setMenuCatalogById(board.menu_catalog_by_id);
      if (typeof board.kitchen_ready_after_minutes === 'number') {
        setReadyAfterMinutes(board.kitchen_ready_after_minutes);
      }
    },
    [lang, paneStationIds],
  );

  const refreshKitchenBoard = useCallback(async (opts?: { signal?: AbortSignal; scope?: 'full' | 'live' }) => {
    if (isDemo) return;
    const scope = opts?.scope === 'full' ? 'full' : 'live';

    const pullOnce = async (signal?: AbortSignal) => {
      const board = await fetchKitchenBoardClient(restaurant.slug, { signal, scope });
      applyKitchenBoard(board);
    };

    // Prep timeout path must own its AbortSignal — do not coalesce into the shared gate.
    if (opts?.signal) {
      try {
        await pullOnce(opts.signal);
      } catch (err) {
        throw err;
      }
      return;
    }

    const gate = boardRefreshGate.current;
    if (gate.inflight) {
      gate.queued = true;
      try {
        await gate.inflight;
      } catch {
        // Shared doorbell path never throws to callers.
      }
      return;
    }

    const run = (async () => {
      try {
        await pullOnce();
      } catch (err) {
        const kind = classifyStaffBoardFetchFailure(err);
        console.error('[kitchen-screen] board refresh failed', kind, err);
        if (kind === 'unauthorized') void handleSignOut();
      } finally {
        gate.inflight = null;
        if (gate.queued) {
          gate.queued = false;
          void refreshKitchenBoard({ scope: 'live' });
        }
      }
    })();
    gate.inflight = run;
    await run;
  }, [applyKitchenBoard, handleSignOut, isDemo, restaurant.slug]);

  const reconcileKitchenBoardFull = useCallback(() => {
    void refreshKitchenBoard({ scope: 'full' });
  }, [refreshKitchenBoard]);

  const refreshKitchenBoardLive = useCallback(() => {
    void refreshKitchenBoard({ scope: 'live' });
  }, [refreshKitchenBoard]);

  // Keep mount reconcile enabled: it seeds prevPendingLineKeys for the first
  // new-order chime, recovers when SSR loadKitchenBoardInitial swallows an error,
  // and catches orders placed before Realtime subscribes.
  useRestaurantStaffEntryReconcile(
    !isDemo,
    reconcileKitchenBoardFull,
    undefined,
    true,
  );

  // Local clock for effective ready display — no API poll.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const postPrep = useCallback(async (
    printStationId: string,
    selections: Array<{ order_id: string; item_index: number }>,
    opts?: { deferRefresh?: boolean },
  ): Promise<boolean> => {
    setError(null);
    try {
      if (isDemo) {
        setOrders((prev) => applyDemoPrep(prev, selections));
        return true;
      }
      const signal = kitchenPrepRequestSignal();
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/staff/kitchen/prep`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ print_station_id: printStationId, selections }),
          signal,
        },
      );
      if (!res.ok) {
        if (classifyStaffBoardFetchFailure(res.status) === 'unauthorized') {
          void handleSignOut();
          return false;
        }
        setError(res.status === 409 ? t.conflict : t.prepFailed);
        if (res.status === 409) await refreshKitchenBoard({ signal });
        return false;
      }
      if (!opts?.deferRefresh) {
        await refreshKitchenBoard({ signal });
      }
      return true;
    } catch (err) {
      if (isKitchenPrepRequestTimeout(err)) {
        console.warn('[kitchen-screen] prep request timed out');
      }
      setError(t.prepFailed);
      return false;
    }
  }, [handleSignOut, isDemo, refreshKitchenBoard, restaurant.slug, t]);

  const prepTrays = useKitchenPrepTrays({
    stationIds: paneStationIds,
    linesByStation,
    t,
    postPrep,
    refreshBoard: isDemo ? undefined : () => refreshKitchenBoard(),
  });

  const openDishDetail = useCallback(
    (menuItemId: string, orderItem: KitchenBoardLine['item']) => {
      setDetailEntry(
        resolveKitchenBoardDishCatalogEntry({
          menuItemId,
          catalogById: menuCatalogById,
          orderItem,
        }),
      );
    },
    [menuCatalogById],
  );

  const { trayFor } = prepTrays;
  const sharedTraySections = useMemo<PrepTraySection[]>(() => {
    if (!sharedTray) return [];
    return paneStationIds.map((stationId) => {
      const station = stationById.get(stationId)!;
      const { workbench } = partitionStationLines(linesByStation.get(stationId) ?? []);
      return {
        stationId,
        title: getPrintStationDisplayName(station, lang),
        cards: buildPrepTrayCards(workbench, trayFor(stationId), nowMs),
      };
    });
  }, [sharedTray, paneStationIds, stationById, linesByStation, trayFor, nowMs, lang]);

  const runSharedPrep = async () => {
    const batches = collectStationPrepBatches(paneStationIds, linesByStation, prepTrays.trays);
    const failed = await prepTrays.runPrep(batches, 'tray');
    if (failed.length > 0 && batches.length > 1) {
      setError(
        t.prepFailedStations.replace(
          '{names}',
          failed
            .map((id) => {
              const station = stationById.get(id);
              return station ? getPrintStationDisplayName(station, lang) : id;
            })
            .join(' · '),
        ),
      );
    }
  };

  const postPrint = async (
    printStationId: string,
    selections: Array<{ order_id: string; item_index: number }>,
  ): Promise<boolean> => {
    setError(null);
    setPrintBusyStationIds((prev) => new Set(prev).add(printStationId));
    try {
      if (isDemo) {
        return true;
      }
      const signal = kitchenPrepRequestSignal();
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/staff/kitchen/print`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ print_station_id: printStationId, selections }),
          signal,
        },
      );
      if (!res.ok) {
        if (classifyStaffBoardFetchFailure(res.status) === 'unauthorized') {
          void handleSignOut();
          return false;
        }
        setError(t.printFailed);
        if (res.status === 409) await refreshKitchenBoard({ signal });
        return false;
      }
      return true;
    } catch (err) {
      if (isKitchenPrepRequestTimeout(err)) {
        console.warn('[kitchen-screen] print request timed out');
      }
      setError(t.printFailed);
      return false;
    } finally {
      setPrintBusyStationIds((prev) => {
        const next = new Set(prev);
        next.delete(printStationId);
        return next;
      });
    }
  };

  const maximized = maximizedStationId != null;
  const visiblePanes = maximized
    ? paneStationIds.filter((id) => id === maximizedStationId)
    : paneStationIds;

  const renderPane = (stationId: string) => {
    const station = stationById.get(stationId)!;
    return (
      <KitchenStationPane
        key={stationId}
        stationName={getPrintStationDisplayName(station, lang)}
        lines={linesByStation.get(stationId) ?? []}
        nowMs={nowMs}
        timeZone={restaurant.timezone}
        readyAfterMinutes={readyAfterMinutes}
        lang={lang}
        menuCatalogById={menuCatalogById}
        maximized={maximizedStationId === stationId}
        canMaximize={paneStationIds.length > 1}
        onToggleMaximize={() =>
          setMaximizedStationId((prev) => (prev === stationId ? null : stationId))
        }
        tray={prepTrays.trayFor(stationId)}
        onTrayChange={(fn) => prepTrays.updateTray(stationId, fn)}
        showTray={!sharedTray}
        prepInFlightKeys={prepTrays.prepInFlightKeys}
        onRunPrep={(lines, source) => prepTrays.runPrep([{ stationId, lines }], source)}
        bottomRailOpen={prepTrays.railOpenStations.has(stationId)}
        onBottomRailOpenChange={(open) => prepTrays.setRailOpen(stationId, open)}
        onOpenDishDetail={openDishDetail}
        onPrint={(selections) => postPrint(stationId, selections)}
        printBusy={printBusyStationIds.has(stationId)}
      />
    );
  };

  const settingsMenu = (
    <PersonalSettingsMenu
      roleLabel={roleLabel}
      logoutLabel={exitLabel}
      onSignOut={() => void handleSignOut()}
      confirmSignOut={confirmBeforeSignOut}
      compact
      allowChangePassword={!isDemo}
      showSwitchStore={showSwitchStore}
      printAgentDevicesUrl={restaurantApiPath(restaurant.slug, '/print-agent/devices')}
    />
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden overscroll-x-none bg-brand-bg">
      {!isDemo ? (
        <KitchenScreenRealtime
          supabase={supabase}
          restaurantId={restaurant.id}
          screenId={screen.id}
          onRefresh={refreshKitchenBoardLive}
        />
      ) : null}

      {/* Split mode only: thin kitchen chrome (no dashboard nav). Maximize hides this entirely. */}
      {!maximized ? (
        <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-brand-border/70 bg-brand-card px-3 py-2">
          {isDemo ? (
            <>
              <h1 className="shrink-0 font-heading text-2xl text-brand-ink">{screen.name}</h1>
              <p className="min-w-0 flex-1 truncate text-lg text-brand-text-muted">{demoText.step}</p>
              <Link href="/demo/menu" className="text-lg text-brand-text-muted hover:text-brand-text">
                {demoText.openCustomer}
              </Link>
              <Link href="/demo/waiter" className="text-lg text-brand-text-muted hover:text-brand-text">
                {demoText.openWaiter}
              </Link>
              <Link href="/demo" className="text-lg text-brand-text-muted hover:text-brand-text">
                {demoText.backHub}
              </Link>
            </>
          ) : (
            <>
              <Link
                href={`/${restaurant.slug}/kitchen`}
                className="shrink-0 text-lg text-brand-text-muted hover:text-brand-text"
              >
                ← {t.backToScreens}
              </Link>
              <h1 className="min-w-0 flex-1 truncate font-heading text-2xl text-brand-ink">
                {screen.name}
              </h1>
            </>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <SoundAlertToggle
              size="lg"
              checked={soundEnabled}
              onChange={(next) => {
                setSoundEnabled(next);
                saveKitchenSoundEnabled(next);
                // User gesture: unlock shared AudioContext so later Realtime chimes can play.
                unlockStaffAlertSound();
                if (next) playStaffAlertChime();
              }}
              label={t.soundLabel}
              onTest={() => {
                unlockStaffAlertSound();
                playStaffAlertChime();
              }}
            />
            {settingsMenu}
          </div>
        </header>
      ) : null}

      {error ? (
        <div className="shrink-0 mesa-alert-warning px-4 py-2 text-lg">{error}</div>
      ) : null}

      <div
        className={`flex min-h-0 flex-1 flex-col overflow-hidden ${maximized ? 'p-0' : 'p-2'}`}
      >
        {visiblePanes.length === 0 ? (
          <p className="py-16 text-center text-2xl text-brand-text-muted">{t.noLines}</p>
        ) : sharedTray ? (
          <div className="mesa-kitchen-board">
            <div className="mesa-kitchen-board-shared">
              <div
                className="mesa-kitchen-board-panes"
                style={
                  {
                    '--mesa-kitchen-pane-cols': visiblePanes.length,
                    '--mesa-kitchen-pane-cols-narrow': Math.min(2, visiblePanes.length),
                  } as CSSProperties
                }
              >
                {visiblePanes.map(renderPane)}
              </div>
              <div
                className="mesa-kitchen-board-tray"
                data-empty={sharedTraySections.some((section) => section.cards.length > 0) ? undefined : ''}
                style={
                  { '--mesa-kitchen-tray-width': sharedTrayWidth(paneStationIds.length) } as CSSProperties
                }
              >
                <KitchenPrepTray
                  sections={sharedTraySections}
                  t={t}
                  prepLocked={prepTrays.prepInFlightKeys.size > 0}
                  thumbFor={(card) =>
                    resolveKitchenBoardDishThumb({
                      menuItemId: card.menuItemId,
                      catalogById: menuCatalogById,
                      orderItem: card.seedLine.item,
                    })
                  }
                  onOpenDetail={(card) => openDishDetail(card.menuItemId, card.seedLine.item)}
                  onToggleChip={(key) =>
                    prepTrays.updateTrayKeys([key], ([k], prev) => toggleTrayChip(k, prev))
                  }
                  onSetCard={(keys, on) =>
                    prepTrays.updateTrayKeys(keys, (ks, prev) => setTrayKeysSelected(ks, on, prev))
                  }
                  onRemoveKeys={(keys) =>
                    prepTrays.updateTrayKeys(keys, (ks, prev) => removeTrayKeys(ks, prev))
                  }
                  onPrep={() => void runSharedPrep()}
                />
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`grid min-h-0 min-w-0 flex-1 ${maximized ? 'gap-0' : 'gap-2'} ${kitchenPaneGridClass(visiblePanes.length)}`}
          >
            {visiblePanes.map(renderPane)}
          </div>
        )}
      </div>

      <KitchenMenuItemDetailModal
        open={detailEntry != null}
        entry={detailEntry}
        lang={lang}
        flavorHintsEnabled={flavorHintsEnabled}
        labels={{
          detailConfirm: t.detailConfirm,
          detailDescriptionEmpty: t.detailDescriptionEmpty,
          detailAllergensTitle: t.detailAllergensTitle,
          detailAllergensUnmarked: t.detailAllergensUnmarked,
          detailVegetarianBadge: t.detailVegetarianBadge,
        }}
        onClose={() => setDetailEntry(null)}
      />
    </div>
  );
}
