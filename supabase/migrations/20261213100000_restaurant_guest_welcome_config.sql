-- Guest QR-scan welcome page configuration (poster upload mode & live-buffet template mode).
-- Replaces the default 4-step ordering intro modal when enabled = true.

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS guest_welcome_config jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.restaurants.guest_welcome_config IS
  'Guest QR-scan welcome screen config (enabled, mode: template|poster, poster_urls, localized hero/child/legend/cta copy, hidden_buffet_ids). Follows app language & dark/light theme; prices always read live from buffets + buffet_price_rules.';
