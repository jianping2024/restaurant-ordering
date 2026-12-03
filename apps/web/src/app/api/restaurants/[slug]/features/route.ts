import { NextResponse } from 'next/server';
import { isDbMigrationRequiredError } from '@/lib/db-migration-error';
import {
  OPERATION_LOG_RETENTION_DAYS_MAX,
  OPERATION_LOG_RETENTION_DAYS_MIN,
  resolveOperationLogRetentionDays,
} from '@/lib/operation-logs/retention-days';
import {
  featureFlagsPatchTouchesNonPrintSettings,
  featureFlagsPatchTouchesPrintSettings,
  mergeRestaurantFeatureFlagsJsonb,
  normalizeRestaurantFeatureFlags,
  parseFeatureFlagsPatch,
  parsePrintAgentCredentialTtlDaysPatch,
  resolvePrintAgentCredentialTtlDays,
} from '@/lib/restaurant-features';
import { can } from '@/lib/permissions/can';

import {
  isStationSlipShowCategoryGroupEnabled,
  parseStationSlipShowCategoryGroupPatch,
  kitchenReadyAfterMinutesFromConfig,
  parseKitchenReadyAfterMinutesPatch,
  resolveKitchenReadyAfterMinutes,
} from '@/lib/print-agent-config';
import { mergeStoredPrintAgentConfig } from '@/lib/print-agent-config-patch-server';
import {
  parseSushiRoundSettingsFromRestaurantRow,
  parseSushiRoundSettingsPatch,
  sushiRoundSettingsToApiJson,
  type SushiRoundSettings,
} from '@/lib/table-order-round/settings';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseTakeawayVatRatePatch, resolveTakeawayVatRate } from '@/lib/checkout-takeaway';
import { assertCanDisableTakeawayOrdering } from '@/lib/instore-takeaway-server';
import {
  isRestaurantFeatureEnabled,
  isRestaurantSuspended,
  isSushiBuffetMode,
} from '@mesa/shared';
import { requirePermission, requireRestaurantPrincipal } from '@/lib/permissions/require';
import { computePremiumLockedFeatureKeys, loadRestaurantProEntitledKeys } from '@/lib/premium/access';
import { invalidateCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import { isPrintLocale, normalizePrintLocale } from '@/lib/i18n';
import type { PermissionKey } from '@/lib/permissions/registry';
import {
  ORDER_COOLDOWN_SECONDS_MAX,
  ORDER_COOLDOWN_SECONDS_MIN,
} from '@/lib/order-submit-cooldown-client';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { guestOrderStopToDbJson, parseGuestOrderStopPatch } from '@/lib/guest-order-stop';
import { guestOrderStopSettingsFromRow } from '@/lib/guest-order-stop-server';

export const runtime = 'nodejs';

const SUSHI_ROUND_SELECT =
  'sushi_round_ordering_enabled, sushi_per_person_per_round_cap, sushi_round_confirm_timeout_seconds, sushi_round_cooldown_seconds, sushi_menu_vegetarian_filter_enabled, sushi_menu_allergen_filter_enabled';

function featureSettingsResponse(input: {
  featureFlags: unknown;
  printAgentConfig: unknown;
  orderCooldownSeconds: unknown;
  operationLogRetentionDays: unknown;
  takeawayVatRate: unknown;
  guestOrderStop: unknown;
  printLocale: string | null | undefined;
  sushiRoundSettings: SushiRoundSettings;
}) {
  return {
    flags: normalizeRestaurantFeatureFlags(input.featureFlags),
    credentialTtlDays: resolvePrintAgentCredentialTtlDays(input.printAgentConfig),
    stationSlipShowCategoryGroup: isStationSlipShowCategoryGroupEnabled(input.printAgentConfig),
    kitchenReadyAfterMinutes: kitchenReadyAfterMinutesFromConfig(input.printAgentConfig),
    orderCooldownSeconds: Math.max(
      ORDER_COOLDOWN_SECONDS_MIN,
      Math.min(
        ORDER_COOLDOWN_SECONDS_MAX,
        Number(input.orderCooldownSeconds ?? ORDER_COOLDOWN_SECONDS_MIN),
      ),
    ),
    operationLogRetentionDays: resolveOperationLogRetentionDays(input.operationLogRetentionDays),
    takeawayVatRate: resolveTakeawayVatRate(input.takeawayVatRate),
    guestOrderStop: guestOrderStopSettingsFromRow({
      guest_order_stop: input.guestOrderStop,
    }),
    printLocale: normalizePrintLocale(input.printLocale),
    ...sushiRoundSettingsToApiJson(input.sushiRoundSettings),
  };
}

function parsePrintLocalePatch(body: unknown): 'pt' | 'en' | 'zh' | undefined | null {
  if (!body || typeof body !== 'object' || !('printLocale' in body)) return undefined;
  const raw = (body as { printLocale?: unknown }).printLocale;
  if (typeof raw !== 'string' || !isPrintLocale(raw)) return null;
  return raw;
}

function parseOrderCooldownSecondsPatch(body: unknown): number | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const raw = (body as Record<string, unknown>).orderCooldownSeconds;
  if (raw === undefined) return undefined;

  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;

  const rounded = Math.round(n);
  if (
    rounded < ORDER_COOLDOWN_SECONDS_MIN ||
    rounded > ORDER_COOLDOWN_SECONDS_MAX ||
    !Number.isInteger(rounded)
  ) {
    return null;
  }

  return rounded;
}

function parseOperationLogRetentionDaysPatch(body: unknown): number | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const raw = (body as Record<string, unknown>).operationLogRetentionDays;
  if (raw === undefined) return undefined;

  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;

  const rounded = Math.round(n);
  if (
    rounded < OPERATION_LOG_RETENTION_DAYS_MIN ||
    rounded > OPERATION_LOG_RETENTION_DAYS_MAX ||
    !Number.isInteger(rounded)
  ) {
    return null;
  }

  return rounded;
}

export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const permission: PermissionKey = 'settings.features.manage';
  const auth = await requirePermission(permission, storeId);
  if (auth instanceof NextResponse) return auth;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data, error } = await admin
    .from('restaurants')
    .select(
      `feature_flags, print_agent_config, order_cooldown_seconds, operation_log_retention_days, takeaway_vat_rate, guest_order_stop, print_locale, ${SUSHI_ROUND_SELECT}`,
    )
    .eq('id', auth.restaurantId)
    .maybeSingle();

  if (error) {
    if (isDbMigrationRequiredError(error)) {
      return NextResponse.json({ error: 'migration_required' }, { status: 503 });
    }
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }

  return NextResponse.json(
    featureSettingsResponse({
      featureFlags: data?.feature_flags,
      printAgentConfig: data?.print_agent_config,
      orderCooldownSeconds: data?.order_cooldown_seconds,
      operationLogRetentionDays: data?.operation_log_retention_days,
      takeawayVatRate: data?.takeaway_vat_rate,
      guestOrderStop: data?.guest_order_stop,
      printLocale: data?.print_locale,
      sushiRoundSettings: parseSushiRoundSettingsFromRestaurantRow(data ?? undefined),
    }),
  );
}

export async function PATCH(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const patch = parseFeatureFlagsPatch(body);
  const credentialTtlDays = parsePrintAgentCredentialTtlDaysPatch(body);
  const stationSlipShowCategoryGroup = parseStationSlipShowCategoryGroupPatch(body);
  const kitchenReadyAfterMinutes = parseKitchenReadyAfterMinutesPatch(body);
  const orderCooldownSeconds = parseOrderCooldownSecondsPatch(body);
  const operationLogRetentionDays = parseOperationLogRetentionDaysPatch(body);
  const takeawayVatRate = parseTakeawayVatRatePatch(body);
  const printLocale = parsePrintLocalePatch(body);
  const guestOrderStop = parseGuestOrderStopPatch(body);
  const sushiRoundParsed = parseSushiRoundSettingsPatch(body);
  if (!sushiRoundParsed.ok) {
    return NextResponse.json({ error: sushiRoundParsed.error }, { status: 400 });
  }
  const sushiRoundPatch = sushiRoundParsed.patch;
  if (
    !patch &&
    credentialTtlDays === undefined &&
    stationSlipShowCategoryGroup === undefined &&
    orderCooldownSeconds === undefined &&
    operationLogRetentionDays === undefined &&
    takeawayVatRate === undefined &&
    printLocale === undefined &&
    kitchenReadyAfterMinutes === undefined &&
    guestOrderStop === undefined &&
    !sushiRoundPatch
  ) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  if (credentialTtlDays === null) {
    return NextResponse.json({ error: 'invalid_credential_ttl_days' }, { status: 400 });
  }
  if (stationSlipShowCategoryGroup === null) {
    return NextResponse.json({ error: 'invalid_station_slip_show_category_group' }, { status: 400 });
  }
  if (orderCooldownSeconds === null) {
    return NextResponse.json({ error: 'invalid_order_cooldown_seconds' }, { status: 400 });
  }
  if (operationLogRetentionDays === null) {
    return NextResponse.json({ error: 'invalid_operation_log_retention_days' }, { status: 400 });
  }
  if (printLocale === null) {
    return NextResponse.json({ error: 'invalid_print_locale' }, { status: 400 });
  }
  if (takeawayVatRate === null) {
    return NextResponse.json({ error: 'invalid_takeaway_vat_rate' }, { status: 400 });
  }
  if (kitchenReadyAfterMinutes === null) {
    return NextResponse.json({ error: 'invalid_kitchen_ready_after_minutes' }, { status: 400 });
  }
  if (guestOrderStop === null) {
    return NextResponse.json({ error: 'invalid_guest_order_stop' }, { status: 400 });
  }

  const needsPrintSettings =
    (patch != null && featureFlagsPatchTouchesPrintSettings(patch)) ||
    credentialTtlDays !== undefined ||
    stationSlipShowCategoryGroup !== undefined ||
    printLocale !== undefined;
  const needsFeatureSettings =
    (patch != null && featureFlagsPatchTouchesNonPrintSettings(patch)) ||
    kitchenReadyAfterMinutes !== undefined ||
    orderCooldownSeconds !== undefined ||
    operationLogRetentionDays !== undefined ||
    takeawayVatRate !== undefined ||
    guestOrderStop !== undefined ||
    Boolean(sushiRoundPatch);

  const loaded = await requireRestaurantPrincipal(storeId);
  if (loaded instanceof NextResponse) return loaded;
  if (
    needsPrintSettings &&
    !can(loaded.capabilities, 'settings.print_assistant.manage')
  ) {
    return NextResponse.json(
      { error: 'forbidden', permission: 'settings.print_assistant.manage' satisfies PermissionKey },
      { status: 403 },
    );
  }
  if (needsFeatureSettings && !can(loaded.capabilities, 'settings.features.manage')) {
    return NextResponse.json(
      { error: 'forbidden', permission: 'settings.features.manage' satisfies PermissionKey },
      { status: 403 },
    );
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data: row, error: readError } = await admin
    .from('restaurants')
    .select(
      `feature_flags, print_agent_config, order_cooldown_seconds, operation_log_retention_days, takeaway_vat_rate, guest_order_stop, print_locale, buffet_service_mode, suspended_at, plan, pro_valid_until, license_valid_until, ${SUSHI_ROUND_SELECT}`,
    )
    .eq('id', loaded.restaurantId)
    .maybeSingle();

  if (readError) {
    if (isDbMigrationRequiredError(readError)) {
      return NextResponse.json({ error: 'migration_required' }, { status: 503 });
    }
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }

  if (row?.suspended_at && isRestaurantSuspended(row.suspended_at)) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  if (
    patch &&
    patch.takeaway_ordering === false &&
    isRestaurantFeatureEnabled(row?.feature_flags, 'takeaway_ordering')
  ) {
    const gate = await assertCanDisableTakeawayOrdering(admin, loaded.restaurantId);
    if (!gate.ok) {
      return NextResponse.json({ error: gate.error }, { status: 409 });
    }
  }

  if (patch && row) {
    const locked = computePremiumLockedFeatureKeys(
      row,
      await loadRestaurantProEntitledKeys(loaded.restaurantId),
    );
    // Only turning a locked toggle on is refused; an expired store can still save other settings.
    const blocked = locked.find(
      (key) => patch[key] === true && !isRestaurantFeatureEnabled(row.feature_flags, key),
    );
    if (blocked) {
      return NextResponse.json({ error: 'pro_required', feature: blocked }, { status: 403 });
    }
  }

  const nextFlags = patch
    ? normalizeRestaurantFeatureFlags(
        mergeRestaurantFeatureFlagsJsonb(row?.feature_flags, patch),
      )
    : normalizeRestaurantFeatureFlags(row?.feature_flags);
  const nextConfig =
    credentialTtlDays !== undefined ||
    stationSlipShowCategoryGroup !== undefined ||
    kitchenReadyAfterMinutes !== undefined
      ? mergeStoredPrintAgentConfig(row?.print_agent_config, {
          ...(credentialTtlDays !== undefined ? { credential_ttl_days: credentialTtlDays } : {}),
          ...(stationSlipShowCategoryGroup !== undefined
            ? { station_slip_show_category_group: stationSlipShowCategoryGroup }
            : {}),
          ...(kitchenReadyAfterMinutes !== undefined
            ? {
                kitchen_ready_after_minutes: resolveKitchenReadyAfterMinutes(
                  kitchenReadyAfterMinutes,
                ),
              }
            : {}),
        })
      : undefined;

  const updatePayload: {
    feature_flags?: Record<string, unknown>;
    print_agent_config?: unknown;
    order_cooldown_seconds?: number;
    operation_log_retention_days?: number;
    takeaway_vat_rate?: number;
    guest_order_stop?: ReturnType<typeof guestOrderStopToDbJson>;
    print_locale?: 'pt' | 'en' | 'zh';
    sushi_round_ordering_enabled?: boolean;
    sushi_per_person_per_round_cap?: number;
    sushi_round_confirm_timeout_seconds?: number;
    sushi_round_cooldown_seconds?: number;
    sushi_menu_vegetarian_filter_enabled?: boolean;
    sushi_menu_allergen_filter_enabled?: boolean;
  } = {};
  if (patch) {
    updatePayload.feature_flags = mergeRestaurantFeatureFlagsJsonb(row?.feature_flags, patch);
  }
  if (nextConfig) updatePayload.print_agent_config = nextConfig;
  if (orderCooldownSeconds !== undefined) {
    updatePayload.order_cooldown_seconds = orderCooldownSeconds;
  }
  if (operationLogRetentionDays !== undefined) {
    updatePayload.operation_log_retention_days = operationLogRetentionDays;
  }
  if (takeawayVatRate !== undefined) {
    updatePayload.takeaway_vat_rate = takeawayVatRate;
  }
  if (guestOrderStop !== undefined) {
    updatePayload.guest_order_stop = guestOrderStopToDbJson(guestOrderStop);
  }
  if (printLocale !== undefined && printLocale !== null) {
    updatePayload.print_locale = printLocale;
  }
  // Classic buffet mode: ignore sushi round writes (UI hides the card; keep stored values).
  const effectiveSushiRoundPatch = isSushiBuffetMode(row?.buffet_service_mode)
    ? sushiRoundPatch
    : undefined;
  if (effectiveSushiRoundPatch) {
    if (effectiveSushiRoundPatch.sushi_round_ordering_enabled !== undefined) {
      updatePayload.sushi_round_ordering_enabled =
        effectiveSushiRoundPatch.sushi_round_ordering_enabled;
    }
    if (effectiveSushiRoundPatch.sushi_per_person_per_round_cap !== undefined) {
      updatePayload.sushi_per_person_per_round_cap =
        effectiveSushiRoundPatch.sushi_per_person_per_round_cap;
    }
    if (effectiveSushiRoundPatch.sushi_round_confirm_timeout_seconds !== undefined) {
      updatePayload.sushi_round_confirm_timeout_seconds =
        effectiveSushiRoundPatch.sushi_round_confirm_timeout_seconds;
    }
    if (effectiveSushiRoundPatch.sushi_round_cooldown_seconds !== undefined) {
      updatePayload.sushi_round_cooldown_seconds =
        effectiveSushiRoundPatch.sushi_round_cooldown_seconds;
    }
    if (effectiveSushiRoundPatch.sushi_menu_vegetarian_filter_enabled !== undefined) {
      updatePayload.sushi_menu_vegetarian_filter_enabled =
        effectiveSushiRoundPatch.sushi_menu_vegetarian_filter_enabled;
    }
    if (effectiveSushiRoundPatch.sushi_menu_allergen_filter_enabled !== undefined) {
      updatePayload.sushi_menu_allergen_filter_enabled =
        effectiveSushiRoundPatch.sushi_menu_allergen_filter_enabled;
    }
  }

  if (Object.keys(updatePayload).length > 0) {
    const { error } = await admin
      .from('restaurants')
      .update(updatePayload)
      .eq('id', loaded.restaurantId);

    if (error) {
      if (isDbMigrationRequiredError(error)) {
        return NextResponse.json({ error: 'migration_required' }, { status: 503 });
      }
      return NextResponse.json({ error: 'update_failed', message: error.message }, { status: 500 });
    }
  }

  if (
    (patch?.menu_dish_video_enabled !== undefined &&
      patch.menu_dish_video_enabled !==
        isRestaurantFeatureEnabled(row?.feature_flags, 'menu_dish_video_enabled')) ||
    (patch?.menu_dish_list_video_enabled !== undefined &&
      patch.menu_dish_list_video_enabled !==
        isRestaurantFeatureEnabled(row?.feature_flags, 'menu_dish_list_video_enabled'))
  ) {
    // Guest catalog strips/keeps video urls + list-motion gate — refresh it now.
    await invalidateCustomerMenuCatalog(loaded.restaurantId);
  }

  const nextOrderCooldownSeconds =
    orderCooldownSeconds ??
    Number(row?.order_cooldown_seconds ?? ORDER_COOLDOWN_SECONDS_MIN);
  const nextOperationLogRetentionDays = resolveOperationLogRetentionDays(
    operationLogRetentionDays ?? row?.operation_log_retention_days,
  );
  const nextSushiRound: SushiRoundSettings = {
    ...parseSushiRoundSettingsFromRestaurantRow(row ?? undefined),
    ...(effectiveSushiRoundPatch ?? {}),
  };

  return NextResponse.json({
    ok: true,
    ...featureSettingsResponse({
      featureFlags: nextFlags,
      printAgentConfig: nextConfig ?? row?.print_agent_config,
      orderCooldownSeconds: nextOrderCooldownSeconds,
      operationLogRetentionDays: nextOperationLogRetentionDays,
      takeawayVatRate: takeawayVatRate ?? row?.takeaway_vat_rate,
      guestOrderStop:
        guestOrderStop !== undefined
          ? guestOrderStopToDbJson(guestOrderStop)
          : row?.guest_order_stop,
      printLocale: printLocale ?? row?.print_locale,
      sushiRoundSettings: nextSushiRound,
    }),
  });
}
