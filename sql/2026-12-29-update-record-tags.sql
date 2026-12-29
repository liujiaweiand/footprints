-- 更新单条记录的标签（相册按标签筛选 / 给已上传照片补标签）。
-- 云端数据库每次只能执行一条语句，请逐条执行。

CREATE OR REPLACE FUNCTION public.app_update_record_tags(p_token text, p_id text, p_tags text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_account public.app_accounts;
  v_owner TEXT;
  v_tags TEXT[];
  v_tag TEXT;
  v_found TEXT;
BEGIN
  v_account := public._app_auth(p_token);
  v_owner := 'acct_' || v_account.id::text;

  IF p_id IS NULL OR p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  v_tags := '{}'::text[];
  IF p_tags IS NOT NULL THEN
    FOREACH v_tag IN ARRAY p_tags LOOP
      v_tag := btrim(COALESCE(v_tag, ''));
      IF v_tag <> '' AND NOT (v_tag = ANY(v_tags)) THEN
        v_tags := v_tags || v_tag;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.growth_records
     SET tags = v_tags
   WHERE owner_id = v_owner
     AND id::text = p_id
   RETURNING id::text INTO v_found;

  IF v_found IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;
