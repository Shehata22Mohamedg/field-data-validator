DROP POLICY IF EXISTS "Editors can update shared settings" ON public.shared_settings;
DROP POLICY IF EXISTS "Editors can create shared settings" ON public.shared_settings;
REVOKE INSERT, UPDATE, DELETE ON public.shared_settings FROM anon, authenticated;
COMMENT ON COLUMN public.shared_settings.updated_by IS 'DEPRECATED: settings are now changed with the shared settings password';

DROP POLICY IF EXISTS "Admins can remove roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can assign roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users can read their own roles and admins can read all roles" ON public.user_roles;
REVOKE ALL ON public.user_roles FROM anon, authenticated;
COMMENT ON TABLE public.user_roles IS 'DEPRECATED: replaced by the shared settings password';

CREATE TABLE public.settings_password (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.settings_password FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.settings_password TO service_role;
ALTER TABLE public.settings_password ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.settings_password_is_set() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.settings_password WHERE id = 1);
$$;

CREATE FUNCTION public.check_settings_password(p_password text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT COALESCE(
    (SELECT password_hash = extensions.crypt(p_password, password_hash)
       FROM public.settings_password WHERE id = 1),
    false);
$$;

CREATE FUNCTION public.set_settings_password(p_current text, p_new text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF p_new IS NULL OR length(p_new) < 8 OR length(p_new) > 200 THEN
    RAISE EXCEPTION 'The password must have 8 to 200 characters';
  END IF;
  IF public.settings_password_is_set() AND NOT public.check_settings_password(p_current) THEN
    RETURN false;
  END IF;
  INSERT INTO public.settings_password (id, password_hash, updated_at)
  VALUES (1, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), now())
  ON CONFLICT (id) DO UPDATE
    SET password_hash = EXCLUDED.password_hash, updated_at = EXCLUDED.updated_at;
  RETURN true;
END;
$$;

CREATE FUNCTION public.save_shared_settings(p_password text, p_field jsonb, p_sieving jsonb)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE saved_at timestamptz := now();
BEGIN
  IF NOT public.check_settings_password(p_password) THEN
    RAISE EXCEPTION 'Wrong settings password' USING ERRCODE = '28P01';
  END IF;
  IF jsonb_typeof(p_field) <> 'object' OR jsonb_typeof(p_sieving) <> 'object' THEN
    RAISE EXCEPTION 'Settings must be objects';
  END IF;
  INSERT INTO public.shared_settings (id, field_settings, sieving_settings, updated_at)
  VALUES (1, p_field, p_sieving, saved_at)
  ON CONFLICT (id) DO UPDATE
    SET field_settings = EXCLUDED.field_settings,
        sieving_settings = EXCLUDED.sieving_settings,
        updated_at = EXCLUDED.updated_at;
  RETURN saved_at;
END;
$$;

REVOKE ALL ON FUNCTION public.settings_password_is_set(), public.check_settings_password(text),
  public.set_settings_password(text, text), public.save_shared_settings(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settings_password_is_set(), public.check_settings_password(text),
  public.set_settings_password(text, text), public.save_shared_settings(text, jsonb, jsonb)
  TO anon, authenticated, service_role;