-- Rol de conexión de runtime. NOINHERIT + NOBYPASSRLS: no usa privilegios de
-- sus roles miembros de forma automática y RLS siempre se evalúa. La contraseña
-- la define el operador fuera de las migraciones.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_runtime') THEN
    EXECUTE 'CREATE ROLE app_runtime';
  END IF;
END
$$;
--> statement-breakpoint
ALTER ROLE app_runtime LOGIN NOINHERIT NOBYPASSRLS;
--> statement-breakpoint
-- Solo puede adoptar estos roles dentro de la transacción; no hereda sus
-- privilegios de tablas.
GRANT authenticated, anon TO app_runtime WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
-- La API pública de Postgres (PostgREST) no se usa en este proyecto. El
-- esquema público no queda accesible a anon ni a app_runtime.
REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO authenticated;
--> statement-breakpoint
-- Permisos de tablas: solo authenticated, y solo lo necesario por operación.
REVOKE ALL ON TABLE public.businesses, public.members, public.subscriptions
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT SELECT, UPDATE ON TABLE public.businesses TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.members TO authenticated;
--> statement-breakpoint
GRANT SELECT ON TABLE public.subscriptions TO authenticated;
--> statement-breakpoint
-- Objetos futuros creados por postgres en public no heredan los privilegios
-- automáticos de Supabase para anon/authenticated. service_role no se toca
-- aquí y no se usa en consultas normales de la app.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
-- PostgreSQL concede EXECUTE a PUBLIC en toda función nueva; se revoca de
-- forma global para que cada función se conceda explícitamente.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
