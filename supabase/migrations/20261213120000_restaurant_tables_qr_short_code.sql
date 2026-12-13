-- Short, globally unique QR redirect code for every restaurant table.
-- QR stickers encode `/t/{short_code}` -> server redirects to `/{slug}/menu?table_id={id}`.
-- Existing long URLs remain supported; `short_code` stays stable across table renames.

ALTER TABLE public.restaurant_tables
  ADD COLUMN IF NOT EXISTS short_code text;

CREATE OR REPLACE FUNCTION public.generate_table_short_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alphabet CONSTANT text := '0123456789abcdefghjkmnpqrstvwxyz';
  v_bytes bytea;
  v_candidate text;
  v_i int;
BEGIN
  LOOP
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_candidate := '';
    FOR v_i IN 0..7 LOOP
      v_candidate := v_candidate || substr(v_alphabet, (get_byte(v_bytes, v_i) & 31) + 1, 1);
    END LOOP;
    IF NOT EXISTS (
      SELECT 1 FROM public.restaurant_tables WHERE short_code = v_candidate
    ) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;
END;
$$;

DO $$
DECLARE
  v_row record;
BEGIN
  FOR v_row IN
    SELECT id FROM public.restaurant_tables WHERE short_code IS NULL
  LOOP
    UPDATE public.restaurant_tables
       SET short_code = public.generate_table_short_code()
     WHERE id = v_row.id;
  END LOOP;
END;
$$;

ALTER TABLE public.restaurant_tables
  ALTER COLUMN short_code SET NOT NULL,
  ALTER COLUMN short_code SET DEFAULT public.generate_table_short_code();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'restaurant_tables_short_code_format'
      AND conrelid = 'public.restaurant_tables'::regclass
  ) THEN
    ALTER TABLE public.restaurant_tables
      ADD CONSTRAINT restaurant_tables_short_code_format
      CHECK (short_code ~ '^[0-9a-hjkmnp-tv-z]{6,12}$');
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS restaurant_tables_short_code_key
  ON public.restaurant_tables (short_code);
