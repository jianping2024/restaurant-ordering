-- One transaction for "this is the full set of Pro grants". Delete and insert used to be two
-- requests: a page reading in between saw no grants at all, and an insert lost to a concurrent
-- sync left them missing. Unchanged sets write nothing and keep the guests' cached menu valid.
CREATE FUNCTION public.replace_restaurant_pro_feature_grants(
  p_restaurant_id uuid,
  p_feature_keys text[]
) RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_removed integer;
  v_added integer;
  v_version integer;
BEGIN
  -- Serializes concurrent writers of the same store.
  PERFORM 1 FROM public.restaurants WHERE id = p_restaurant_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'restaurant_not_found';
  END IF;

  DELETE FROM public.restaurant_pro_feature_grants
  WHERE restaurant_id = p_restaurant_id
    AND feature_key <> ALL (p_feature_keys);
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  INSERT INTO public.restaurant_pro_feature_grants (restaurant_id, feature_key)
  SELECT p_restaurant_id, k FROM unnest(p_feature_keys) AS k
  ON CONFLICT (restaurant_id, feature_key) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;

  IF v_removed + v_added = 0 THEN
    RETURN false;
  END IF;

  UPDATE public.restaurants
  SET menu_catalog_version = menu_catalog_version + 1
  WHERE id = p_restaurant_id
  RETURNING menu_catalog_version INTO v_version;

  INSERT INTO public.menu_catalog_signals (restaurant_id, version, bumped_at)
  VALUES (p_restaurant_id, v_version, now())
  ON CONFLICT (restaurant_id) DO UPDATE
  SET version = EXCLUDED.version, bumped_at = EXCLUDED.bumped_at;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_restaurant_pro_feature_grants(uuid, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_restaurant_pro_feature_grants(uuid, text[]) TO service_role;
