-- Sole restaurant wall-clock zone: restaurants.timezone (Portugal: mainland / Madeira / Azores).
-- Replaces business_hours.timezone and every hard-coded 'Europe/Lisbon' in buffet SQL.

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Europe/Lisbon';

ALTER TABLE public.restaurants
  DROP CONSTRAINT IF EXISTS restaurants_timezone_check;
ALTER TABLE public.restaurants
  ADD CONSTRAINT restaurants_timezone_check
  CHECK (timezone IN ('Europe/Lisbon', 'Atlantic/Madeira', 'Atlantic/Azores'));

COMMENT ON COLUMN public.restaurants.timezone IS
  'Sole restaurant IANA zone for every local wall-clock / business-day rule (buffet slots & calendar, menu slots, guest order stop, auto-close, analytics days, staff time display). Platform license dates stay Europe/Lisbon.';

-- Move the value out of business_hours (sole home is the column).
UPDATE public.restaurants
SET timezone = business_hours->>'timezone'
WHERE business_hours ? 'timezone'
  AND business_hours->>'timezone' IN ('Europe/Lisbon', 'Atlantic/Madeira', 'Atlantic/Azores');

UPDATE public.restaurants
SET business_hours = business_hours - 'timezone'
WHERE business_hours ? 'timezone';

COMMENT ON COLUMN public.restaurants.business_hours IS
  'Guest-facing weekly hours: { week?: { "1"|"2"|…|"7": [{open,close},…] } } in restaurants.timezone wall clock. Not print-agent schedule.';

CREATE OR REPLACE FUNCTION public.restaurant_timezone(p_restaurant_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT r.timezone FROM public.restaurants r WHERE r.id = p_restaurant_id;
$$;

REVOKE ALL ON FUNCTION public.restaurant_timezone(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_timezone(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.buffet_calendar_kind(
  p_restaurant_id uuid,
  p_at timestamptz
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_tz text := public.restaurant_timezone(p_restaurant_id);
  v_date date := (p_at AT TIME ZONE v_tz)::date;
  v_t time := (p_at AT TIME ZONE v_tz)::time;
  v_dow int := extract(dow FROM (p_at AT TIME ZONE v_tz))::int;
  v_override text;
  v_friday_from time;
BEGIN
  SELECT r.buffet_friday_weekend_from INTO v_friday_from
  FROM public.restaurants r
  WHERE r.id = p_restaurant_id;

  SELECT bco.kind INTO v_override
  FROM public.buffet_calendar_overrides bco
  WHERE bco.restaurant_id = p_restaurant_id
    AND bco.on_date = v_date;

  IF v_override = 'holiday' THEN
    RETURN 'holiday';
  ELSIF v_override = 'special' THEN
    RETURN 'special';
  ELSIF v_dow IN (0, 6) THEN
    RETURN 'weekend';
  ELSIF v_dow = 5 AND v_friday_from IS NOT NULL AND v_t >= v_friday_from THEN
    RETURN 'weekend';
  END IF;
  RETURN 'weekday';
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_buffet_prices(
  p_restaurant_id uuid,
  p_buffet_id uuid,
  p_at timestamp with time zone DEFAULT now()
)
RETURNS TABLE(
  adult_price numeric,
  child_price numeric,
  rule_id uuid,
  time_slot_id uuid,
  adult_enabled boolean,
  child_enabled boolean
)
LANGUAGE plpgsql
STABLE
AS $function$
declare
  v_tz text := public.restaurant_timezone(p_restaurant_id);
  v_date date;
  v_t time;
  v_dow int;
  v_cal text;
  v_slot_id uuid;
begin
  v_date := (p_at at time zone v_tz)::date;
  v_t := (p_at at time zone v_tz)::time;
  v_dow := extract(dow from (p_at at time zone v_tz))::int;
  v_cal := public.buffet_calendar_kind(p_restaurant_id, p_at);

  select s.id into v_slot_id
  from (
    select
      ts.id,
      public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, v_t) as dist,
      ts.sort_order,
      ts.name
    from public.buffet_time_slots ts
    where ts.restaurant_id = p_restaurant_id
      and v_dow = any (ts.weekdays)
      and exists (
        select 1
        from public.buffet_price_rules r
        where r.time_slot_id = ts.id
          and r.restaurant_id = p_restaurant_id
          and r.buffet_id = p_buffet_id
          and r.calendar_kind = v_cal
          and r.is_active
          and v_date >= r.valid_from
          and (r.valid_to is null or v_date <= r.valid_to)
      )
  ) s
  order by s.dist asc, s.sort_order asc, s.name asc
  limit 1;

  if v_slot_id is null then
    return query select null::numeric, null::numeric, null::uuid, null::uuid, null::boolean, null::boolean;
    return;
  end if;

  return query
  select r.adult_price, r.child_price, r.id, r.time_slot_id, r.adult_enabled, r.child_enabled
  from public.buffet_price_rules r
  where r.restaurant_id = p_restaurant_id
    and r.buffet_id = p_buffet_id
    and r.time_slot_id = v_slot_id
    and r.calendar_kind = v_cal
    and r.is_active
    and v_date >= r.valid_from
    and (r.valid_to is null or v_date <= r.valid_to)
  order by r.priority desc, r.valid_from desc
  limit 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.buffet_openable_ids(
  p_restaurant_id uuid,
  p_at timestamptz DEFAULT now()
)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH tz AS (
    SELECT public.restaurant_timezone(p_restaurant_id) AS z
  ),
  local AS (
    SELECT
      (p_at AT TIME ZONE tz.z)::date AS d,
      (p_at AT TIME ZONE tz.z)::time AS t,
      extract(dow FROM (p_at AT TIME ZONE tz.z))::int AS dow,
      public.buffet_calendar_kind(p_restaurant_id, p_at) AS cal
    FROM tz
  ),
  current_slot AS (
    SELECT ts.id
    FROM public.buffet_time_slots ts, local
    WHERE ts.restaurant_id = p_restaurant_id
      AND local.dow = ANY (ts.weekdays)
    ORDER BY public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, local.t) ASC,
      ts.sort_order ASC,
      ts.name ASC
    LIMIT 1
  )
  SELECT b.id
  FROM public.buffets b, local, current_slot
  WHERE b.restaurant_id = p_restaurant_id
    AND b.is_active
    AND EXISTS (
      SELECT 1
      FROM public.buffet_price_rules r
      WHERE r.restaurant_id = p_restaurant_id
        AND r.buffet_id = b.id
        AND r.time_slot_id = current_slot.id
        AND r.calendar_kind = local.cal
        AND r.is_active
        AND local.d >= r.valid_from
        AND (r.valid_to IS NULL OR local.d <= r.valid_to)
    );
$$;

CREATE OR REPLACE FUNCTION public.buffet_current_slot_id(
  p_restaurant_id uuid,
  p_at timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH tz AS (
    SELECT public.restaurant_timezone(p_restaurant_id) AS z
  ),
  local AS (
    SELECT
      (p_at AT TIME ZONE tz.z)::time AS t,
      extract(dow FROM (p_at AT TIME ZONE tz.z))::int AS dow
    FROM tz
  )
  SELECT ts.id
  FROM public.buffet_time_slots ts, local
  WHERE ts.restaurant_id = p_restaurant_id
    AND local.dow = ANY (ts.weekdays)
  ORDER BY public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, local.t) ASC,
    ts.sort_order ASC,
    ts.name ASC
  LIMIT 1;
$$;

-- Guest surfaces read the zone with the rest of the public profile.
CREATE OR REPLACE VIEW public.restaurants_public
WITH (security_invoker = false)
AS
SELECT
  id,
  name,
  slug,
  logo_url,
  cover_url,
  address,
  phone,
  plan,
  geo_latitude,
  geo_longitude,
  print_locale,
  created_at,
  order_radius_meters,
  buffet_service_mode,
  guest_ordering_notice,
  business_hours,
  storefront_intro,
  timezone
FROM public.restaurants;

-- Print-agent schedule windows use the restaurant zone (runtime-config adds it); drop the stored copy.
UPDATE public.restaurants
SET print_agent_config = print_agent_config #- '{schedule,timezone}'
WHERE print_agent_config->'schedule' ? 'timezone';
