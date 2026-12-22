CREATE TYPE public.app_role AS ENUM ('admin', 'settings_editor');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT, INSERT, DELETE ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;

CREATE TABLE public.shared_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  field_settings jsonb NOT NULL,
  sieving_settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

GRANT SELECT ON public.shared_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.shared_settings TO authenticated;
GRANT ALL ON public.shared_settings TO service_role;

ALTER TABLE public.shared_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read shared settings"
ON public.shared_settings FOR SELECT TO anon
USING (true);

CREATE POLICY "Signed-in users can read shared settings"
ON public.shared_settings FOR SELECT TO authenticated
USING (true);

CREATE POLICY "Users can read their own roles and admins can read all roles"
ON public.user_roles FOR SELECT TO authenticated
USING (
  user_id = (select auth.uid())
  OR (select public.has_role((select auth.uid()), 'admin'))
);

CREATE POLICY "Admins can assign roles"
ON public.user_roles FOR INSERT TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Admins can remove roles"
ON public.user_roles FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Editors can create shared settings"
ON public.shared_settings FOR INSERT TO authenticated
WITH CHECK (
  (select public.has_role((select auth.uid()), 'admin'))
  OR (select public.has_role((select auth.uid()), 'settings_editor'))
);

CREATE POLICY "Editors can update shared settings"
ON public.shared_settings FOR UPDATE TO authenticated
USING (
  (select public.has_role((select auth.uid()), 'admin'))
  OR (select public.has_role((select auth.uid()), 'settings_editor'))
)
WITH CHECK (
  (select public.has_role((select auth.uid()), 'admin'))
  OR (select public.has_role((select auth.uid()), 'settings_editor'))
);

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE public.shared_settings;