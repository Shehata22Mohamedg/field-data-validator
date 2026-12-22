DROP FUNCTION IF EXISTS public.save_shared_settings(text, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.set_settings_password(text, text);
DROP FUNCTION IF EXISTS public.check_settings_password(text);
DROP FUNCTION IF EXISTS public.settings_password_is_set();
DROP POLICY IF EXISTS "Signed-in users can read shared settings" ON public.shared_settings;
DROP POLICY IF EXISTS "Anyone can read shared settings" ON public.shared_settings;
REVOKE ALL ON public.shared_settings, public.settings_password, public.user_roles FROM anon, authenticated;
COMMENT ON TABLE public.shared_settings IS 'DEPRECATED: settings live in the published settings file';
COMMENT ON TABLE public.settings_password IS 'DEPRECATED: the password lock lives in the published settings file';