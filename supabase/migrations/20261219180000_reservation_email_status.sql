-- Track confirmation / decline email delivery per reservation request.
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS email_status text NULL
    CHECK (email_status IS NULL OR email_status IN ('sent', 'failed')),
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS email_error text NULL,
  ADD COLUMN IF NOT EXISTS last_emailed_status text NULL
    CHECK (last_emailed_status IS NULL OR last_emailed_status IN ('confirmed', 'declined'));

COMMENT ON COLUMN public.reservations.email_status IS
  'Latest guest decision email delivery state: sent | failed | null (not attempted yet).';
COMMENT ON COLUMN public.reservations.last_emailed_status IS
  'Which decision (confirmed | declined) was last successfully emailed, to prevent duplicate sends.';
