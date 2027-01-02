# AI Compact Schema

Purpose: fast database reference for AI coding agents.  
SQL source of truth: `supabase/migrations/20240101000000_initial_schema.sql` (squashed baseline from linked project dump, May 2026). Keep this file aligned when the schema changes.

RLS owner policies use `(select auth.uid())` (InitPlan) — see `20260726120000_rls_auth_uid_initplan.sql`.

## Tables

abnormal_operations (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, type: text [DISCOUNT_APPLIED|ITEM_DELETED|UNPAID_TABLE_CLOSED|GUEST_COUNT_REDUCED], risk_level: text [LOW|MEDIUM|HIGH], status: text [PENDING|CONFIRMED|IGNORED] default PENDING, order_id: uuid FK -> orders.id nullable, session_id: uuid FK -> table_sessions.id nullable, table_id: uuid FK -> restaurant_tables.id nullable, table_name: text nullable, operator_id: uuid FK -> auth.users.id, operator_name: text, operator_role: text, amount_impact: numeric default 0, reason: text, reason_detail: text nullable, before_data: jsonb default {}, after_data: jsonb default {}, owner_note: text nullable, confirmed_by: uuid FK -> auth.users.id nullable, confirmed_at: timestamptz nullable, source_action_id: uuid FK -> operation_logs.id nullable, created_at: timestamptz, updated_at: timestamptz)

operation_logs (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, action_type: text, entity_type: text, entity_id: uuid, operator_id: uuid FK -> auth.users.id, operator_name: text, operator_role: text, before_data: jsonb default {}, after_data: jsonb default {}, reason: text nullable, reason_detail: text nullable, ip_address: text nullable, device_info: text nullable, created_at: timestamptz)

bill_splits (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, order_ids: uuid[], split_mode: text [whole_table|even|by_item|custom], persons: jsonb, result: jsonb, total_amount: numeric, status: text [pending|confirmed|requested|paid|cancelled], staff_checkout_requested_at: timestamptz nullable [staff took over checkout; sole stamp `mark_bill_split_staff_checkout` (TS `markBillSplitStaffCheckout`: floor 呼叫结账 + by-item collect held open; also called from `individual_checkout_apply(unlock)` when the session has collected payment and no called-unpaid ticket remains), cleared by `resume_table_session_ordering`, or by `individual_checkout_apply(unlock)` once no called-unpaid ticket remains and the session has no collected payment], created_at: timestamptz, session_id: uuid FK -> table_sessions.id nullable, table_id: uuid FK -> restaurant_tables.id, display_name: text, customer_nif: text nullable [unused: no reader; always written null; kept for old app versions, drop in a later release], discount_rate: numeric default 0, discount_reason: text nullable, discount_reason_detail: text nullable, revision: integer NOT NULL DEFAULT 0 /* bumped on every UPDATE — optimistic concurrency for individual_checkout_apply */)

session_collected_payments (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, party_id: uuid nullable /* seat/ticket id; authoritative when set — docs/product/checkout-ledger-party-id.zh.md */, person_index: int nullable /* legacy when party_id null */, person_name: text, amount: numeric, gross_amount: numeric NOT NULL CHECK (>= amount) /* menu price this payment covered, before bill discount; written only by confirm RPCs */, bill_split_id: uuid FK -> bill_splits.id nullable, created_by_user_id: uuid FK -> auth.users.id nullable, created_at: timestamptz, payment_method: text nullable [CASH|MULTIBANCO|MIXED — 定稿；迁移前库约束可能仍含旧码], payment_lines: jsonb nullable [定稿待加；MIXED 必填形 [{method,amount},…]；见 docs/product/collect-payment-receipt-iva.zh.md], client_request_id: uuid nullable /* one collect attempt; UNIQUE(restaurant_id, client_request_id) where not null — a retry replays the stored payment */, invoice_ticket_id: uuid FK -> checkout_invoice_tickets.id nullable /* ticket this payment is on; null = collected before tickets existed, cannot be invoiced */, customer_id: uuid FK -> customers.id ON DELETE SET NULL nullable, coupon_amount: numeric(10,2) NOT NULL default 0 /* paid with coupons, on top of `amount`; settled = amount + coupon_amount; at most one row per session > 0 */)
checkout_invoice_tickets (id: uuid PK, restaurant_id: uuid FK -> restaurants.id CASCADE, session_id: uuid FK -> table_sessions.id CASCADE nullable, bill_split_id: uuid FK -> bill_splits.id nullable, online_takeaway_order_id: uuid FK -> online_takeaway_orders.id CASCADE nullable /* unique when not null; CHECK owner_check: either session+bill_split OR online_takeaway_order */, party_id: uuid nullable /* null = whole table or several seats collected together */, lines: jsonb /* CheckoutInvoiceTicketLine[] */, gross_before_discount: numeric, discount_total: numeric, gross_total: numeric CHECK (> 0), payment_method: text [CASH|MULTIBANCO|MIXED], payment_lines: jsonb, created_at: timestamptz; CHECK checkout_invoice_ticket_adds_up; trigger: only empty item_code / vat_rate may be filled in later; written only by the confirm/collect payment RPCs; staff SELECT via checkout.confirm_payment or checkout.sync_bill)
bill_split_ticket_calls (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, bill_split_id: uuid FK -> bill_splits.id, ticket_key: text /* p:{party_id} | n:{lower name} */, name: text, client_id: uuid nullable /* guest phone; null = staff-called; NEVER returned to guests */, state: text [called|unlocked], called_at: timestamptz, updated_at: timestamptz; UNIQUE(bill_split_id, ticket_key); RLS on, no policies — service_role only)
table_checkout_signals (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, kind: text [call|silent], reason: text [call|unlock|update], ticket_key: text nullable, name: text nullable, items: jsonb /* [{key,qty_num,qty_den,amount,name_pt,name_en,name_zh}] call-time notice stamp; legacy rows may omit amount/names */, created_at: timestamptz; anon/authenticated SELECT via table_session_allows_checkout_signals(session_id) SECURITY DEFINER — open|billing|closed (last-pay doorbell after close; do not widen table_session_is_open_or_billing); silent update also from bill_splits_individual_sync on plan/payment change incl. status=paid; in supabase_realtime)

order_append_idempotency (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, client_request_id: uuid, status: text [pending|completed], order_id: uuid FK -> orders.id nullable, batch_id: text nullable, had_done_before: boolean nullable, is_first_order: boolean nullable, line_count: integer nullable, created_at: timestamptz, updated_at: timestamptz, UNIQUE(session_id, client_request_id); RLS on, no anon/auth policies — service_role/admin only)

buffet_calendar_overrides (restaurant_id: uuid PK FK -> restaurants.id, on_date: date PK, kind: text [holiday|special])

buffet_price_rules (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, buffet_id: uuid FK -> buffets.id, time_slot_id: uuid FK -> buffet_time_slots.id, calendar_kind: text [weekday|weekend|holiday|special], valid_from: date, valid_to: date nullable [null = long-term / no end], adult_price: numeric NOT NULL, child_price: numeric NOT NULL /* disabled side keeps its price (never NULL; merge_table_sessions needs both) */, adult_enabled: boolean NOT NULL DEFAULT true, child_enabled: boolean NOT NULL DEFAULT true /* CHECK buffet_price_rules_side_enabled (adult_enabled OR child_enabled); off side headcount must be 0, never shown */, priority: integer, is_active: boolean, note: text nullable, created_at: timestamptz)

buffet_time_slots (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text, name_pt: text nullable, name_en: text nullable, name_zh: text nullable, start_time: time, end_time: time, weekdays: integer[], sort_order: integer, created_at: timestamptz)

buffets (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text, name_pt: text nullable, name_en: text nullable, name_zh: text nullable, is_active: boolean, description: text nullable CHECK (char_length ≤ 40) /* 开台选套餐时给服务员看；顾客端/小票/发票不显示 */, vat_rate: numeric NOT NULL DEFAULT 13 [定稿待加；百分数点，档位同 menu_items；人头费 IVA], min_guest_count: integer NOT NULL DEFAULT 0 CHECK buffets_min_guest_count_range (0..99) [成人+儿童合计下限；开台/改人数/结账改人数都拦 409 buffet_min_guest_count], created_at: timestamptz, updated_at: timestamptz)

dish_feedback (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, order_id: uuid FK -> orders.id, menu_item_id: uuid FK -> menu_items.id, vote: text [up|down], reasons: text[], comment: text nullable, created_at: timestamptz, updated_at: timestamptz)

feedback_sessions (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, source: text, shown_at: timestamptz, completed_at: timestamptz nullable, skipped_at: timestamptz nullable, created_at: timestamptz)

menu_categories (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, parent_id: uuid FK -> menu_categories.id nullable, name_pt: text, name_en: text nullable, name_zh: text nullable, sort_order: integer, active: boolean, created_at: timestamptz, print_station_id: uuid FK -> print_stations.id nullable, item_code: varchar nullable)

menu_note_preset_groups (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name_en: text NOT NULL, name_pt: text NOT NULL, name_zh: text NOT NULL DEFAULT '', sort_order: integer, active: boolean, created_at: timestamptz)
menu_note_presets (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, group_id: uuid FK -> menu_note_preset_groups.id, name_en: text NOT NULL, name_pt: text NOT NULL, name_zh: text NOT NULL DEFAULT '', sort_order: integer, active: boolean, created_at: timestamptz)
menu_choice_groups (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name_en: text NOT NULL, name_pt: text NOT NULL, name_zh: text NOT NULL DEFAULT '', sort_order: integer, active: boolean, created_at: timestamptz)
menu_choice_options (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, group_id: uuid FK -> menu_choice_groups.id ON DELETE RESTRICT, name_en: text NOT NULL, name_pt: text NOT NULL, name_zh: text NOT NULL DEFAULT '', sort_order: integer, active: boolean, created_at: timestamptz; same-restaurant trigger)
menu_items (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name_pt: text, name_en: text nullable, name_zh: text nullable, description_pt: text nullable, description_en: text nullable, description_zh: text nullable, price: numeric, vat_rate: numeric NOT NULL, category: text, emoji: text, available: boolean, is_vegetarian: boolean NOT NULL DEFAULT false, sort_order: integer, created_at: timestamptz, image_url: text nullable, list_image_url: text nullable /* smaller menu-images object for list/kitchen thumbs; null → use image_url */, video_url: text nullable /* Pro dish motion video 960×720 mp4 ≤1MB, guest detail */, rail_video_url: text nullable /* 480×360 mp4, guest recommended rail */, video_effect: text nullable [push|steam|gloss|pan|bubbles|frost] /* the three set/cleared together; video requires image_url */, note_preset_group_ids: text[] /* restaurant menu_note_preset_groups.id */, allergen_codes: text[] NOT NULL DEFAULT '{}', flavor_codes: text[] NOT NULL DEFAULT '{}' /* display-only; gated by menu_flavor_hints_enabled */, choice_bindings: jsonb NOT NULL DEFAULT '[]' /* [{group_id, option_ids[]}]; guest single-select required per bound group */, topping_binding: jsonb nullable /* {category_id, item_ids[] (empty=all in category), required} | null */, category_en: text nullable, category_zh: text nullable, category_id: uuid FK -> menu_categories.id nullable, print_station_ids: uuid[] NOT NULL DEFAULT '{}' /* empty = inherit category print_station_id */, item_code: varchar, per_person_qty_limit: integer nullable, over_limit_unit_price: numeric nullable, takeaway_role: text NOT NULL DEFAULT none [none|sellable|takeaway_only|packaging], takeaway_price: numeric nullable /* required >=0 when sellable|takeaway_only */, blocked_availability: jsonb NOT NULL DEFAULT '[]' /* [{calendar_kind: weekday|weekend|holiday, time_slot_id: uuid}]; empty = all served; slot delete trigger cleans entries */)

menu_item_buffet_prices (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, menu_item_id: uuid, buffet_id: uuid, price: numeric(10,2) NOT NULL CHECK (price >= 0), blocked_availability: jsonb nullable /* NULL = inherit menu_items.blocked_availability; [] = all served; array = per-buffet blocked pairs */, created_at: timestamptz, updated_at: timestamptz; UNIQUE(menu_item_id, buffet_id); (restaurant_id, menu_item_id) FK -> menu_items(restaurant_id, id) ON DELETE CASCADE; (restaurant_id, buffet_id) FK -> buffets(restaurant_id, id) ON DELETE CASCADE /* per-buffet dine-in dish price & optional availability override; dish form「Buffet 价格」; save = `replace_menu_item_buffet_prices` + bump `menu_catalog_version` */)

menu_recommended_items (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, menu_item_id: uuid FK -> menu_items.id ON DELETE CASCADE, sort_order: integer, created_at: timestamptz; UNIQUE(restaurant_id, menu_item_id); UNIQUE(restaurant_id, sort_order); same-restaurant trigger)

orders (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, status: text [pending|cooking|done], items: jsonb /* OrderItem[]; kind menu (default) | buffet_base | takeaway (checkout open-price charge, id takeaway:<uuid>, unit price + qty≥1, non-kitchen) */, total_amount: numeric, created_at: timestamptz, updated_at: timestamptz, session_id: uuid FK -> table_sessions.id nullable, table_id: uuid FK -> restaurant_tables.id, display_name: text)

print_agent_devices (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, pairing_id: uuid FK -> print_agent_pairings.id nullable, label: text nullable, paired_at: timestamptz, valid_until: timestamptz, revoked_at: timestamptz nullable, last_seen: timestamptz nullable, routing_snapshot: jsonb nullable, agent_version: text nullable, mapped_station_count: integer nullable, last_print_at: timestamptz nullable, last_print_status: text nullable, schedule_open: boolean nullable, notification_mode: text nullable check in realtime|polling)

print_agent_version_changes (id: bigint identity PK, device_id: uuid FK -> print_agent_devices.id ON DELETE CASCADE, from_version: text nullable (null = first version reported), to_version: text, changed_at: timestamptz; sole writer = trigger `print_agent_devices_version_change` when `print_agent_devices.agent_version` changes)

print_agent_support_tokens (id: uuid PK, device_id: uuid FK -> print_agent_devices.id, restaurant_id: uuid FK -> restaurants.id, actor_user_id: uuid FK -> auth.users.id, expires_at: timestamptz, consumed_at: timestamptz nullable, created_at: timestamptz)

print_agent_pairings (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, code: text check six_digits, expires_at: timestamptz, consumed_at: timestamptz nullable, created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz, revoked_at: timestamptz nullable)

print_jobs (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, type: text [order_receipt|station_ticket|pre_bill], payload: jsonb, status: text [pending|processing|done|failed], claimed_by: text nullable, attempts: integer, error_message: text nullable, created_at: timestamptz, updated_at: timestamptz, table_display: text generated_from_payload nullable, table_id: uuid generated_from_payload nullable)
bill_sync_jobs (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, request_id: uuid, source_system: text [farvoo], source_sale_id: uuid, table_display_name: text, ticket_id: uuid FK -> checkout_invoice_tickets.id /* one unfinished job per ticket (partial unique index) */, consulta_session_id: uuid nullable FK -> table_sessions.id ON DELETE CASCADE /* pre-bill (CM) jobs only; never with ticket_id; one pending job per session (partial unique index) */, payload: jsonb /* contract v2, docs/technical/farvoo-fiscal-bill-sync-api.zh.md */, status: text [pending|processing|succeeded|failed], error_code: text nullable, error_message: text nullable, document_id: text nullable [Agent invoices.id once issued; reprint key], invoice_no: text nullable [Agent invoice_no copy], created_by: uuid nullable, created_at: timestamptz, updated_at: timestamptz; UNIQUE(restaurant_id, request_id); Realtime + print_agent SELECT RLS)

cash_drawer_jobs (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK nullable, collected_payment_id: uuid FK nullable, status: text [pending|processing|succeeded|failed|expired], error_code: text nullable, error_message: text nullable, created_at: timestamptz, updated_at: timestamptz, expires_at: timestamptz; Realtime + print_agent SELECT RLS; short-TTL CASH collect → Agent kick)
fiscal_signing_installations (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, device_id: uuid, device_public_key: text, signing_key_version: int, product_public_key_pem: text nullable, wrapped_private_key: text nullable, status: text [registered|active|revoked], activated_at: timestamptz nullable, revoked_at: timestamptz nullable, activated_by: uuid nullable, revoked_by: uuid nullable, created_at: timestamptz, updated_at: timestamptz; unique one active per restaurant; unique one registered|active per (restaurant_id, device_id); service_role/ops only)
restaurants fiscal policy columns: fiscal_profile text nullable [restaurant|retail], max_fiscal_terminals integer NOT NULL default 1 CHECK (>= 1) — **total** terminals including local host `127.0.0.1`; extra LAN pairing slots = `extraLanFiscalTerminalSlots(max)` = `max(0, max - 1)` (legacy SQL comment in `20260901120000` is superseded by this rule; pairing also requires active `fiscal_signing_installations`).

print_stations (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name_pt: text, name_en: text nullable, name_zh: text nullable, sort_order: integer, created_at: timestamptz, kitchen_enabled: boolean NOT NULL default false)

kitchen_screens (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text, sort_order: integer, shared_prep_tray: boolean default false [one prep tray for all stations on the screen; prep still posts per station], created_at: timestamptz, updated_at: timestamptz)

kitchen_screen_stations (screen_id: uuid PK FK -> kitchen_screens.id, print_station_id: uuid PK FK -> print_stations.id, sort_order: integer; max 4 stations per screen via trigger)

restaurant_staff_accounts (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, user_id: uuid FK -> auth.users.id, role: text [kitchen|waiter|cashier|frontdesk|owner|print_agent|custom], role_id: uuid FK -> restaurant_roles.id nullable, display_name: text, login_name: text not null [mirror of staff_identities.login_name, not unique (one account = several rows); dropped at multi-store contract stage], created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz, updated_at: timestamptz, disabled_at: timestamptz nullable, favorited_at: timestamptz nullable [store-picker favorite, UX only; null = not favorited]; UNIQUE (restaurant_id, user_id) — one membership row per store, a staff account may hold several stores; trigger `enforce_staff_membership_rules`: user may not be any `restaurants.owner_id`, print_agent has exactly one row, human row cannot become print_agent; transitional trigger `mirror_membership_login_name` (BEFORE INSERT/UPDATE OF login_name,user_id): copies the account's staff_identities.login_name into the row, refuses an UPDATE that disagrees, and only when the account has no identity yet creates it (legacy create path; must_change_password from auth metadata) — removed at multi-store contract stage)

staff_identities (user_id: uuid PK FK -> auth.users.id ON DELETE CASCADE, login_name: text not null unique, must_change_password: boolean not null default false, created_at, updated_at; one row per staff account incl. print_agent, none for backend admin accounts; RLS on, no anon/authenticated grants — server admin client only; transitional trigger `sync_staff_identity_must_change_password` on auth.users (AFTER UPDATE OF raw_user_meta_data) mirrors metadata must_change_password into existing rows only; trigger `sync_membership_login_name_from_identity` (AFTER UPDATE OF login_name) copies a rename to every membership row of the account — both removed at multi-store contract stage)

restaurant_roles (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text, preset_key: text nullable [kitchen|waiter|cashier|frontdesk|owner], permissions: jsonb PermissionKey[], disabled_at: timestamptz nullable, sort_order: int, created_at, updated_at; unique preset per restaurant; unique lower(name) per restaurant)

platform_admin_accounts (id: uuid PK, user_id: uuid unique FK -> auth.users.id, role: text [support|admin], display_name: text, disabled_at: timestamptz nullable, created_at: timestamptz)

platform_admin_audit_log (id: uuid PK, actor_user_id: uuid FK -> auth.users.id nullable, action: text, target_type: text, target_id: text, restaurant_id: uuid FK -> restaurants.id nullable, metadata: jsonb default {}, created_at: timestamptz)

restaurant_tables (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, display_name: text length 1..16, short_code: text NOT NULL UNIQUE default generate_table_short_code() /* Crockford base32 8-char QR redirect code for /T/{short_code} */, sort_order: integer, seat_min: integer default 2, seat_max: integer default 4, deleted_at: timestamptz nullable, created_at: timestamptz)
restaurant_table_groups (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text length 1..32 unique per restaurant, remarks: text nullable, sort_order: integer, created_at: timestamptz, is_takeaway: boolean NOT NULL DEFAULT false /* at most one true per restaurant */)
restaurant_table_group_members (group_id: uuid FK -> restaurant_table_groups.id, table_id: uuid FK -> restaurant_tables.id, restaurant_id: uuid FK -> restaurants.id; PK (group_id, table_id); UNIQUE (restaurant_id, table_id))
table_party_groups (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, name: text length 1..32 unique per restaurant case-insensitive trim; default `{login_name}-together-{N}` / owner fallback, sort_order: integer, created_at: timestamptz)
table_party_group_members (party_id: uuid FK -> table_party_groups.id, table_id: uuid FK -> restaurant_tables.id, restaurant_id: uuid FK -> restaurants.id; PK (party_id, table_id); UNIQUE (restaurant_id, table_id) — one party per table; soft-delete of table purges membership)

restaurants (id: uuid PK, name: text, slug: text unique, owner_id: uuid FK -> auth.users.id nullable [required when deployment_mode=cloud], owner_email: text nullable, deployment_mode: text [cloud|on_prem] not null default cloud, license_valid_until: timestamptz nullable, license_checked_at: timestamptz nullable, license_lease_until: timestamptz nullable, license_lease_token: text nullable, license_offline_grace_days: integer not null default 7 range 1..365, logo_url: text nullable, cover_url: text nullable [guest storefront cover], address: text nullable, phone: text nullable, plan: text [basic|pro], kitchen_password: text, waiter_password: text, geo_latitude: double precision nullable, geo_longitude: double precision nullable, business_hours: jsonb not null default {} [guest weekly hours {week}; not print schedule], timezone: text not null default 'Europe/Lisbon' check in (Europe/Lisbon|Atlantic/Madeira|Atlantic/Azores) [sole restaurant wall-clock zone: hours, order stop, buffet/menu slots, business day/stats, displayed+printed times, nightly auto-close, print-agent schedule (runtime-config adds it); helper `restaurant_timezone(rid)`], storefront_intro: jsonb not null default {pt,en,zh} [guest storefront intro], print_locale: text [zh|en|pt], country_code: char(2) not null default PT, print_agent_config: jsonb, feature_flags: jsonb default {}, kitchen_password_version: integer, waiter_password_version: integer, order_radius_meters: integer range 10..10000, order_cooldown_seconds: integer not null default 5 range 5..1800, operation_log_retention_days: integer not null default 7 range 7..90, buffet_friday_weekend_from: time nullable, buffet_service_mode: text [classic|sushi] not null default classic, takeaway_vat_rate: numeric not null default 13 check 0..100 [IVA % for checkout take-away lines (orders.items kind=takeaway); edited in FeatureFlagsManager], guest_ordering_notice: jsonb default {enabled,title{pt,en,zh},body{pt,en,zh},updated_at}, guest_welcome_config: jsonb not null default {} [guest QR welcome modal replacing intro modal; mode template|poster, poster_urls, hero/child/legend/cta i18n, hidden_buffet_ids; follows app language & dark/light theme; prices read live from buffets+buffet_price_rules], guest_order_stop: jsonb not null default {times:[],after_close_minutes:60} [guest dine-in open-table append stop schedule; gated by feature_flags.guest_order_stop_enabled], reservation_settings: jsonb not null default {slot_interval_minutes:30,last_slot_before_close_minutes:60,booking_window_days:90,large_party_hint_size:9} [online reservation slot rules, plus optional min_party_size 1..20 (absent = 1) and closed_dates [YYYY-MM-DD store-local days without online booking, sorted] (absent = none); settings «订座»; parse sole `normalizeReservationSettings`], reservation_online_paused: boolean not null default false [「预订」页 pause switch; guest `/{slug}/reserve` shows call-the-store card], online_takeaway_settings: jsonb not null default {pickup_enabled:true,delivery_enabled:true,prep_minutes:20,cutoff_before_close_minutes:30,min_delivery_order_eur:10,max_delivery_distance_km:8,packaging_fee_eur:0,delivery_provider_preference:'cheapest'} [online takeaway/delivery rules; settings «线上外卖»], online_takeaway_paused: boolean not null default false [「线上外卖」页 pause switch], permissions_version: integer not null default 0, menu_catalog_version: integer not null default 0, buffet_config_version: integer not null default 0 [staff openable-list freshness; bump via invalidateBuffetConfig after buffet/slots/rules/calendar/friday writes], suspended_at: timestamptz nullable, suspension_reason: text nullable, created_at: timestamptz; owner_id UNIQUE where not null (one backend admin account per store); trigger `enforce_restaurant_owner_not_staff`: owner_id may not hold any restaurant_staff_accounts row)
reservations (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, reservation_date: date [store-local visit day], slot_time: text check HH:mm, party_size: integer 1..99, duration_minutes: integer nullable CHECK 15..720 [NULL = auto: Buffet slot end / business hours close, non-Buffet default_duration_minutes (180)], guest_name: text nullable, guest_phone: text nullable check E.164, guest_email: text nullable, guest_note: text nullable [guest fields + merchant_note null after staff clear the guest info; nothing clears them automatically], customer_id: uuid FK -> customers.id ON DELETE SET NULL nullable [set by BEFORE INSERT trigger `link_guest_customer`], guest_locale: text [pt|en|zh], status: text [new|confirmed|declined] default new, merchant_note: text nullable, handled_by_user_id: uuid FK -> auth.users.id ON DELETE SET NULL nullable, handled_by_name: text nullable [snapshot like opened_by_name], handled_at: timestamptz nullable, email_status: text [sent|failed] nullable, email_sent_at: timestamptz nullable, email_error: text nullable, last_emailed_status: text [confirmed|declined] nullable, source: text nullable check ^[a-z0-9_-]{1,32}$ [`?src=`], client_request_id: uuid, created_at: timestamptz, updated_at: timestamptz; UNIQUE(restaurant_id, client_request_id); Pro add-on `online_reservation`; guest writes only via RPC `create_reservation` (service_role); staff writes via app APIs (service_role); authenticated SELECT only (owner or `dashboard.reservations.view`); anon no access; REPLICA IDENTITY FULL; in supabase_realtime — dashboard doorbell → GET)
reservation_tables (restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, reservation_id: uuid FK -> reservations.id ON DELETE CASCADE, table_id: uuid FK -> restaurant_tables.id ON DELETE CASCADE, occupied_range: tstzrange NOT NULL [UTC half-open [start, end)], assigned_by_user_id: uuid FK -> auth.users.id ON DELETE SET NULL nullable, assigned_at: timestamptz; PK(reservation_id, table_id); zero guest PII; sole writer RPC `assign_reservation_tables` (service_role, per-store advisory lock + overlap check + non-takeaway check); authenticated SELECT only (owner or `dashboard.reservations.view`); anon no access; REPLICA IDENTITY FULL; in supabase_realtime)
online_takeaway_orders (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, order_code: text, fulfillment_type: text [pickup|delivery], status: text [pending_payment|paid|accepted|preparing|ready|out_for_delivery|completed|declined|cancelled|refunded], pickup_time_mode: text [asap|scheduled], pickup_slot_time: text nullable, guest_name: text nullable, guest_phone: text nullable check E.164 [guest fields null after staff clear the guest info], customer_id: uuid FK -> customers.id ON DELETE SET NULL nullable [trigger `link_guest_customer`], coupon_id: uuid FK -> coupons.id nullable [UNIQUE when not null and status not in (declined,cancelled)], coupon_amount: numeric(10,2) default 0 [CHECK pair with coupon_id], guest_email: text nullable, guest_nif: text nullable check 9-digit, guest_locale: text [pt|en|zh], guest_note: text nullable, delivery_address: jsonb nullable, delivery_provider: text [none|uber_direct|glovo|mock], delivery_quote_id: text nullable, delivery_external_id: text nullable, delivery_tracking_url: text nullable, delivery_status: text nullable, delivery_eta_minutes: integer nullable, payment_provider: text [ifthenpay|mock], payment_method: text [mbway|card|mock|CASH|MULTIBANCO|MIXED], payment_status: text [unpaid|pending|paid|failed|refunded], payment_lines: jsonb nullable, payment_external_id: text nullable, paid_at: timestamptz nullable, collected_by_user_id: uuid FK -> auth.users.id ON DELETE SET NULL nullable, collected_by_name: text nullable, daily_seq: integer nullable, business_date: date nullable [UNIQUE(restaurant_id, business_date, daily_seq) where not null; assigned atomically on accept via RPC accept_online_takeaway_order], table_session_id: uuid FK -> table_sessions.id ON DELETE SET NULL nullable [legacy linked orders only; new accepts stay NULL], subtotal_eur: numeric(10,2), packaging_fee_eur: numeric(10,2), delivery_fee_eur: numeric(10,2), total_eur: numeric(10,2), items_snapshot: jsonb, tracking_token: uuid, source: text nullable, client_request_id: uuid, merchant_note: text nullable, handled_by_user_id: uuid FK -> auth.users.id ON DELETE SET NULL nullable, handled_by_name: text nullable, handled_at: timestamptz nullable, accepted_at: timestamptz nullable, ready_at: timestamptz nullable, completed_at: timestamptz nullable, created_at: timestamptz, updated_at: timestamptz; UNIQUE(restaurant_id, client_request_id); Pro add-on `online_takeaway`; writes via service_role APIs; authenticated SELECT only (owner or `dashboard.online_takeaway.view`); anon no access; REPLICA IDENTITY FULL; in supabase_realtime — dashboard doorbell → GET)
customers (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, enrollment_status: text [guest|member], status: text [active|disabled|anonymized], member_code: text nullable check 6 chars, name, phone check E.164, phone_verified_at, email check lowercase, email_verified_at, email_hmac [kept after anonymize], birthday, birthday_set_at, birthday_modified_year, nif check 9-digit, address, tags: text[] max 20, preference_note, password_hash, password_changed_at, invite_code, acquisition_source, marketing_email_opt_in_at, preferred_locale [pt|en|zh] default pt, privacy_accepted_at, privacy_version, created_at, updated_at; UNIQUE per store on phone (guest or verified phone), email, member_code, invite_code — all excluding anonymized; RLS on, no policy: service_role only. Never linked to auth.users. Phase 1 creates only `guest` rows; the unverified guest e-mail stays on the booking/order.)
restaurants.customer_program_enabled: boolean NOT NULL default false — Ops-only master switch; on-prem receives it via licence claim/check-in (separate tolerant read/write, never in the licensing selects).
restaurants.customer_key_version: integer NOT NULL default 1 CHECK > 0 — fed into the per-store customer key derivation (platform side only; keys are never in the database).  
customer_program_settings (restaurant_id: uuid PK FK -> restaurants.id ON DELETE CASCADE, auth_email_daily_limit: integer NOT NULL default 20 CHECK > 0, manual_coupon_max_amount_eur: numeric(10,2) default 100, manual_coupon_max_item_qty: integer default 1, manual_coupon_max_headcount: integer default 1 [all CHECK > 0], max_cash_coupons_per_table, max_menu_item_coupons_per_table, max_buffet_headcount_coupons_per_table: integer default 1 [CHECK >= 0; 0 = this kind cannot be used], manual_points_max_delta: integer NOT NULL default 100 CHECK 1..100000, updated_at, updated_by_user_id) — no row = defaults; written by `save_coupon_settings`.  
loyalty_rules (restaurant_id: uuid PK FK -> restaurants.id ON DELETE CASCADE, enabled: boolean NOT NULL default false, earn_mode: text [per_visit|per_amount], points_per_unit: integer > 0, amount_unit_eur: numeric(10,2) > 0, min_spend_eur: numeric(10,2) >= 0, updated_at, updated_by_user_id) — integer points per store; dine-in only in Phase 4.  
loyalty_reward_tiers (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, name: jsonb {pt?,en?,zh?}, threshold_points: integer > 0, reward_type: text [cash|menu_item|buffet_headcount], reward_amount: numeric(10,2) nullable [cash only], reward_payload: jsonb, valid_days: integer > 0, enabled: boolean default true, sort_order: integer default 0, created_at, updated_at) — guest self-redeem menu (no auto-deduct).  
customer_loyalty_ledger (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, customer_id: uuid FK -> customers.id ON DELETE CASCADE, delta: integer CHECK <> 0, reason: text [earn_dine_in|earn_takeaway|wrong_member_reversal|wrong_member_credit|tier_redeem|tier_refund|manual_adjust], source_type: text nullable, source_id: uuid nullable, origin_id: uuid nullable, note: text nullable, created_by_user_id, created_at; UNIQUE(restaurant_id, customer_id, reason, source_id) WHERE source_id IS NOT NULL) — append-only integer points ledger.  
coupon_campaigns (id: uuid PK [minted by the page], restaurant_id, kind: text [theme], name: jsonb {pt?,en?,zh?}, enabled: boolean default false, starts_on, ends_on: date nullable [store-local, inclusive], reward_type: text [cash|menu_item|buffet_headcount], amount: numeric(10,2) nullable [cash only, > 0], reward_payload: jsonb [cash {min_spend_eur?} / menu_item {menu_item_id, qty, name_snapshot} / buffet_headcount {side, count}], valid_days: integer > 0, created_at, updated_at, updated_by_user_id) — theme templates live in code (`lib/coupons/coupon-themes.ts`).  
coupons (id: uuid PK, restaurant_id, customer_id: uuid FK -> customers.id [NO ACTION], source: text [manual|theme|loyalty_redeem], campaign_id: uuid nullable FK -> coupon_campaigns.id ON DELETE SET NULL, loyalty_tier_id: uuid nullable FK -> loyalty_reward_tiers.id ON DELETE SET NULL, reward_type, amount, reward_payload [snapshot, same shapes], valid_until: date [last usable store day; expiry is derived], status: text [issued|redeemed|voided], redeemed_at, redeemed_session_id: uuid FK -> table_sessions.id ON DELETE SET NULL, redeemed_amount_total: numeric(10,2), customer_email_hmac, issued_by_user_id, client_request_id: uuid NOT NULL, voided_at, voided_by_user_id, void_reason, created_at; unique (restaurant_id, client_request_id, customer_id); theme coupons unique per (customer_id, campaign_id) and (restaurant_id, customer_email_hmac, campaign_id)) — used only on a whole-table bill.  
checkout_coupon_selections (coupon_id: uuid PK FK -> coupons.id ON DELETE CASCADE [one coupon, one table], bill_split_id FK -> bill_splits.id, restaurant_id, session_id FK -> table_sessions.id, customer_id FK -> customers.id [all ON DELETE CASCADE], selected_by: text [customer|staff], selected_at) — coupons on a bill waiting for payment; amounts are never stored. Triggers give them back (leaving whole_table, cancel, void, member disabled, switch off) and announce every change through `bill_splits` + `table_checkout_signals`.  
customer_auth_tokens (id: uuid PK, restaurant_id, customer_id: uuid nullable FK -> customers.id ON DELETE CASCADE [null only for enroll_verify], purpose: text [enroll_verify|magic_login|email_change], email lowercase, otp_code_hash, token_hash unique, pending_payload: jsonb [draft name/source, or the operator of an e-mail change], attempt_count, expires_at default +15 min, used_at, created_at) — one e-mail = one row; no customers row before it is verified.  
customer_auth_attempts (id: bigint PK, restaurant_id, email, created_at) — verification e-mails requested in the last 24 h (per-address / per-store caps).  
customer_sessions (id: uuid PK, restaurant_id, customer_id, token_hash unique, expires_at default +180 days sliding, created_at, last_seen_at, user_agent) — guest browser cookie `mesa_customer_session_<restaurant_id>`; unrelated to Supabase Auth.  
customer_wallet_passes (id: uuid PK, restaurant_id, customer_id, platform: text [apple|google|web_preview], pass_token_hash unique, apple_serial_number unique, apple_auth_token_hash, apple_push_tokens: jsonb [{device_id, push_token}], last_synced_at, revoked_at, created_at, updated_at; unique (customer_id, platform) WHERE revoked_at IS NULL) — membership cards; QR token and Apple authToken are HMAC-derived from store customer key + id, never stored.  
platform_auth_email_usage (usage_date: date PK [UTC], sent_count: integer) — member verification e-mails per day of the platform owning this database (central 30, cloud 20 by default; unused on stores).  
All customer_* and coupon* tables and platform_auth_email_usage: RLS on, no policy, service_role only.  
menu_catalog_signals (restaurant_id: uuid PK FK -> restaurants.id ON DELETE CASCADE, version: integer not null, bumped_at: timestamptz not null; mirrors menu_catalog_version for guest Realtime doorbell; anon/authenticated SELECT; service_role writes via invalidateCustomerMenuCatalog; in supabase_realtime)
restaurant_installations (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, install_code_hash: text unique, checkin_secret_hash: text nullable, status: text [pending|claimed|revoked], expires_at: timestamptz, consumed_at: timestamptz nullable, claimed_at: timestamptz nullable, revoked_at: timestamptz nullable, last_checkin_at: timestamptz nullable [license check-in OR data sync], last_chain_sync_at: timestamptz nullable [successful chain data sync only; sole freshness source for `/chain` + partner summary], last_seen_at: timestamptz nullable [fleet upgrade independent heartbeat], host_label: text nullable, current_release_id: text nullable, desired_release_id: text nullable, migrations_head: text nullable, supabase_vendor_commit: text nullable, fiscal_agent_min_version: text nullable [unused], last_upgrade_elapsed_seconds: integer nullable, disk_free_mb: integer nullable, clock_skew_seconds: integer nullable, backup_verified_at: timestamptz nullable, backup_ok: boolean nullable, previous_release_id: text nullable [version the store can return to, reported by it], rollback_block: text nullable [why it cannot, code from `rollback.sh --check`], upgrades_held_at: timestamptz nullable [set by an operator rollback; no upgrade is sent until cleared], created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz; unique one pending and one claimed per restaurant; RLS on, no anon/auth policies — service_role/ops only)
fleet_releases (release_id: text PK, web_digest: text nullable, release_digest: text nullable, migrations_head: text nullable, rollback_compatible_to: text nullable [unused], print_agent_min_version: text nullable [unused], signed: boolean default true, withdrawn_at: timestamptz nullable [set = can never be dispatched again], notes: text nullable, created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz; RLS on, no anon/auth policies — service_role/ops only)
store_upgrade_tasks (id: uuid PK, restaurant_id: uuid FK -> restaurants.id ON DELETE CASCADE, installation_id: uuid FK -> restaurant_installations.id ON DELETE SET NULL, rollout_id: uuid FK -> fleet_rollouts.id ON DELETE SET NULL nullable, ring: integer nullable, kind: text [upgrade|rollback|restore_backup], target_release_id: text, from_release_id: text nullable, status: text [queued|downloading|staged|applying|committed|rolled_back|failed|cancelled], phase: text nullable, progress_pct: integer 0..100, force_apply: boolean default false, attempt_id: uuid, seq: integer default 0, request_id: text unique, elapsed_seconds: integer nullable, migrations_applied: boolean default false, error_code: text nullable, error_detail: text nullable, last_report_at: timestamptz nullable, claimed_at / staged_at / applying_at: timestamptz nullable [store reached the step, server clock; sole source of Ops 耗时 with created_at + updated_at — progress_pct / elapsed_seconds are no longer written], created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz, updated_at: timestamptz; partial unique index one active task per restaurant [L1]; RLS on, no anon/auth policies — service_role/ops only)
fleet_rollouts (id: uuid PK, target_release_id: text FK -> fleet_releases.release_id ON DELETE RESTRICT, status: text [active|paused|completed|aborted] default active, current_ring: integer default 0, rings: jsonb default [], pause_reason: text nullable, created_by: uuid FK -> auth.users.id nullable, created_at: timestamptz, updated_at: timestamptz; RLS on, no anon/auth policies — service_role/ops only)
fleet_upgrade_signals (id: integer PK check = 1, version: bigint default 0, bumped_at: timestamptz; zero-PII Realtime doorbell for Ops /ops/upgrades → GET; authenticated SELECT only; anon revoked; in supabase_realtime)

table_sessions (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, status: text [open|billing|closed], ordering_channel: text NOT NULL DEFAULT dine_in [dine_in|takeaway], opened_at: timestamptz, closed_at: timestamptz nullable, merge_into_session_id: uuid FK -> table_sessions.id nullable, closed_reason: text nullable, closed_by_user_id: uuid FK -> auth.users.id nullable, opened_by_user_id: uuid FK -> auth.users.id nullable, opened_by_name: text nullable, table_id: uuid FK -> restaurant_tables.id, settled_payable_amount: numeric nullable, sushi_round_cooldown_until: timestamptz nullable [sushi kitchen-send cooldown end; blocks submit/finalize only — not free-dish basket writes]; REPLICA IDENTITY FULL for filtered Realtime on table_id; anon SELECT open|billing only — guest menu 开台 doorbell; staff SELECT via board capabilities; closed rows hidden from anon; computed field `coupon_amount` (SQL function): coupons used in this session, never part of revenue)

table_order_rounds (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, table_id: uuid FK -> restaurant_tables.id, status: text [collecting|pending_confirm|cooldown|closed|finalize_failed] [cooldown legacy only — finalize now closes + session clock], guest_count_snapshot: integer not null, per_person_cap: integer not null, submit_request_id: uuid nullable, submit_requested_at: timestamptz nullable, submit_deadline_at: timestamptz nullable, cooldown_until: timestamptz nullable, append_client_request_id: uuid nullable, created_at: timestamptz, updated_at: timestamptz; partial unique active round per session — see migration; contract: docs/product/sushi-round-ordering.zh.md; trigger closes non-closed rounds when table_sessions.status → billing|closed; REPLICA IDENTITY FULL for filtered Realtime on session_id; anon/authenticated SELECT via table_session_is_open_or_billing(session_id) SECURITY DEFINER — do not EXISTS-read table_sessions under nested RLS)

table_order_round_lines (id: uuid PK, round_id: uuid FK -> table_order_rounds.id, menu_item_id: uuid FK -> menu_items.id ON DELETE CASCADE, qty: integer not null, guest_client_id: uuid not null, note: text not null default '', added_at: timestamptz, UNIQUE(round_id, menu_item_id, guest_client_id, note))

table_order_round_clients (session_id: uuid FK -> table_sessions.id, guest_client_id: uuid, restaurant_id: uuid FK -> restaurants.id, registered_at: timestamptz; PK(session_id, guest_client_id))

-- restaurants sushi round settings: sushi_round_ordering_enabled boolean default true, sushi_per_person_per_round_cap integer default 8 range 1..20, sushi_round_confirm_timeout_seconds integer default 25 range 15..45, sushi_round_cooldown_seconds integer default 120 range 30..600, sushi_menu_vegetarian_filter_enabled boolean default false, sushi_menu_allergen_filter_enabled boolean default false, sushi_round_rules_notice jsonb nullable

table_session_events (id: uuid PK, restaurant_id: uuid FK -> restaurants.id, session_id: uuid FK -> table_sessions.id, event_type: text [transfer], occurred_at: timestamptz, operator_user_id: uuid FK -> auth.users.id nullable, from_table_id: uuid FK -> restaurant_tables.id, to_table_id: uuid FK -> restaurant_tables.id, from_display_name: text, to_display_name: text)
analytics_daily_restaurant_stats (restaurant_id: uuid FK -> restaurants.id, business_date: date, revenue: numeric, dine_in_revenue: numeric NOT NULL DEFAULT 0, takeaway_revenue: numeric NOT NULL DEFAULT 0, adult_count: int, child_count: int, customer_count: int, qualifying_session_count: int, sealed_at: timestamptz, computed_at: timestamptz; PK (restaurant_id, business_date))
analytics_daily_menu_item_stats (restaurant_id: uuid FK -> restaurants.id, business_date: date, rank: smallint 1..10, item_id: text, name_pt: text, name_en: text nullable, name_zh: text nullable, consumed_quantity: numeric, amount: numeric, sealed_at: timestamptz; PK (restaurant_id, business_date, rank))
analytics_daily_menu_item_consumption (restaurant_id: uuid FK -> restaurants.id, business_date: date, menu_item_id: text, item_code: text nullable, name_pt: text, name_en: text nullable, name_zh: text nullable, consumed_quantity: numeric, amount: numeric, sealed_at: timestamptz; PK (restaurant_id, business_date, menu_item_id); full-day dish qty for value-analytics ranking; `__mesa_empty_day__` marker when sealed with zero countable dishes)
chain_owner_accounts (id: uuid PK, user_id: uuid unique FK -> auth.users.id, login_name: text nullable unique lower, display_name: text, disabled_at: timestamptz nullable, created_by: uuid nullable FK -> auth.users.id, created_at: timestamptz, updated_at: timestamptz; RLS on: active self SELECT only; writes service_role/ops only)
chain_owner_restaurants (owner_user_id: uuid FK -> chain_owner_accounts.user_id, restaurant_id: uuid FK -> restaurants.id, created_by: uuid nullable FK -> auth.users.id, created_at: timestamptz; PK (owner_user_id, restaurant_id); RLS on: active self SELECT via is_active_chain_owner_for_restaurant; writes service_role/ops only)
chain_owner_link_codes (owner_user_id: uuid PK FK -> chain_owner_accounts.user_id CASCADE, code_hash: text unique [sha256], expires_at: timestamptz [10 min], created_at: timestamptz; one live code per owner; RLS on, no policies — service_role only)
chain_owner_links (id: uuid PK [opaque linkId held by oulin API], owner_user_id: uuid FK -> chain_owner_accounts.user_id CASCADE, created_at: timestamptz, last_used_at: timestamptz nullable, revoked_at: timestamptz nullable; max 5 live per owner, enforced in claim_chain_owner_link; RLS on, no policies — service_role only)
chain_synced_days (restaurant_id: uuid FK -> restaurants.id CASCADE, business_date: date, source_at: timestamptz [store clock before the day was read], synced_at: timestamptz; PK (restaurant_id, business_date); central progress per store day; RLS on, no policies — service_role only; written only by RPC replace_chain_synced_day(p_restaurant_id, p_day jsonb), which atomically replaces that day in analytics_daily_restaurant_stats / analytics_daily_menu_item_consumption / chain_synced_* and raises day_mismatch / day_outdated; store side RPC chain_business_day_changes(p_restaurant_id, p_timezone) returns jsonb [{businessDate, changedAt}])
chain_synced_table_sessions (restaurant_id: uuid FK -> restaurants.id, source_session_id: uuid, business_date: date, display_name: text, ordering_channel: text [dine_in|takeaway], opened_at: timestamptz, closed_at: timestamptz, adult_count: int, child_count: int, payable_amount: numeric, discount_amount: numeric, payment_method: text nullable [MULTIBANCO|CASH|MIXED; null = store recorded no tender], payment_breakdown: jsonb, operator_name: text nullable, items: jsonb, synced_at: timestamptz; PK (restaurant_id, source_session_id); RLS on: bound active chain owner SELECT only; writes service_role only)
chain_synced_abnormal_operations (restaurant_id: uuid FK -> restaurants.id, source_abnormal_id: uuid, source_session_id: uuid nullable, business_date: date, type: text [DISCOUNT_APPLIED|ITEM_DELETED|UNPAID_TABLE_CLOSED|GUEST_COUNT_REDUCED], risk_level: text [LOW|MEDIUM|HIGH], status: text [PENDING|CONFIRMED|IGNORED], table_name: text nullable, operator_name: text, operator_role: text, amount_impact: numeric, reason: text, reason_detail: text nullable, before_data: jsonb, after_data: jsonb, owner_note: text nullable, confirmed_at: timestamptz nullable, occurred_at: timestamptz, synced_at: timestamptz; PK (restaurant_id, source_abnormal_id); RLS on: bound active chain owner SELECT only; writes service_role only)
-- closed_by_user_id: checkout/settled/operational close operator, or merge operator when closed_reason=merged; null for auto_nightly / legacy
-- settled_payable_amount: billable payable written at settled checkout close; null for operational closes and legacy rows

## Relationships

abnormal_operations.restaurant_id -> restaurants.id  
abnormal_operations.order_id -> orders.id  
abnormal_operations.session_id -> table_sessions.id  
abnormal_operations.table_id -> restaurant_tables.id  
abnormal_operations.operator_id -> auth.users.id  
abnormal_operations.confirmed_by -> auth.users.id

restaurants.owner_id -> auth.users.id

restaurant_tables.restaurant_id -> restaurants.id  
table_sessions.restaurant_id -> restaurants.id  
table_sessions.table_id -> restaurant_tables.id  
table_order_rounds.session_id -> table_sessions.id  
table_order_rounds.table_id -> restaurant_tables.id  
table_order_round_lines.round_id -> table_order_rounds.id  
table_order_round_lines.menu_item_id -> menu_items.id (ON DELETE CASCADE; active unsent rounds guarded by `delete_menu_items`)  
table_order_round_clients.session_id -> table_sessions.id  
table_order_round_clients.restaurant_id -> restaurants.id  
table_sessions.merge_into_session_id -> table_sessions.id  
table_sessions.closed_by_user_id -> auth.users.id
table_sessions.opened_by_user_id -> auth.users.id

orders.restaurant_id -> restaurants.id  
orders.session_id -> table_sessions.id  
orders.table_id -> restaurant_tables.id

bill_splits.restaurant_id -> restaurants.id  
bill_splits.session_id -> table_sessions.id  
bill_splits.table_id -> restaurant_tables.id
bill_split_ticket_calls.bill_split_id -> bill_splits.id
bill_split_ticket_calls.session_id -> table_sessions.id
table_checkout_signals.session_id -> table_sessions.id
reservations.restaurant_id -> restaurants.id (ON DELETE CASCADE)
reservations.handled_by_user_id -> auth.users.id (ON DELETE SET NULL)

menu_categories.restaurant_id -> restaurants.id  
menu_categories.parent_id -> menu_categories.id  
menu_categories.print_station_id -> print_stations.id

menu_items.restaurant_id -> restaurants.id  
menu_items.category_id -> menu_categories.id  
menu_items.print_station_ids -> print_stations.id (array; empty = inherit)

menu_recommended_items.restaurant_id -> restaurants.id  
menu_recommended_items.menu_item_id -> menu_items.id

menu_item_buffet_prices.(restaurant_id, menu_item_id) -> menu_items.(restaurant_id, id) ON DELETE CASCADE  
menu_item_buffet_prices.(restaurant_id, buffet_id) -> buffets.(restaurant_id, id) ON DELETE CASCADE

dish_feedback.restaurant_id -> restaurants.id  
dish_feedback.session_id -> table_sessions.id  
dish_feedback.order_id -> orders.id  
dish_feedback.menu_item_id -> menu_items.id

feedback_sessions.restaurant_id -> restaurants.id  
feedback_sessions.session_id -> table_sessions.id

buffets.restaurant_id -> restaurants.id  
buffet_time_slots.restaurant_id -> restaurants.id  
buffet_calendar_overrides.restaurant_id -> restaurants.id  
buffet_price_rules.restaurant_id -> restaurants.id  
buffet_price_rules.buffet_id -> buffets.id  
buffet_price_rules.time_slot_id -> buffet_time_slots.id

print_stations.restaurant_id -> restaurants.id  
print_jobs.restaurant_id -> restaurants.id  
print_agent_pairings.restaurant_id -> restaurants.id  
print_agent_pairings.created_by -> auth.users.id  
print_agent_devices.restaurant_id -> restaurants.id
print_agent_devices.pairing_id -> print_agent_pairings.id
print_agent_support_tokens.device_id -> print_agent_devices.id
print_agent_version_changes.device_id -> print_agent_devices.id
print_agent_support_tokens.restaurant_id -> restaurants.id
print_agent_support_tokens.actor_user_id -> auth.users.id

platform_admin_accounts.user_id -> auth.users.id  
platform_admin_audit_log.actor_user_id -> auth.users.id  
platform_admin_audit_log.restaurant_id -> restaurants.id

restaurant_staff_accounts.restaurant_id -> restaurants.id  
restaurant_staff_accounts.user_id -> auth.users.id  
restaurant_staff_accounts.created_by -> auth.users.id
staff_identities.user_id -> auth.users.id

## Views

restaurants_public — security definer view; public menu/geo fields for customer ordering (no passwords); includes buffet_service_mode and guest_ordering_notice.

## RPC / Functions (public)

EXECUTE (since `20261124150000`): anon only `table_session_is_open_or_billing` + `table_session_allows_checkout_signals` (anon RLS). authenticated only RLS helpers + the `resolve_buffet_prices` chain. Everything else service_role (server admin client). Postgres grants PUBLIC execute on every new function — a new function migration must `REVOKE EXECUTE … FROM PUBLIC` (anon default grant is removed for `postgres`-owned functions in `public`) and grant only the roles that call it.

| Function | Role | Notes |
|----------|------|-------|
| `create_reservation(restaurant_id, client_request_id, reservation_date, slot_time, party_size, guest_name, guest_phone, guest_email, guest_locale, guest_note, source)` | service_role | Guest reservation write, SECURITY DEFINER: idempotent on client_request_id (`duplicate`), advisory lock + ≤5 rows per phone/store/reservation_date (`phone_limit`); clears nothing → `{status: created\|duplicate\|phone_limit, id?}`. Pause/Pro/slot checked by the app before the call |
| `dashboard_overview_revenue_bundle(restaurant_id, start_utc, end_exclusive_utc, max_sessions?)` | service_role | Overview today-revenue raw materials in one round-trip; app applies qualifying rules |
| `dashboard_overview_revenue_bundles(restaurant_ids uuid[], start_utc, end_exclusive_utc, max_sessions?)` | service_role (anon/authenticated revoked) | Batch twin for home + multi-store overview: `{ "<restaurant_id>": <dashboard_overview_revenue_bundle payload> }` in one round-trip; STABLE, app calls it via GET |
| `abnormal_operations_owner_list(restaurant_id, start_utc, end_exclusive_utc, type?, risk_level?, operator_id?, table_id?, status?, page?, page_size?)` | service_role | Owner abnormal list: filtered stats + risk/created_at page in one round-trip |
| `order_history_feed_page(restaurant_id, closed_from?, closed_to?, table_ids?, session_id?, include_transfers?, offset?, limit?)` | service_role | Dashboard order-history merged feed (closed ∪ transfer-out) sorted by time with DB offset/limit; app hydrates orders only for page closed ids |
| `confirm_bill_split_payment(restaurant_id, bill_split_id, party_id, invoice_ticket, collected_amount?, created_by_user_id?, payment_method?, hold_open?, payment_lines?, client_request_id?)` | service_role | SECURITY DEFINER checkout; locates seat by `party_id`；台账必写 `party_id`（`person_index` 可空，旧行兼容）；定稿付款码仅 CASH\|MULTIBANCO\|MIXED；append `session_collected_payments`；应收由 `checkout_seat_dues` 算，多收少收都拒绝，并写 `gross_amount`；`invoice_ticket` 必填，与收款同一事务存入 `checkout_invoice_tickets`，账单已变或票据对不上 → `bill_changed`（409，什么都不写）；reconciles `result.paid`；returns `collected_payment_id` + `confirmed_party_id`；advisory lock per session。钱箱：CASH 或 MIXED 且现金额>0 由 app 入队。 |
| `collect_online_takeaway_payment(restaurant_id, order_id, payment_method, payment_lines, actor_user_id, actor_name, ticket)` | service_role | SECURITY DEFINER; locks `online_takeaway_orders` `FOR UPDATE` (and `coupons` when set), rejects linked-table / already-paid / cancelled orders and total/payment mismatches, inserts `checkout_invoice_tickets` (`online_takeaway_order_id`), marks the order `paid` (and `completed` when already `ready`/`out_for_delivery`), redeems `coupon_id` if present (even when program switch is off / member disabled / expired), and awards takeaway loyalty points (`earn_takeaway`, base = `total_eur`, skipped when switch/member/loyalty off) in the same transaction; returns `{ ok, order, ticket_id, points_awarded }`. |
| `create_online_takeaway_order_with_coupon(restaurant_id, customer_id, coupon_id, coupon_amount, order)` | service_role | SECURITY DEFINER; locks store (`FOR SHARE`), member (`FOR SHARE`), and coupon (`FOR UPDATE`); validates program on, active member, issued non-expired non-`buffet_headcount` coupon, not occupied by dine-in or active takeaway, `subtotal_eur > coupon_amount`, and inserts order atomically. |
| `append_order_items(restaurant_id, session_id, table_id, display_name, new_items, priced_buffet_id)` | service_role | Sole guest/waiter append write (`writeAppendBatch`); session advisory lock + latest active order `FOR UPDATE`; jsonb `items` append or insert; prevents concurrent lost updates. When `new_items` holds buffet-priced dish lines, `priced_buffet_id` must equal `table_session_current_buffet_id` under the lock, else `{ok:false, code:'buffet_changed'}` (409). |
| `order_item_is_buffet_priced(item jsonb)` | — | Sole SQL「按套餐取价的菜品行」: not voided, not buffet_base/takeaway/packaging, not kitchen remake. Used by `append_order_items` (no TS twin) |
| `resume_table_session_ordering(restaurant_id, table_id)` | service_role | Set session `billing` → `open`; blocks whole-table when paid or ledger non-empty; `by_item` split always `confirmed`; even `confirmed` when partial pay else `cancelled` |
| `upsert_bill_split_request(restaurant_id, session_id, table_id, display_name, order_ids, split_mode, persons, result, total_amount, customer_nif)` | service_role | Atomic checkout request; merges amounts then `reconcile_split_result_paid_from_ledger`; not anon |
| `reconcile_split_result_paid_from_ledger(result, restaurant_id, session_id, total_amount, discount_rate)` | service_role | Sets each `result.paid` = `checkout_seat_dues.due = 0` |
| `checkout_seat_dues(restaurant_id, session_id, result, total_amount, discount_rate)` | service_role | Sole per-seat `unpaid_gross` + `due`; web twin `resolveCheckoutSeatDues` |
| `allocate_proportional_cents(total, weights[])` | service_role | Sole cent rounding; web twin `allocateProportionalCents` |
| `session_seat_payments(restaurant_id, session_id, person_index, party_id)` | service_role | Sole ledger rows of one seat (`party_id`, else legacy index) |
| `close_table_session_operational(restaurant_id, table_id, closed_reason, closed_by_user_id?)` | service_role | Operational force/nightly close: cancel unpaid splits, preserve orders (no void), close session; not anon |
| `claim_chain_owner_link(p_code_hash)` | service_role only | Consume a binding code and create one `chain_owner_links` row atomically; raises `code_invalid` / `owner_disabled` / `link_limit` (rollback keeps the code). |
| `chain_dish_ranking(p_windows)` | service_role only | jsonb array of dish totals across stores (grouped by item code + zh + pt name), ranked by quantity; summed in SQL so the 1000-row API cap cannot truncate it. `p_windows` = `[{restaurantId, from, to}]`, each store in its own calendar window (same argument in the three below). |
| `chain_bills(p_windows, p_channel, p_hide_empty, p_query, p_cursor_at, p_cursor_store, p_cursor_id, p_limit)` | service_role only | Rows of `chain_synced_table_sessions`, newest first, keyset paged; query matches table label or dish name; NULL limit = all. |
| `chain_abnormals(p_windows, p_risk, p_pending_only, p_cursor_at, p_cursor_store, p_cursor_id, p_limit)` | service_role only | Rows of view `chain_abnormal_rows` (on-prem synced snapshot ∪ cloud live table, one shape; service_role only), newest first, keyset paged. |
| `chain_ledger_totals(p_windows)` | service_role only | jsonb array per store: bills, abnormal, high, pending, amountImpact — counted over the same rows as the two lists. |
| `ensure_guest_customer(restaurant_id, phone, name, locale, source)` | service_role | Find/create the guest file by phone; null when the switch is off. Called only by trigger `link_guest_customer` (BEFORE INSERT on reservations / online_takeaway_orders), where any error → warning + null customer_id: it never blocks a booking or order |
| `clear_guest_info(restaurant_id, kind, id, operator_id, operator_name, operator_role)` | service_role | Staff clear one finished booking/takeaway (logs `GUEST_INFO_CLEARED`); works with the switch off |
| `clear_expired_guest_info(restaurant_id, execute, operator…)` | service_role | Manual bulk clear of finished records submitted > 90 days ago + idle guest files; `execute=false` previews with the same conditions |
| `anonymize_customer(restaurant_id, customer_id, execute, include_unlinked, operator…)` | service_role | Preview / execute one-tap erase; refused while the customer has open bookings or orders |
| `update_customer_staff_notes(…)`, `search_customers(restaurant_id, q, limit, offset)` | service_role | Tags + note (log keeps field names only); list/search |
| `request_customer_auth(restaurant_id, email, otp_hash, token_hash, draft, change_customer_id?)` | service_role | Caps + new verification token; `{status: send\|silent\|rate_limited\|email_taken\|not_found}`; `silent` = disabled member, no e-mail |
| `verify_customer_auth(restaurant_id, email, email_hmac, otp_hash, token_hash, profile, session_hash, user_agent, change_customer_id?)` | service_role | Code or link → join / sign in / e-mail change; failures return a status so wrong attempts are committed (5 max) |
| `ensure_customer_web_pass(…)`, `update_member_profile(…)`, `report_member_card_lost(restaurant_id, customer_id)` | service_role | Web card, own details, card loss (revokes cards + sessions, new member_code) |
| `verify_member_phone(restaurant_id, customer_id, phone, execute, release_open, operator…)` | service_role | Phone checked in person: merges the guest file with this phone or takes it from another member; `execute=false` previews |
| `set_member_disabled(…)`, `set_member_birthday(…)` | service_role | Staff changes; both logged |
| `issue_coupons(restaurant_id, customer_ids?, campaign_id?, reward_type, amount, reward_payload, valid_days, total_limit?, unlimited, client_request_id, execute, operator…)` | service_role | Sole coupon issuing path (null ids = all active members; campaign id = its reward); all or nothing; `execute=false` previews; idempotent per request id |
| `check_coupon_reward(restaurant_id, reward_type, amount, payload, unlimited)` | service_role | Sole reward check: shape, per-coupon limits, dish exists (returns payload + name snapshot) |
| `save_coupon_campaign(…)`, `set_coupon_campaign_enabled(…)`, `save_coupon_settings(…)`, `void_coupon(restaurant_id, coupon_id, reason, operator…)` | service_role | Campaigns, limits, voiding an unused coupon; all logged |
| `search_coupons(restaurant_id, customer_id?, q, states?, limit, offset)`, `search_coupon_recipients(restaurant_id, q, limit)` | service_role | Coupon list (staff list, one customer, guest's own) with derived state; members who can receive one |
| `change_checkout_coupons(restaurant_id, bill_split_id, add[], remove[], customer_id, selected_by, clear_discount, operator…)` | service_role | Sole write of checkout_coupon_selections; returns a status, nothing is saved on refusal |
| `request_whole_table_checkout_with_coupons(…)` | service_role | Guest call + its coupons in one transaction: a refused coupon means nothing was called |
| `match_checkout_coupons(bill_split, coupons)` | service_role | Collecting: compares the server-priced coupons with the selected ones |
| `menu_items_coupon_usage(restaurant_id, item_ids)` | service_role | Unused coupons + running campaigns for dishes about to be deleted; `delete_menu_items` stops those campaigns |
| `take_platform_auth_email(limit)` | service_role | Atomic "+1 unless full" on `platform_auth_email_usage` |
| `clear_restaurant_business_data(p_restaurant_id)` | service_role only | Owner pre-delivery wipe: sessions/orders/checkout/reservations/online takeaway orders/customers + invoice tickets/print jobs/analytics/logs/party groups; keeps menu/tables/staff/print setup. Never touches fiscal invoices. |
| `compute_session_payment_gap(restaurant_id, session_id)` | service_role | Returns payable/paid/gap + `is_unpaid_close` for an active session |
| `close_table_session_manual(restaurant_id, table_id, operator_user_id, closed_reason, confirm_close, unpaid_reason?, unpaid_reason_detail?)` | service_role | Manual unpaid/force close. Operator: `restaurants.owner_id` or any active staff. App enforces `tables.force_close`; validates unpaid reason; returns audit snapshot (audit rows via `recordAudit`) |
| `transfer_table_session(restaurant_id, from_table_id, to_table_id, operator_user_id?)` | service_role | Move open session between tables; operator via `assert_restaurant_session_operator` (owner_id or active staff waiter\|frontdesk\|cashier\|owner\|custom). App enforces `tables.transfer`. |
| `merge_table_sessions(restaurant_id, source_table_id, target_table_id, operator_user_id?)` | service_role | Merge two table sessions; one table one buffet: raises `buffet_mismatch` when the two tables' current buffets differ (incl. one side without a buffet); same package sums headcount and re-resolves the price at merge time; raises `merge_after_payment` when either session has collected payments (checked under the same per-session advisory lock as confirm payment); same operator gate as transfer. App enforces `tables.merge` (route → 409 `buffet_mismatch` / `merge_after_payment`). |
| `assert_restaurant_session_operator(restaurant_id, operator_user_id)` | service_role | Transfer/merge operator gate: restaurant `owner_id` or active staff role in waiter\|frontdesk\|cashier\|owner\|custom |
| `merge_multiple_table_sessions(restaurant_id, source_table_ids[], target_table_id)` | service_role | Multi-source merge |
| `resolve_buffet_prices(restaurant_id, buffet_id, at?)` | authenticated (staff `BuffetPricePreview`), service_role | Buffet price resolution (nearest slot that has rules for this buffet); uses `buffet_calendar_kind` + `buffet_slot_distance_seconds`. Returns `adult_price, child_price, rule_id, time_slot_id, adult_enabled, child_enabled` (all null when no rule; since 20261108140000) |
| `buffet_slot_distance_seconds(start, end, at)` | authenticated, service_role | Sole「时段离现在多远」(0 inside; cross-midnight slots; outside wrap = 1 day). TS twin `slotDistanceMinutes` in `lib/menu-time-slot` |
| `buffet_calendar_kind(restaurant_id, at)` | authenticated, service_role | Sole Lisbon calendar kind: holiday/special override → weekend (Sat/Sun or Friday ≥ `buffet_friday_weekend_from`) → weekday |
| `buffet_openable_ids(restaurant_id, at?)` | service_role | Sole「可开台」: active buffets with an active in-date rule in the store's current slot (nearest of all today's slots) for today's calendar kind. Gate for cold open + buffet switch (409 `buffet_not_available_now`). GET `…/staff/waiter/buffet` full body (version or slot miss only) returns those ids plus their adult/child prices; unchanged ensure does not re-resolve |
| `buffet_current_slot_id(restaurant_id, at?)` | service_role | Sole「当前时段」id (same nearest-slot ladder as `buffet_openable_ids`); staff openable ensure pairs with `buffet_config_version` |
| `replace_menu_item_buffet_prices(restaurant_id, menu_item_id, prices jsonb)` | service_role | Atomic replace of one dish's `menu_item_buffet_prices` set (`[{buffet_id, price≥0, blocked_availability?: [...] | null}]`, no duplicates); dish form save |
| `validate_menu_blocked_availability(restaurant_id, entries jsonb)` | service_role | Validates & deduplicates `blocked_availability` (`weekday|weekend|holiday` × restaurant's `buffet_time_slots`) |
| `delete_menu_items(restaurant_id, item_ids[])` | service_role | Sole atomic dish deletion: locks rows `FOR UPDATE`, rejects (`menu_item_in_use`) only when an `open` session has an active unsent round (`collecting`/`pending_confirm`/`finalize_failed`) holding the dish, then deletes so `ON DELETE CASCADE` clears closed round lines |
| `table_session_current_buffet_id(table_sessions)` | service_role | Sole SQL「这桌当前套餐」: newest non-voided `buffet_base` line with `buffet_id` in the session's orders (NULL = none). Also a PostgREST computed column (`current_buffet_id:table_session_current_buffet_id`, guest gate session). TS twin `currentTableBuffetLine`; parity test `buffet-current-parity.test.ts` |
| `get_active_restaurant_table(restaurant_id, table_id)` | — | Resolve non-deleted table row |
| `auth_owned_restaurant_ids()` | authenticated (RLS), service_role | SECURITY DEFINER helper for owner RLS |
| `auth_staff_restaurant_ids()` | authenticated (RLS), service_role | SECURITY DEFINER helper for staff RLS |
| `is_active_restaurant_staff(restaurant_id, roles?)` | authenticated (RLS), service_role | Staff role-name check (default kitchen+waiter); not for configurable board Realtime |
| `staff_has_restaurant_permission(restaurant_id, permissions[])` | authenticated (RLS), service_role | Staff capability check via `restaurant_roles.permissions` (any match); excludes print_agent |
| `upsert_table_order_round_line(...)` | service_role | Sole guest round-line upsert: `settle_expired_table_order_round_cooldown` then `FOR UPDATE`; round-cap + optional meal free-cap (`checkSushiLimitForCartLine` formula); qty_mode set\|add; contract `sushi-round-ordering.zh.md` §2.3 |
| `settle_expired_table_order_round_cooldown(session_id)` | service_role | Sole kitchen-cooldown settle: clear expired `table_sessions.sushi_round_cooldown_until`; close legacy `cooldown` rounds (copy until onto session); returns `cooldown_active`\|`closed`\|`noop` — does not block basket writes; GET / upsert / submit call this |
| `delete_table_order_round_line(session_id, guest_client_id, line_id)` | service_role | Sole guest round-line delete under the same session advisory lock as upsert |

Triggers / internal: `handle_updated_at`, `enforce_print_station_same_restaurant`, `seed_default_print_stations_for_restaurant`, `seed_default_restaurant_tables_for_restaurant`, `recalc_order_total_from_items`, `void_active_buffet_lines_in_items`, `void_all_line_items_for_forced_close`, `merge_split_result_paid`, `rls_auto_enable`.

## Storage

Bucket `menu-images` (public read). Owner- and frontdesk-scoped write policies on `storage.objects`; path `{restaurant_id}/{menu_item_id}.{ext}`. Also holds dish motion videos (`video/mp4`, `{restaurant_id}/{menu_item_id}/{key}-detail|rail.mp4`); a non-NULL `allowed_mime_types` must include `video/mp4` (20261030210000).

## Realtime (`supabase_realtime` publication)

Filtered subscriptions need `REPLICA IDENTITY FULL` on: `orders`, `table_sessions`, `bill_splits`, `print_jobs`, `bill_sync_jobs`, `cash_drawer_jobs`, `reservations`, `online_takeaway_orders`, buffet tables. `table_checkout_signals` is INSERT-only (guest call/unlock/payment-update doorbell, filter `session_id`) and needs no REPLICA IDENTITY FULL.

**Mode B:** baseline omits publication membership → `apply-migrations.sh` always runs `deploy/on-prem/schema/ensure_realtime_publication.sql` (`orders`, `table_sessions`, `bill_splits`, `print_jobs`, `bill_sync_jobs`, `cash_drawer_jobs`, `table_checkout_signals`, `reservations`, `online_takeaway_orders`). See on-prem pack doc §2.3.

## Domain Values / Check Constraints

bill_splits.split_mode: whole_table | even | by_item（DB check 仍允许 legacy `custom`，应用层已不再读写）  
bill_splits.status: pending | confirmed | requested | paid | cancelled  
buffet_calendar_overrides.kind: holiday | special  
buffet_price_rules.calendar_kind: weekday | weekend | holiday | special  
dish_feedback.vote: up | down  
orders.status: pending | cooking | done  
print_jobs.type: order_receipt | station_ticket | pre_bill  
print_jobs.status: pending | processing | done | failed  
platform_admin_accounts.role: support | admin  
restaurant_staff_accounts.role: kitchen | waiter | cashier | frontdesk | owner | print_agent | custom
restaurants.plan: basic | pro  
restaurants.pro_valid_until: timestamptz nullable — Pro membership expiry (Ops: Lisbon calendar day → that day 23:59:59.999 Europe/Lisbon, same as license_valid_until); effective Pro also requires license_valid_until when set  
subscription_base_product (id: text PK 'default', price_month_eur: numeric >=0, price_year_eur: numeric >=0, updated_at: timestamptz) — platform base subscription list price (EUR); store quote = base + Pro grants  
pro_feature_products (feature_key: text PK [value_analytics|abnormal_ops|operation_logs|menu_dish_video|menu_dish_list_video|online_reservation], price_month_eur: numeric >=0, price_year_eur: numeric >=0, active: boolean, updated_at: timestamptz) — platform Pro add-on price catalog (EUR); list video requires dish-video grant  
restaurant_pro_feature_grants (restaurant_id: uuid FK -> restaurants.id, feature_key: text, created_at: timestamptz; PK (restaurant_id, feature_key)) — per-restaurant Pro feature entitlements (usable only when Pro effective; sanitize drops list without dish video; `online_reservation` is Ops-only — never a trial/new-store default)   Write only via `replace_restaurant_pro_feature_grants(p_restaurant_id, p_feature_keys)` → boolean changed (service_role; one transaction, bumps menu_catalog_version + signals only on change).
platform_pro_settings (id: text PK default 'default', premium_keys: jsonb, wechat_url: text nullable, whatsapp_url: text nullable, updated_at: timestamptz) — legacy singleton; do not use for new gates (pricing+grants tables above)  
restaurants.print_locale: zh | en | pt
restaurants.country_code: ISO 3166-1 alpha-2 (e.g. PT, CN)  
restaurants.order_radius_meters: 10..10000 (column default 500; existing rows unchanged by default migration)  
table_sessions.status: open | billing | closed
reservations.status: new | confirmed | declined  
reservations.guest_locale: pt | en | zh

## Indexes

abnormal_operations:

- abnormal_operations_pkey: PK btree(id)
- idx_abnormal_operations_restaurant_created: btree(restaurant_id, created_at DESC)
- idx_abnormal_operations_restaurant_status: btree(restaurant_id, status)
- idx_abnormal_operations_restaurant_unpaid_session: btree(restaurant_id, session_id) WHERE type = UNPAID_TABLE_CLOSED AND session_id IS NOT NULL

operation_logs:

- All `CUSTOMER_*` and `COUPON*` rows (`PERMANENT_ACTION_TYPES`) are permanent: the nightly purge skips them.
- Retention: `restaurants.operation_log_retention_days` (7–90, default 7). `resolveOperationLogRetentionDays` drives list query window, date picker bounds, and nightly purge cutoff per restaurant.
- Purge: existing Vercel cron `/api/cron/nightly-close-sessions` runs `purgeExpiredOperationLogs` before the auto-close due gate (cloud + on-prem).

- operation_logs_pkey: PK btree(id)
- idx_operation_logs_restaurant_created: btree(restaurant_id, created_at DESC)

bill_splits:

- bill_splits_pkey: PK btree(id)
- idx_bill_splits_restaurant: btree(restaurant_id)
- idx_bill_splits_session: btree(session_id)
- idx_bill_splits_one_active_per_session: unique btree(session_id) WHERE session_id IS NOT NULL AND status IN (pending, confirmed, requested)

buffet_calendar_overrides:

- buffet_calendar_overrides_pkey: PK btree(restaurant_id, on_date)

buffet_price_rules:

- buffet_price_rules_pkey: PK btree(id)
- idx_buffet_price_rules_lookup: btree(restaurant_id, buffet_id, time_slot_id, calendar_kind) WHERE is_active = true

buffet_time_slots:

- buffet_time_slots_pkey: PK btree(id)
- buffet_time_slots_restaurant_id_id_key: unique btree(restaurant_id, id)
- idx_buffet_time_slots_restaurant: btree(restaurant_id)

buffets:

- buffets_pkey: PK btree(id)
- idx_buffets_restaurant: btree(restaurant_id)

dish_feedback:

- dish_feedback_pkey: PK btree(id)
- idx_dish_feedback_restaurant_created: btree(restaurant_id, created_at DESC)
- idx_dish_feedback_vote: btree(restaurant_id, vote)
- uniq_dish_feedback_session_item: unique btree(session_id, menu_item_id)

feedback_sessions:

- feedback_sessions_pkey: PK btree(id)
- idx_feedback_sessions_restaurant_created: btree(restaurant_id, created_at DESC)
- uniq_feedback_session: unique btree(session_id)

menu_categories:

- idx_menu_categories_code_per_parent: unique btree(restaurant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim((item_code)::text))) WHERE (item_code IS NOT NULL) AND (btrim((item_code)::text) <> ''::text)
- idx_menu_categories_print_station: btree(print_station_id) WHERE print_station_id IS NOT NULL
- idx_menu_categories_restaurant: btree(restaurant_id, parent_id, sort_order)
- menu_categories_pkey: PK btree(id)

menu_items:

- idx_menu_items_category: btree(restaurant_id, category)
- idx_menu_items_category_id: btree(restaurant_id, category_id)
- idx_menu_items_category_sort_order: unique btree(restaurant_id, category_id, sort_order) WHERE category_id IS NOT NULL
- idx_menu_items_uncategorized_sort_order: unique btree(restaurant_id, sort_order) WHERE category_id IS NULL
- idx_menu_items_code_per_restaurant: unique btree(restaurant_id, lower(btrim((item_code)::text))) WHERE (item_code IS NOT NULL) AND (btrim((item_code)::text) <> ''::text)
- idx_menu_items_note_preset_group_ids: gin(note_preset_group_ids)
- idx_menu_items_allergen_codes: gin(allergen_codes)
- idx_menu_items_flavor_codes: gin(flavor_codes)
- idx_menu_items_time_slot: btree(time_slot_id) WHERE time_slot_id IS NOT NULL
- idx_menu_items_print_station: btree(restaurant_id, print_station_id) WHERE print_station_id IS NOT NULL
- idx_menu_items_restaurant: btree(restaurant_id)
- menu_items_pkey: PK btree(id)

menu_recommended_items:

- menu_recommended_items_pkey: PK btree(id)
- menu_recommended_items_restaurant_item_unique: unique btree(restaurant_id, menu_item_id)
- menu_recommended_items_restaurant_sort_unique: unique btree(restaurant_id, sort_order)
- idx_menu_recommended_items_restaurant_sort: btree(restaurant_id, sort_order, created_at)

orders:

- idx_orders_restaurant: btree(restaurant_id)
- idx_orders_restaurant_table_id: btree(restaurant_id, table_id)
- idx_orders_session: btree(session_id)
- idx_orders_status: btree(restaurant_id, status)
- idx_orders_restaurant_status_updated_at: btree(restaurant_id, status, updated_at DESC)
- orders_pkey: PK btree(id)

print_agent_devices:

- idx_print_agent_devices_restaurant: btree(restaurant_id)
- print_agent_devices_pkey: PK btree(id)

print_agent_version_changes:

- print_agent_version_changes_device_idx: btree(device_id, changed_at desc)

print_agent_pairings:

- idx_print_agent_pairings_claim_lookup: btree(code) WHERE (consumed_at IS NULL) AND (revoked_at IS NULL)
- idx_print_agent_pairings_restaurant_expires: btree(restaurant_id, expires_at DESC)
- idx_print_agent_pairings_restaurant_pending: btree(restaurant_id, expires_at DESC) WHERE (consumed_at IS NULL) AND (revoked_at IS NULL)
- print_agent_pairings_pkey: PK btree(id)

print_jobs:

- idx_print_jobs_restaurant_status_created: btree(restaurant_id, status, created_at DESC)
- idx_print_jobs_restaurant_table_id: btree(restaurant_id, table_id, created_at DESC) WHERE table_id IS NOT NULL
- uq_print_jobs_station_ticket_batch_station: UNIQUE btree(restaurant_id, payload->>'order_id', payload->>'batch_id', payload->>'print_station_id') WHERE type='station_ticket' AND NOT payload ? 'duplicate_of' (sole station-ticket dedupe; historical dupes tagged payload.duplicate_of)
- print_jobs_pkey: PK btree(id)

print_stations:

- idx_print_stations_restaurant: btree(restaurant_id, sort_order, created_at)
- print_stations_pkey: PK btree(id)

platform_admin_accounts:

- platform_admin_accounts_pkey: PK btree(id)
- platform_admin_accounts_user_id_key: unique btree(user_id)

platform_admin_audit_log:

- idx_platform_admin_audit_log_created: btree(created_at DESC)
- idx_platform_admin_audit_log_restaurant: btree(restaurant_id) WHERE restaurant_id IS NOT NULL
- platform_admin_audit_log_pkey: PK btree(id)

restaurant_staff_accounts:

- restaurant_staff_accounts_pkey: PK btree(id)
- restaurant_staff_accounts_restaurant_id_idx: btree(restaurant_id)
- restaurant_staff_accounts_user_id_idx: btree(user_id)
- restaurant_staff_accounts_user_id_key: unique btree(user_id)
- restaurant_staff_accounts_one_print_agent_per_restaurant: unique btree(restaurant_id) WHERE role = 'print_agent'

restaurant_tables:

- idx_restaurant_tables_restaurant_active: btree(restaurant_id, sort_order) WHERE deleted_at IS NULL
- restaurant_tables_active_display_name_unique: unique btree(restaurant_id, display_name) WHERE deleted_at IS NULL
- restaurant_tables_pkey: PK btree(id)

restaurants:

- idx_restaurants_suspended_at: btree(suspended_at) WHERE suspended_at IS NOT NULL
- restaurants_pkey: PK btree(id)
- restaurants_slug_key: unique btree(slug)

table_sessions:

- idx_table_sessions_merge_into: btree(merge_into_session_id)
- idx_table_sessions_restaurant_table_id: btree(restaurant_id, table_id)
- idx_table_sessions_restaurant_closed_at: btree(restaurant_id, closed_at DESC) WHERE status = 'closed'
- idx_table_sessions_status: btree(restaurant_id, status)
- table_sessions_pkey: PK btree(id)
- uniq_active_table_session: unique btree(restaurant_id, table_id) WHERE status = ANY (ARRAY['open'::text, 'billing'::text])

analytics_daily_restaurant_stats:

- analytics_daily_restaurant_stats_pkey: PK btree(restaurant_id, business_date)
- idx_analytics_daily_restaurant_stats_restaurant_date: btree(restaurant_id, business_date DESC)

analytics_daily_menu_item_consumption:

- analytics_daily_menu_item_consumption_pkey: PK btree(restaurant_id, business_date, menu_item_id)
- idx_analytics_daily_menu_item_consumption_restaurant_date: btree(restaurant_id, business_date DESC)

## RLS / Policies

Common helpers:

- Owner access usually means `restaurant_id IN (SELECT restaurants.id FROM restaurants WHERE restaurants.owner_id = auth.uid())` or `owner_id = auth.uid()`.
- Staff access uses `is_active_restaurant_staff(restaurant_id[, roles])`, `auth_staff_restaurant_ids()`, or `auth_owned_restaurant_ids()`.
- Several policies use role `{public}` but still rely on `auth.uid()` inside the predicate; treat these as auth-dependent owner checks, not necessarily anonymous write access.

abnormal_operations:

- SELECT: authenticated owner by restaurant ownership.
- UPDATE: authenticated owner by restaurant ownership, with matching `WITH CHECK`.
- INSERT: service role only (route handlers via admin client); no authenticated INSERT policy.

operation_logs:

- RLS enabled; no authenticated SELECT/INSERT/UPDATE policies (service role writes only via admin client in P1).

reservations:

- SELECT (`reservations_staff_select`): authenticated owner via `auth_owned_restaurant_ids()` or staff via `staff_has_restaurant_permission(restaurant_id, ['dashboard.reservations.view'])` — lets the dashboard Realtime doorbell through.
- No anon access; no authenticated INSERT/UPDATE/DELETE (guest via RPC `create_reservation`, staff via app APIs, both service role).

bill_splits:

- SELECT: authenticated cashier via `is_active_restaurant_staff(restaurant_id, ['cashier'])`.
- SELECT: authenticated owner by restaurant ownership.
- UPDATE: authenticated owner by restaurant ownership, with matching `WITH CHECK`.

buffet_calendar_overrides:

- SELECT: public read (`true`).
- INSERT/UPDATE/DELETE: owner by restaurant ownership.

buffet_price_rules:

- SELECT: public read (`true`).
- INSERT/UPDATE/DELETE: owner by restaurant ownership.

buffet_time_slots:

- SELECT: public read (`true`).
- INSERT/UPDATE/DELETE: owner by restaurant ownership.

buffets:

- SELECT: public read (`true`).
- INSERT/UPDATE/DELETE: owner by restaurant ownership.

dish_feedback:

- INSERT/UPDATE/SELECT: service role only (Next.js `/customer/dish-feedback` and dashboard admin reads). No anon/authenticated ALL policy — do not reintroduce `dish_feedback_public_all`. On-prem install checklist: `docs/technical/on-prem-security-baseline.zh.md` §2.

feedback_sessions:

- INSERT/UPDATE/SELECT: service role only (same API + bill SSR). No anon/authenticated ALL policy — do not reintroduce `feedback_sessions_public_all`.

menu_categories:

- SELECT: public read (`true`).
- ALL: owner by restaurant ownership.
- ALL: authenticated frontdesk via `is_active_restaurant_staff(restaurant_id, ['frontdesk'])`.

menu_items:

- SELECT: public read (`true`).
- ALL: owner by restaurant ownership.
- ALL: authenticated frontdesk via `is_active_restaurant_staff(restaurant_id, ['frontdesk'])`.

menu_item_buffet_prices:

- SELECT: public read (`true`, same as `menu_items` — guest catalog).
- ALL: authenticated owner by restaurant ownership.
- ALL: authenticated staff with `staff_has_restaurant_permission(restaurant_id, ['dashboard.menu.view'])`.

menu_recommended_items:

- SELECT: public read (`true`).
- ALL: owner by restaurant ownership.
- ALL: authenticated frontdesk via `is_active_restaurant_staff(restaurant_id, ['frontdesk'])`.

orders:

- INSERT: service role only (Next.js `/orders/append` and other admin writers). No anon/authenticated INSERT policy — do not reintroduce `orders_public_insert`. On-prem install checklist: `docs/technical/on-prem-security-baseline.zh.md` §2.
- SELECT (anon): `orders_anon_select_open_session` — `table_session_is_open_or_billing(session_id)` only (customer menu Realtime + session reads).
- SELECT (authenticated kitchen): `orders_kitchen_staff_select` — `is_active_restaurant_staff(restaurant_id, ['kitchen'])`.
- SELECT: authenticated owner by restaurant ownership.
- SELECT: authenticated staff via `is_active_restaurant_staff(restaurant_id)`.
- SELECT: authenticated cashier via `is_active_restaurant_staff(restaurant_id, ['cashier'])`.
- UPDATE: public owner by restaurant ownership.
- UPDATE: authenticated kitchen/waiter via `is_active_restaurant_staff(restaurant_id, ['kitchen','waiter'])`, with matching `WITH CHECK`.

print_agent_devices:

- SELECT: owner by restaurant ownership.

print_agent_version_changes:

- No policies; anon/authenticated revoked. Read by the server with the device list.

print_agent_pairings:

- SELECT/UPDATE: owner by restaurant ownership.
- INSERT: owner by restaurant ownership, with `WITH CHECK`.

print_jobs:

- SELECT/UPDATE/DELETE: owner by restaurant ownership.
- INSERT: owner by restaurant ownership, with `WITH CHECK`.
- SELECT: authenticated `print_agent` staff via `is_active_restaurant_staff(restaurant_id, ['print_agent'])` (Realtime listen only; no write).

print_stations:

- SELECT: public read (`true`).
- ALL: owner by restaurant ownership.
- ALL: authenticated frontdesk via `is_active_restaurant_staff(restaurant_id, ['frontdesk'])`.

platform_admin_accounts:

- RLS enabled; **no policies** — `@mesa/ops` uses service role after session check.

platform_admin_audit_log:

- RLS enabled; **no policies** — `@mesa/ops` uses service role after session check.

restaurant_staff_accounts:

- ALL: authenticated owner through `auth_owned_restaurant_ids()`, with matching `WITH CHECK`.
- SELECT: authenticated staff can select own active staff account where `user_id = auth.uid()` and `disabled_at IS NULL`.

restaurant_tables:

- ALL: owner by restaurant ownership.
- SELECT: authenticated active staff kitchen/waiter/cashier can read non-deleted tables where `deleted_at IS NULL`.

restaurants:

- SELECT/INSERT/UPDATE/DELETE: owner where `owner_id = auth.uid()`; insert requires `owner_id = auth.uid()`.
- SELECT: authenticated staff can select restaurants from `auth_staff_restaurant_ids()`.

table_sessions:

- SELECT: authenticated owner by restaurant ownership.
- UPDATE: authenticated owner by restaurant ownership, with matching `WITH CHECK`.
- SELECT: authenticated staff via `staff_has_restaurant_permission(restaurant_id, ['dashboard.waiter_board.view','floor.waiter_board.view'])` (Realtime CDC / board listen; same capability keys as board API entry).

## Important Notes

- Multi-tenant root entity is `restaurants`; most business tables reference `restaurant_id`.
- Auth ownership/staff users are linked through `auth.users`.
- Table lifecycle: `restaurant_tables` defines physical/logical tables; `table_sessions` tracks open/billing/closed dining sessions.
- Ordering flow: `orders` stores item payloads in `items` jsonb and links to restaurant/table/session. Each line snapshots `item_code` and `category_code_path` (root→leaf category codes) at append time for print labels. Guest/waiter append requires `client_request_id`; `order_append_idempotency` UNIQUE(session_id, client_request_id) replays completed intents without re-merging items.
- Billing flow: `bill_splits` supports even/by-item splits (legacy `custom` still allowed by DB check, no longer written) and stores calculated result in jsonb. At most one active (`pending`/`confirmed`/`requested`) row per `session_id` (partial unique index).
- Checkout request: `upsert_bill_split_request(...)` — advisory lock per session; `FOR UPDATE` on active split; merges row amounts then reconciles `paid` from `session_collected_payments`; sets `table_sessions` to `billing`.
- Checkout confirm payment: `confirm_bill_split_payment(..., party_id, ...)` — advisory lock per session when `session_id` set; same `client_request_id` replays the stored payment (`newly_paid=false`, no second ledger row; different bill/`party_id`/amount → `client_request_id_conflict`); `FOR UPDATE` on `bill_splits`; amount must equal `checkout_seat_dues.due` exactly (0 due → `already_paid`); appends `session_collected_payments` with `party_id`; reconciles all `result.paid` via `session_seat_collected`; closes `table_sessions` when every row settled.
- Resume ordering: `resume_table_session_ordering(...)` — sets session `open`; ledger unchanged; whole-table blocked if paid or ledger has rows; **`by_item` always `confirmed`**; even `confirmed` when partial pay else `cancelled`. Product rules: `docs/checkout-resume-ordering.zh.md`.
- Operational close: `close_table_session_operational(...)` — advisory lock; cancels unpaid splits; preserves orders (no void); closes session. Force `closed_reason`: waiter_closed / owner_forced / frontdesk_forced / cashier_forced / auto_nightly.
- Settled close RPC `close_table_session_settled` was dropped in `20261005190000`; a paid-off table closes in the last `confirm_bill_split_payment`, an unpaid one via `close_table_session_operational`. `table_sessions.settled_payable_amount` and the legacy `closed_reason` values stay for history.
- Menu routing: `menu_categories` and `menu_items` can each map to `print_stations`.
- Recommended dishes: `menu_recommended_items` is a merchandising list (not a category, not `menu_items.is_recommended`). Customer catalog exposes ordered `recommendedItemIds`.
- Print agent flow: `print_agent_pairings` issues six-digit pairing codes; `print_agent_devices` stores paired agent state; `print_jobs` stores queued print work. Each restaurant has one system `print_agent` staff account (created on ops restaurant create / claim ensure / backfill); claim may return Supabase Auth `access_token`/`refresh_token`/`anon_key` for Realtime; agentjwt remains for claim/status APIs. Owner staff UI/API hide and lock that account.
- `restaurants.print_agent_config` JSON: `{ schedule?, poll?, credential_ttl_days?, default_receipt_station_id?, station_slip_show_category_group?, han_bitmap_font_px?, kitchen_ready_after_minutes? }` — writers merge owned slices onto the existing document (schedule/poll vs TTL+category vs receipt station vs kitchen ready-after). `credential_ttl_days` integer **1–365** (default **365**) sets JWT `exp` and `print_agent_devices.valid_until` on the next successful `claim` (功能管理). `kitchen_ready_after_minutes` integer **3–30** (default **10**) is edited only on 功能管理. `han_bitmap_font_px` is **legacy** (Agent ≥0.5.58 uses agent-local config, default 22); Mesa print settings no longer edit or enqueue it.
- Platform ops (`@mesa/ops`): `platform_admin_accounts` links Farvoo staff to `auth.users`; `platform_admin_audit_log` records cross-tenant actions. **No RLS policies** — accessed via service role only after session check in ops API. Restaurant suspend/resume sets `restaurants.suspended_at` + `suspension_reason` (null on resume). On-prem entitlement: `deployment_mode`, `license_valid_until`, `restaurant_installations`, lease fields; ops UI `/ops/licenses`; claim/check-in under `/api/platform/license/*` (install credential). Runtime gate remains `suspended_at` only (ADR-004).
- Menu availability schedule: `menu_items.blocked_availability` (default `[]` = all served) + optional per-buffet override `menu_item_buffet_prices.blocked_availability` (`NULL` = inherit dish default, `[]` = all served) store blocked `(weekday|weekend|holiday, time_slot_id)` pairs; `special` calendar days are ignored (always served). A table session locks both slot and calendar kind at `opened_at` (`lib/menu-time-slot`, same distance/calendar ladder as `resolve_buffet_prices` / `buffet_calendar_kind`); deleting a `buffet_time_slots` row strips its entries via trigger.
- Dish unit price (sole TS `menuItemUnitPriceForChannel`): takeaway → takeaway price (> 0) else `menu_items.price`, never buffet config; dine-in → the table's current buffet (`table_session_current_buffet_id` / `currentTableBuffet`) row in `menu_item_buffet_prices` when set, else `menu_items.price`. Catalog, cart, append (`resolveAppendCartItems`) and sushi round lines (free = priced 0) all use it.
- The buffet is locked once the table is opened (floor `packageLocked` + 409 `buffet_switch_locked`); headcount stays adjustable (paid floor). Dish prices follow that buffet (`menu_item_buffet_prices`, else original). There is no buffet-switch repricing (`switch_table_buffet` dropped in `20261119120000`). Guest QR menus show only that buffet's configured dishes when any available served dish has one (client-side only, no server gate).
- Buffet pricing: `buffets` + `buffet_time_slots` + `buffet_calendar_overrides` + `buffet_price_rules` model time/calendar-sensitive prices. Rule match: Lisbon date ≥ `valid_from` and (`valid_to` is null or date ≤ `valid_to`); null `valid_to` = long-term.
- Soft deletion appears only on `restaurant_tables.deleted_at` in this schema extract.
- Indexes and RLS summaries below match the squashed baseline; verify against the SQL file when in doubt.

## When To Read Full SQL

Read `supabase/migrations/20240101000000_initial_schema.sql` when:

- changing constraints, generated columns, defaults, or check expressions
- debugging RLS, grants, storage policies, or security behavior
- adding/removing indexes or RPC definitions
- changing foreign keys

After schema edits: append a new timestamped migration (do not edit the baseline in place unless squashing again).



## Per-ticket checkout (always on; one phone = one name = one ticket)

Spec: `docs/guest-individual-checkout.zh.md`. Guest by-item claim is per-ticket and does **not** set session `billing` (phone hold via ticket calls). Whole-table / even calls set session `billing` via `upsert_bill_split_request` (sole table-level order lock). A guest phone calls exactly one by-item ticket (`submitIndividualCall` rejects more). One shared `bill_splits` plan per session; `bill_split_ticket_calls` rows are written/read only for `split_mode=by_item` (whole_table/even use session resume-ordering only — sole sync `bill_splits_individual_sync`, sole status refresh `individual_refresh_split_status` no-ops non-by_item). For by_item, `bill_splits.status` = `requested` iff `staff_checkout_requested_at` is set or some called, unpaid ticket exists, else `confirmed`. `individual_checkout_apply(...)` is the sole guest call/unlock writer (revision check, locked-ticket guard, signals; **unlock deletes the unpaid ticket** — persons + result + call row — shifts `session_collected_payments.person_index` of later tickets in the same transaction; when no called-unpaid remains: with collected payment → `mark_bill_split_staff_checkout` so the table stays queued; with no collection → clear `staff_checkout_requested_at`); staff plan writes still use `upsert_bill_split_request`. Guests never see `client_id`.
