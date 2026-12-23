-- FK hacia Supabase Auth. Se declara aquí para no incluir el esquema auth en
-- el esquema Drizzle. Sin cascada: borrar un usuario con membresía requiere
-- decidir antes qué hacer con la membresía.
ALTER TABLE public.members
  ADD CONSTRAINT members_user_id_auth_users_fk
  FOREIGN KEY (user_id) REFERENCES auth.users (id);
--> statement-breakpoint
-- Esquema privado no expuesto por la API. Los helpers son SECURITY DEFINER
-- para leer members sin volver a evaluar las políticas de members (evita
-- recursión); su propietario es postgres, dueño de las tablas.
CREATE SCHEMA IF NOT EXISTS private;
--> statement-breakpoint
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT USAGE ON SCHEMA private TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION private.user_business_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.business_id
  FROM public.members AS m
  WHERE m.user_id = (SELECT auth.uid())
    AND m.activo = true;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.business_id = target_business_id
      AND m.user_id = (SELECT auth.uid())
      AND m.rol = 'owner'
      AND m.activo = true
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.user_business_ids()
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.user_business_ids() TO authenticated;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.is_business_owner(uuid)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;
--> statement-breakpoint
-- Trigger para actualizado_en. Lo dispara el motor de Postgres; no se concede
-- EXECUTE a los roles de la app.
CREATE OR REPLACE FUNCTION private.actualizado_en()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.actualizado_en := pg_catalog.now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.actualizado_en()
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
CREATE TRIGGER businesses_actualizado_en
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER members_actualizado_en
  BEFORE UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER subscriptions_actualizado_en
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
