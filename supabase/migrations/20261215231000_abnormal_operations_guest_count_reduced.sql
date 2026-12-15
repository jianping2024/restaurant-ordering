-- Add standalone GUEST_COUNT_REDUCED type to abnormal_operations and backfill legacy rows.

ALTER TABLE public.abnormal_operations
  DROP CONSTRAINT IF EXISTS abnormal_operations_type_check;

ALTER TABLE public.abnormal_operations
  ADD CONSTRAINT abnormal_operations_type_check CHECK (
    type = ANY (
      ARRAY[
        'DISCOUNT_APPLIED'::text,
        'ITEM_DELETED'::text,
        'UNPAID_TABLE_CLOSED'::text,
        'GUEST_COUNT_REDUCED'::text
      ]
    )
  );

-- Reclassify historical guest-count reduction rows previously recorded under ITEM_DELETED.
UPDATE public.abnormal_operations
SET type = 'GUEST_COUNT_REDUCED'
WHERE type = 'ITEM_DELETED'
  AND before_data ? 'adultCount'
  AND after_data ? 'adultCount';
