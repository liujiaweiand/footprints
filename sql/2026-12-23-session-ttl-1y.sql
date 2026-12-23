-- 登录状态保留一年（365 天）：登录签发、注册签发与每次校验续期统一为 365 天。
-- 覆盖 _app_auth / app_login / app_register 三个函数；云端数据库每次只能执行一条语句，请逐条执行。

CREATE OR REPLACE FUNCTION public._app_auth(p_token TEXT)
RETURNS public.app_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $fn$
DECLARE
  v_hash TEXT;
  v_account public.app_accounts;
BEGIN
  IF p_token IS NULL OR char_length(p_token) <> 64 THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  SELECT a.* INTO v_account
    FROM public.app_sessions s
    JOIN public.app_accounts a ON a.id = s.account_id
   WHERE s.token_hash = v_hash
     AND s.expires_at > now()
   FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;
  UPDATE public.app_sessions
     SET last_seen_at = now(),
         expires_at = now() + INTERVAL '365 days'
   WHERE token_hash = v_hash;
  RETURN v_account;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.app_login(p_username text, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_username TEXT := lower(btrim(coalesce(p_username, '')));
  v_account public.app_accounts;
  v_token TEXT;
  v_failures INT;
  v_retry INT;
  c_dummy_hash CONSTANT TEXT := '$2a$11$cOyke3dFlqZntJA.InNDf.TvtDLiDXreedNaGdiCg5/9DQWMm7Cyq';
BEGIN
  IF v_username = '' OR coalesce(p_password, '') = ''
     OR char_length(p_username) > 64 OR char_length(p_password) > 128 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_credentials');
  END IF;

  SELECT * INTO v_account
    FROM public.app_accounts a
   WHERE a.username = v_username
   FOR UPDATE;

  IF NOT FOUND THEN
    PERFORM extensions.crypt(p_password, c_dummy_hash);
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_credentials');
  END IF;

  IF v_account.locked_until IS NOT NULL AND v_account.locked_until > now() THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_account.locked_until - now())))::int);
    RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after', v_retry);
  END IF;

  IF extensions.crypt(p_password, v_account.password_hash) IS DISTINCT FROM v_account.password_hash THEN
    v_failures := v_account.failed_attempts + 1;
    IF v_failures >= 5 THEN
      UPDATE public.app_accounts
         SET failed_attempts = 0,
             locked_until = now() + INTERVAL '15 minutes',
             updated_at = now()
       WHERE id = v_account.id;
      RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after', 900);
    END IF;
    UPDATE public.app_accounts
       SET failed_attempts = v_failures,
           updated_at = now()
     WHERE id = v_account.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_credentials');
  END IF;

  UPDATE public.app_accounts
     SET failed_attempts = 0,
         locked_until = NULL,
         updated_at = now()
   WHERE id = v_account.id;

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
  IF p_password IS NULL OR char_length(p_password) < 8 OR char_length(p_password) > 128 THEN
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
