-- 编辑与删除整条记录：
--   app_update_record(p_token, p_id, p_title, p_content, p_happened_on, p_tags, p_media_paths)
--     修改标题 / 正文 / 日期 / 标签 / 照片列表（kind 不可改）。
--   app_delete_record(p_token, p_id)
--     删除记录，并清理其照片（原图与缩略图）及残留引用。
-- 云端数据库每次只能执行一条语句，请逐条执行。

CREATE OR REPLACE FUNCTION public.app_update_record(
  p_token text,
  p_id text,
  p_title text,
  p_content text,
  p_happened_on text,
  p_tags text[],
  p_media_paths text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_account public.app_accounts;
  v_owner TEXT;
  v_existing TEXT[];
  v_title TEXT;
  v_content TEXT;
  v_date DATE;
  v_tags TEXT[];
  v_tag TEXT;
  v_media TEXT[];
  v_item TEXT;
  v_found TEXT;
BEGIN
  v_account := public._app_auth(p_token);
  v_owner := 'acct_' || v_account.id::text;

  IF p_id IS NULL OR p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  SELECT media_paths INTO v_existing
    FROM public.growth_records
   WHERE owner_id = v_owner
     AND id::text = p_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  v_title := btrim(COALESCE(p_title, ''));
  IF v_title = '' OR char_length(v_title) > 120 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_title');
  END IF;

  v_content := btrim(COALESCE(p_content, ''));
  IF char_length(v_content) > 5000 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'content_too_long');
  END IF;

  IF p_happened_on IS NULL OR p_happened_on !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_date');
  END IF;
  BEGIN
    v_date := p_happened_on::date;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_date');
  END;

  v_tags := '{}'::text[];
  IF p_tags IS NOT NULL THEN
    FOREACH v_tag IN ARRAY p_tags LOOP
      v_tag := btrim(COALESCE(v_tag, ''));
      IF v_tag <> '' AND NOT (v_tag = ANY(v_tags)) THEN
        v_tags := v_tags || v_tag;
      END IF;
    END LOOP;
  END IF;

  v_media := '{}'::text[];
  IF p_media_paths IS NOT NULL THEN
    FOREACH v_item IN ARRAY p_media_paths LOOP
      v_item := btrim(COALESCE(v_item, ''));
      IF v_item = '' THEN
        CONTINUE;
      END IF;
      IF v_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_media_id');
      END IF;
      IF NOT (v_existing IS NOT NULL AND v_item = ANY(v_existing)) THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.growth_media m
           WHERE m.id = v_item AND m.owner_id = v_owner
        ) THEN
          RETURN jsonb_build_object('ok', false, 'reason', 'invalid_media_id');
        END IF;
      END IF;
      IF NOT (v_item = ANY(v_media)) THEN
        v_media := v_media || v_item;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.growth_records
     SET title = v_title,
         content = v_content,
         happened_on = v_date,
         tags = v_tags,
         media_paths = CASE WHEN p_media_paths IS NULL THEN media_paths ELSE v_media END
   WHERE owner_id = v_owner
     AND id::text = p_id
   RETURNING id::text INTO v_found;

  IF v_found IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.app_delete_record(p_token text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_account public.app_accounts;
  v_owner TEXT;
  v_media TEXT[];
  v_ids TEXT[];
  v_mid TEXT;
  v_thumb TEXT;
  v_found TEXT;
BEGIN
  v_account := public._app_auth(p_token);
  v_owner := 'acct_' || v_account.id::text;

  IF p_id IS NULL OR p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  SELECT media_paths INTO v_media
    FROM public.growth_records
   WHERE owner_id = v_owner
     AND id::text = p_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  DELETE FROM public.growth_records
   WHERE owner_id = v_owner
     AND id::text = p_id;

  v_ids := '{}'::text[];
  IF v_media IS NOT NULL THEN
    FOREACH v_mid IN ARRAY v_media LOOP
      IF v_mid IS NULL OR v_mid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        CONTINUE;
      END IF;
      v_thumb := left(v_mid, 24) || translate(substr(v_mid, 25), '0123456789abcdef', '54760132dcfe98ba');
      v_ids := v_ids || ARRAY[v_mid, v_thumb];

      UPDATE public.growth_records
         SET media_paths = array_remove(media_paths, v_mid)
       WHERE owner_id = v_owner
         AND v_mid = ANY(media_paths);
    END LOOP;
  END IF;

  IF cardinality(v_ids) > 0 THEN
    DELETE FROM public.growth_media
     WHERE owner_id = v_owner
       AND id = ANY(v_ids);
  END IF;

  DELETE FROM public.growth_records
   WHERE owner_id = v_owner
     AND kind = 'photo'
     AND cardinality(media_paths) = 0;

  RETURN jsonb_build_object('ok', true);
END;
$function$;
