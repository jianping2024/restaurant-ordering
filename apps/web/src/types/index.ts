// ============================================================
// 全局类型定义
// ============================================================

export type { RestaurantTable, RestaurantTableRow } from '@/lib/restaurant-tables';
import type { RestaurantTimeZone } from '@/lib/zoned-time';
import type { BuffetServiceMode } from '@mesa/shared';
import type { BillCoupon } from '@/lib/coupons/bill-coupons';
export type { BuffetServiceMode };

export type Plan = 'basic' | 'pro';
export type OrderStatus = 'pending' | 'cooking' | 'done';
/** pending→cooking(备餐)→ready(已出餐, often display-only)→done(已上桌); voided */
export type OrderItemStatus = 'pending' | 'cooking' | 'ready' | 'done' | 'voided';
export type SessionStatus = 'open' | 'billing' | 'closed';
export type Category = string;
export type SplitMode = 'whole_table' | 'even' | 'by_item';
export type BillStatus = 'pending' | 'confirmed' | 'requested' | 'paid' | 'cancelled';
/** Customer/menu UI language — same set as dashboard {@link UILanguage}. */
export type Language = 'pt' | 'en' | 'zh' | 'es' | 'fr' | 'de';
export type DishFeedbackVote = 'up' | 'down';
export type StaffAccountRole = 'kitchen' | 'waiter' | 'cashier' | 'frontdesk' | 'owner' | 'custom';

export interface RestaurantStaffAccount {
  id: string;
  restaurant_id: string;
  user_id: string;
  role_id: string;
  role_name: string;
  /** RLS coarse label (preset key or `custom`). */
  role: string;
  display_name: string;
  login_name: string;
  /** Stores this account belongs to (account-level; ≥2 = multi-store account). */
  store_count: number;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
}

export type PrintJobType = 'order_receipt' | 'station_ticket' | 'pre_bill';
export type PrintJobStatus = 'pending' | 'processing' | 'done' | 'failed';

/** Dashboard / API list row (no full payload). */
export interface PrintJobSummary {
  id: string;
  type: PrintJobType;
  status: PrintJobStatus;
  created_at: string;
  error_message: string | null;
  /** From generated column `table_display` when present. */
  table_display?: string | null;
  table_id?: string | null;
}

export interface PrintStation {
  id: string;
  restaurant_id: string;
  name_pt: string;
  name_en?: string | null;
  name_zh?: string | null;
  sort_order: number;
  created_at: string;
  /** Kitchen screen workflow for this station (plan: station-kitchen-screens). */
  kitchen_enabled?: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  logo_url?: string;
  /** Guest storefront cover image URL. */
  cover_url?: string | null;
  address?: string;
  phone?: string;
  geo_latitude?: number | null;
  geo_longitude?: number | null;
  /** Sole restaurant wall-clock zone — see `zoned-time` RESTAURANT_TIMEZONES. */
  timezone: RestaurantTimeZone;
  /** Guest-facing weekly hours JSON (restaurant-zone wall clock) — see `restaurant-business-hours`. */
  business_hours?: unknown;
  /** Guest storefront intro { pt, en, zh }. */
  storefront_intro?: unknown;
  /** Max distance (m) from restaurant coords for customer orders; default 500. */
  order_radius_meters?: number;
  /** Min seconds between two customer add-to-cart submissions; default 5. */
  order_cooldown_seconds?: number;
  /** Operation log retention in calendar days; default 7, range 7-90. */
  operation_log_retention_days?: number;
  plan: Plan;
  /** Pro membership expiry (UTC); null with plan=pro means no pro expiry. */
  pro_valid_until?: string | null;
  /** bcrypt hash; never send to browser */
  kitchen_password?: string;
  waiter_password?: string;
  /** Ticket / station_ticket payload locale (pt = pt-PT semantics); default pt */
  print_locale?: 'zh' | 'en' | 'pt';
  country_code?: string;
  /** Restaurant local time: Friday at/after this → weekend buffet pricing; null = off. */
  buffet_friday_weekend_from?: string | null;
  /**
   * classic = unlimited menu after open; sushi = optional per-person limits + overage price.
   * Set only via Ops (create / restaurant edit); dashboard is read-only.
   * See `@mesa/shared` buffet-service-mode.
   */
  buffet_service_mode?: BuffetServiceMode;
  /** Owner toggles for optional product modules; see `src/lib/restaurant-features.ts`. */
  feature_flags?: Record<string, boolean> | null;
  /** Platform license clock (Lisbon end-of-day); null = unlimited. */
  license_valid_until?: string | null;
  suspended_at?: string | null;
  suspension_reason?: string | null;
  created_at: string;
}

/** Owner settings form (password hashes excluded). */
export type RestaurantSettingsProfile = Pick<
  Restaurant,
  | 'id'
  | 'name'
  | 'slug'
  | 'logo_url'
  | 'cover_url'
  | 'address'
  | 'phone'
  | 'geo_latitude'
  | 'geo_longitude'
  | 'order_radius_meters'
  | 'country_code'
  | 'feature_flags'
  | 'business_hours'
  | 'storefront_intro'
  | 'timezone'
>;

export interface MenuItem {
  id: string;
  restaurant_id: string;
  name_pt: string;
  name_en?: string;
  name_zh?: string;
  description_pt?: string;
  description_en?: string;
  description_zh?: string;
  price: number;
  /**
   * Sushi mode: max included portions per guest (adult+child). Null = unlimited.
   * Requires `over_limit_unit_price` when set.
   */
  per_person_qty_limit?: number | null;
  /** Unit price beyond free allowance; required when `per_person_qty_limit` is set. */
  over_limit_unit_price?: number | null;
  /** VAT / IVA rate in percent (e.g. 23 for 23%). */
  vat_rate: number;
  category: Category;
  category_id?: string | null;
  /** Optional code (max 10) for thermal ticket prefix. */
  item_code?: string | null;
  /** Explicit dish→station routing; empty = inherit category default. */
  print_station_ids?: string[];
  category_en?: Category | null;
  category_zh?: Category | null;
  emoji: string;
  image_url?: string | null;
  /** Smaller Storage object for list/kitchen thumbs; null → callers use image_url. */
  list_image_url?: string | null;
  /** Pro dish motion video (960×720 mp4) for the guest detail hero; set/cleared with rail_video_url + video_effect. */
  video_url?: string | null;
  /** Pro dish motion video (480×360 mp4) for the guest recommended rail poster. */
  rail_video_url?: string | null;
  /** Motion template the staff picked — see `DISH_VIDEO_EFFECTS`. */
  video_effect?: string | null;
  /** Enabled note-preset group ids; guest sees all active presets in these groups. */
  note_preset_group_ids?: string[];
  /** EU allergen codes this dish contains; empty = unmarked (not allergen-free). */
  allergen_codes?: string[];
  /** Display-only flavor hint codes; empty = none shown. Guest UI gated by menu_flavor_hints_enabled. */
  flavor_codes?: string[];
  /**
   * Order-time choice bindings (口味分组): [{ group_id, option_ids[] }].
   * Empty option_ids = all options in group. Guest single-select required per bound group. Not flavor_codes.
   */
  choice_bindings?: import('@/lib/menu-choice-options').MenuChoiceBinding[];
  /**
   * Add-ons (加料) via topping_binding: one category + item subset
   * (empty item_ids = all in category) + required. Null/missing = no add-on step.
   */
  topping_binding?: import('@/lib/menu-topping-binding').MenuToppingBinding | null;
  /** Owner-marked vegetarian; false/missing = not vegetarian. */
  is_vegetarian?: boolean;
  /** Default blocked (calendar_kind, time_slot_id) pairs; empty/missing = served in all slots. */
  blocked_availability?: import('@/lib/menu-time-slot').MenuBlockedAvailabilityEntry[];
  /**
   * In-store takeaway sales role: none | sellable | packaging.
   * docs/instore-takeaway.zh.md
   */
  takeaway_role?: 'none' | 'sellable' | 'takeaway_only' | 'packaging';
  /** Unit price when takeaway_role is sellable or takeaway_only. */
  takeaway_price?: number | null;
  /** Station slip prints name_pt (default true). docs/product/station-slip-multilang-names.zh.md */
  station_print_pt?: boolean;
  /** Station slip prints name_en (default false). */
  station_print_en?: boolean;
  /** Station slip prints name_zh (default false). */
  station_print_zh?: boolean;
  available: boolean;
  sort_order: number;
  created_at: string;
}

export interface MenuCategory {
  id: string;
  restaurant_id: string;
  parent_id?: string | null;
  name_pt: string;
  name_en?: string | null;
  name_zh?: string | null;
  /** Optional code (max 10) for thermal ticket prefix. */
  item_code?: string | null;
  sort_order: number;
  active: boolean;
  created_at: string;
  print_station_id?: string | null;
}

/**
 * `takeaway`: cashier open-price charge (堂食打包费; sole builder `buildTakeawayChargeItem`).
 * `packaging`: in-store takeaway supply line (外卖耗材; UI never shows the English kind name).
 */
export type OrderItemKind = 'menu' | 'buffet_base' | 'takeaway' | 'packaging';

export interface OrderItem {
  id: string;         // menu_item.id, or synthetic e.g. buffet:<uuid>
  name: string;       // 下单快照：写入时等于 name_pt；屏上显示走 resolveMenuItemLocalizedName
  name_pt: string;
  name_en?: string;
  name_zh?: string;
  qty: number;
  note?: string;
  price: number;
  emoji: string;
  /** 缺省视为普通菜品（加餐） */
  kind?: OrderItemKind;
  buffet_id?: string;
  adult_count?: number;
  child_count?: number;
  adult_unit_price?: number;
  child_unit_price?: number;
  price_rule_id?: string;
  /** Snapshot from menu_items.item_code at append time. */
  item_code?: string | null;
  /** Snapshot: sushi per-person free allowance at append time (limited dishes only). */
  per_person_qty_limit?: number | null;
  /** Snapshot: unit price billed beyond the free allowance (pairs with the limit). */
  over_limit_unit_price?: number | null;
  /** Snapshot: root→leaf category item_code path at append time (print label prefix). */
  category_code_path?: string[];
  /** Snapshot of menu_items.station_print_* at append time; missing = legacy single-name slip. */
  station_print_pt?: boolean;
  station_print_en?: boolean;
  station_print_zh?: boolean;
  item_status?: OrderItemStatus; // 菜品级出餐状态
  batch_id?: string; // 同一餐次内的加单批次
  started_at?: string;
  done_at?: string;
  ready_at?: string;
  added_at?: string;
  voided_at?: string;
  void_reason?: string;
  /**
   * Kitchen remake line: not shown on guest ordered list; not billed.
   * See docs/product/station-kitchen-screens.zh.md §9.
   */
  kitchen_remake?: boolean;
  /**
   * Effective station ids for kitchen/print routing (enrich or remake snapshot).
   * Empty/missing + legacy `print_station_id` → treat as single-id list when reading old rows.
   */
  print_station_ids?: string[];
  /** @deprecated Prefer `print_station_ids`. Kept for old order JSON / remake rows. */
  print_station_id?: string | null;
}

export interface KitchenScreen {
  id: string;
  restaurant_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at?: string;
  station_ids: string[];
  /** One prep tray for all stations on this screen (effective only with ≥2 stations). */
  shared_prep_tray: boolean;
}

/**
 * Client → `POST /api/restaurants/{slug}/orders/append` cart line (trusted fields only).
 * Server resolves `menu_item_id` against `menu_items` and builds {@link OrderItem}.
 */
export interface AppendCartLineInput {
  menu_item_id: string;
  qty: number;
  note?: string;
}

/** Request body for guest/waiter order append (see menu-order-append-price-trust.zh.md). */
export interface OrdersAppendRequestBody {
  table_id: string;
  items: AppendCartLineInput[];
  /** UUID — one submit intent; server dedupes per session. */
  client_request_id: string;
  latitude?: number;
  longitude?: number;
  waiter_flow?: boolean;
}

/**
 * Append cart limits (shared with resolve-append-cart-items).
 * Max lines is an abuse ceiling so one submit can cover a full restaurant menu
 * (taste-everything), not a product “max dishes per table” rule.
 */
export const APPEND_CART_MAX_LINES = 1000;
export const APPEND_CART_QTY_MIN = 1;
/** Per-dish qty cap (cart line + append API), product-set 999; dish steppers pass it as `max`. */
export const APPEND_CART_QTY_MAX = 999;
/** Single dish note max length (UI + API); ~3 station-slip wrap lines. */
export const APPEND_CART_NOTE_MAX_LEN = 120;

export function clampAppendCartNote(note: string): string {
  return note.slice(0, APPEND_CART_NOTE_MAX_LEN);
}

/** Sole same-row note merge (cart presets / second 下单 onto the same guest+item). */
export function mergeAppendCartNotes(a: string, b: string): string {
  const left = clampAppendCartNote(a.trim());
  const right = clampAppendCartNote(b.trim());
  if (!left) return right;
  if (!right || left.includes(right)) return left;
  return clampAppendCartNote(`${left}; ${right}`);
}

export interface Buffet {
  id: string;
  restaurant_id: string;
  name: string;
  name_pt?: string | null;
  name_en?: string | null;
  name_zh?: string | null;
  is_active: boolean;
  description: string | null;
  /** IVA percent points for headcount lines (0/6/13/23); default 13. */
  vat_rate: number;
  /** Minimum adults + children to open / keep this buffet (0 = none, max 99). */
  min_guest_count: number;
  created_at: string;
  updated_at: string;
}

export interface BuffetTimeSlot {
  id: string;
  restaurant_id: string;
  name: string;
  name_pt?: string | null;
  name_en?: string | null;
  name_zh?: string | null;
  start_time: string;
  end_time: string;
  weekdays: number[];
  sort_order: number;
  created_at: string;
}

export type BuffetCalendarKind = 'weekday' | 'weekend' | 'holiday' | 'special';

export interface BuffetPriceRule {
  id: string;
  restaurant_id: string;
  buffet_id: string;
  time_slot_id: string;
  calendar_kind: BuffetCalendarKind;
  valid_from: string;
  /** Null = long-term (no end date). */
  valid_to: string | null;
  adult_price: number;
  child_price: number;
  /** Rule sells adult seats (off → adults must be 0; price kept, never shown). */
  adult_enabled: boolean;
  /** Rule sells child seats (off → children must be 0; price kept, never shown). */
  child_enabled: boolean;
  priority: number;
  is_active: boolean;
  note: string | null;
  created_at: string;
}

export interface BuffetCalendarOverride {
  restaurant_id: string;
  on_date: string;
  kind: 'holiday' | 'special';
}

export interface Order {
  id: string;
  restaurant_id: string;
  session_id?: string | null;
  table_id: string;
  display_name: string;
  status: OrderStatus;
  items: OrderItem[];
  total_amount: number;
  created_at: string;
  updated_at: string;
}

export interface SplitPersonItemShare {
  key: string;
  qty_num: number;
  qty_den: number;
  /**
   * Unit (2..5) a fractional share was picked in. Optional — old plans omit it and the
   * denominator stands in. Sole rule: `by-item-fraction-unit`.
   */
  qty_unit_den?: number;
  /** Buffet by-item: adult vs child head pricing. */
  guest_type?: 'adult' | 'child';
  /**
   * Optional atomic ticket id (by-item). Old clients omit — name identity remains.
   * Same `party_id` groups shares onto one collect/print ticket.
   */
  party_id?: string;
  /**
   * Euro amount frozen when this share was collected (paid ticket).
   * Optional — old payloads omit; new path stamps on collect/hydrate.
   */
  locked_amount?: number;
}

export interface SplitPerson {
  name: string;
  /** Stable seat/ticket id (even + by-item). Optional on legacy rows. */
  party_id?: string;
  /** @deprecated Legacy by_item: line keys only (equal split). Prefer item_shares. */
  items?: string[];
  item_shares?: SplitPersonItemShare[];
  amount?: number;
}

export interface SplitResult {
  name: string;
  amount: number;
  paid?: boolean;
  /** Stable seat/ticket id (even + by-item). Optional on legacy rows. */
  party_id?: string;
  items?: { name: string; qty: number; price: number }[];
}

export interface BillSplit {
  id: string;
  restaurant_id: string;
  session_id?: string | null;
  table_id: string;
  display_name: string;
  order_ids: string[];
  split_mode: SplitMode;
  persons: SplitPerson[];
  result: SplitResult[];
  total_amount: number;
  status: BillStatus;
  created_at: string;
  /** Checkout discount percent (0–100) for the whole bill */
  discount_rate?: number;
  discount_reason?: string | null;
  discount_reason_detail?: string | null;
  /** Plan revision (bumped on every write) — optimistic concurrency for individual checkout. */
  revision?: number;
  /**
   * Staff took over checkout (floor 呼叫结账 / by-item hold-open collect).
   * Cleared only by resume_table_session_ordering.
   */
  staff_checkout_requested_at?: string | null;
  /**
   * Staff queue hydrate: by_item ticket call rows only (no phone id).
   * Undefined unless `split_mode === 'by_item'` and calls exist — never attach for whole_table/even.
   */
  individual_tickets?: Array<{
    ticket_key: string;
    name: string;
    state: 'called' | 'unlocked';
  }>;
  /** Coupons selected for this whole-table bill; attached on read, priced against the bill as it is. */
  coupons?: BillCoupon[];
}

export interface FeedbackSession {
  id: string;
  restaurant_id: string;
  session_id: string;
  source: string;
  shown_at: string;
  completed_at?: string | null;
  skipped_at?: string | null;
  created_at: string;
}

export interface DishFeedback {
  id: string;
  restaurant_id: string;
  session_id: string;
  order_id: string;
  menu_item_id: string;
  vote: DishFeedbackVote;
  reasons: string[];
  comment?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TableSession {
  id: string;
  restaurant_id: string;
  table_id: string;
  status: SessionStatus;
  opened_at: string;
  closed_at?: string | null;
  merge_into_session_id?: string | null;
  closed_reason?: string | null;
  closed_by_user_id?: string | null;
  opened_by_user_id?: string | null;
  /** Opener label stamped at open — sole board/history display source. */
  opened_by_name?: string | null;
  /** Stamped at open: dine_in | takeaway (docs/instore-takeaway.zh.md). */
  ordering_channel?: 'dine_in' | 'takeaway';
  /**
   * Read-only: the table's current buffet (SQL `table_session_current_buffet_id`,
   * TS twin `currentTableBuffet`). Prices dishes for this table; never the headcount.
   */
  current_buffet_id?: string | null;
}

// 购物车条目
export interface CartItem {
  /** Stable cart line id (merge/qty by config identity; not menu_item id). */
  lineId: string;
  menuItemId: string;
  name_pt: string;
  name_en?: string;
  name_zh?: string;
  price: number;
  emoji: string;
  qty: number;
  /** Guest free-text note only (chips live in selectedNotePresetIds). */
  note?: string;
  /** Dish-enabled note-preset group ids. */
  notePresetGroupIds?: string[];
  /** Guest chip picks: at most one preset id per group. */
  selectedNotePresetIds?: string[];
  /** Guest choice picks: group_id → option_id (one per bound group). */
  choicePicks?: Record<string, string>;
  /** Guest topping picks with qty (priced side dishes). */
  toppingPicks?: { menuItemId: string; qty: number }[];
}
