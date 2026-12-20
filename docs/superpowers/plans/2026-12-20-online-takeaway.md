# Online Takeaway & Delivery Implementation Plan

> **Goal:** Build a Pro-gated (`online_takeaway`) guest online takeaway & delivery page (`/{slug}/order` and on-prem `/order`), copyable link & settings in store Settings (only visible when Pro + `online_takeaway` is active), staff dashboard order queue with Realtime alerts, and pluggable payment (Ifthenpay-ready) & delivery (Uber Direct / Glovo On-Demand-ready) provider adapters.

## Architecture

1. **Pro Feature Gate (`online_takeaway`)**:
   - Added to `PREMIUM_KEYS` and `OPS_ONLY_PREMIUM_KEYS` in `packages/shared/src/premium-tier.ts`.
   - Added to `pro_feature_products` & `restaurant_pro_feature_grants` CHECK constraints via migration.
   - Added to Ops `PREMIUM_LABELS` and Web `NAV_PREMIUM_KEY` + `permissions/registry.ts` (`dashboard.online_takeaway.view`, `dashboard.online_takeaway.manage`, `dashboard.online_takeaway.online.manage`, `settings.online_takeaway.manage`).
   - Store Settings only shows the Online Takeaway link & config section when Pro + `online_takeaway` is active.

2. **Database & Realtime (`supabase/migrations/20261220200000_online_takeaway.sql`)**:
   - `restaurants.online_takeaway_settings` (jsonb) & `restaurants.online_takeaway_paused` (boolean).
   - `online_takeaway_orders` table with `REPLICA IDENTITY FULL`, staff RLS (`dashboard.online_takeaway.view` or owner), `supabase_realtime` publication (plus `deploy/on-prem/schema/ensure_realtime_publication.sql`).
   - `create_online_takeaway_order` RPC for idempotent (`client_request_id`) guest order creation.

3. **Pluggable Providers (`apps/web/src/lib/online-takeaway/providers/`)**:
   - `payment-adapter.ts`: `OnlinePaymentProvider` interface + `MockOnlinePaymentProvider` (active when Ifthenpay keys are not yet configured) + `IfthenpayProvider` stub.
   - `delivery-adapter.ts`: `OnDemandDeliveryProvider` interface + `MockDeliveryProvider` + `UberDirectProvider` / `GlovoOnDemandProvider` stubs.

4. **Guest Surface (`/{slug}/order` & `/order`)**:
   - Reuses `loadCustomerRestaurantGate`, `CustomerStorefrontBand`, `AppearanceChromeGroup`, `loadCustomerMenuCatalogForDisplay` (filtered to takeaway-eligible items with `takeaway_price` and `resolveCustomerMenuCatalogView`), `mintBrowserUuid`.
   - Pickup vs Delivery mode toggle, pickup time slots from `business_hours` + `timezone`, delivery address + quote, NIF optional field, payment step, and live order tracking view (`?track=<id>&token=<token>`).

5. **Staff Dashboard (`apps/web/src/app/dashboard/r/[slug]/online-takeaway/page.tsx`) & Settings**:
   - Realtime new-order banner & alert (`useRestaurantRealtimeRefresh`), pause/resume toggle, Accept/Decline/Ready/Complete actions.
   - Settings card under `/dashboard/r/[slug]/settings` (only when Pro `online_takeaway` is enabled) with copyable Google link + `/settings/online-takeaway` configuration page.
