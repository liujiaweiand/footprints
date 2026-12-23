-- 密码最短长度从 8 位放宽到 6 位（最长 128 位不变）：注册 app_register 与改密 app_change_password。
-- 云端数据库每次只能执行一条语句，请逐条执行。

CREATE OR REPLACE FUNCTION public.app_register(p_username text, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_username TEXT := lower(btrim(coalesce(p_username, '')));
  v_account public.app_accounts;
  v_token TEXT;
BEGIN
  IF v_username = '' OR char_length(v_username) > 64 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_username');
  END IF;
  IF p_password IS NULL OR char_length(p_password) < 6 OR char_length(p_password) > 128 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'weak_password');
  END IF;

  BEGIN
    INSERT INTO public.app_accounts (username, password_hash, display_name)
    VALUES (v_username, extensions.crypt(p_password, extensions.gen_salt('bf', 11)), v_username)
    RETURNING * INTO v_account;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'username_taken');
  END;

  DELETE FROM public.app_sessions WHERE expires_at <= now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.app_sessions (token_hash, account_id, expires_at)
  VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_account.id, now() + INTERVAL '365 days');

  RETURN jsonb_build_object(
    'ok', true,
    'token', v_token,
    'user', jsonb_build_object(
      'username', v_account.username,
      'displayName', coalesce(nullif(btrim(v_account.display_name), ''), v_account.username)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.app_change_password(p_token text, p_old_password text, p_new_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_account public.app_accounts;
  v_hash TEXT;
BEGIN
  v_account := public._app_auth(p_token);

  IF coalesce(p_old_password, '') = '' OR coalesce(p_new_password, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_input');
  END IF;
  IF char_length(p_new_password) < 6 OR char_length(p_new_password) > 128 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'weak_password');
  END IF;
  IF extensions.crypt(p_old_password, v_account.password_hash) IS DISTINCT FROM v_account.password_hash THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'wrong_old_password');
  END IF;
  IF p_old_password = p_new_password THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'same_password');
  END IF;

  v_hash := extensions.crypt(p_new_password, extensions.gen_salt('bf', 11));
  UPDATE public.app_accounts
     SET password_hash = v_hash,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = now()
   WHERE id = v_account.id;
  DELETE FROM public.app_sessions
   WHERE account_id = v_account.id
     AND token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');

  RETURN jsonb_build_object('ok', true);
END;
$function$;
