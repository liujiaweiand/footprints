-- 删除单张照片：从所有记录的 media_paths 移除，删除空的纯照片记录，并删除原图与缩略图。
-- 云端数据库每次只能执行一条语句，请逐条执行。

CREATE OR REPLACE FUNCTION public.app_delete_media(p_token text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_account public.app_accounts;
  v_owner TEXT;
  v_thumb TEXT;
BEGIN
  v_account := public._app_auth(p_token);
  v_owner := 'acct_' || v_account.id::text;

  IF p_id IS NULL OR p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  /* 与前端 lib.thumbId 一致：前 24 位不变，后 12 位每个十六进制字符与 5 异或 */
  v_thumb := left(p_id, 24) || translate(substr(p_id, 25), '0123456789abcdef', '54760132dcfe98ba');

  IF NOT EXISTS (
    SELECT 1 FROM public.growth_media m
     WHERE m.id = p_id AND m.owner_id = v_owner
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  UPDATE public.growth_records
     SET media_paths = array_remove(media_paths, p_id)
   WHERE owner_id = v_owner
     AND p_id = ANY(media_paths);

  DELETE FROM public.growth_records
   WHERE owner_id = v_owner
     AND kind = 'photo'
     AND cardinality(media_paths) = 0;

  DELETE FROM public.growth_media
   WHERE owner_id = v_owner
     AND id IN (p_id, v_thumb);

  RETURN jsonb_build_object('ok', true);
END;
$function$;
