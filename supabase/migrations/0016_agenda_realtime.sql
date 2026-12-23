-- Fase 11: agenda del negocio en tiempo real.
--
-- 1) Agrega public.appointments a la publicacion supabase_realtime de forma
--    idempotente (en Supabase la publicacion ya existe). Las tablas siguen
--    protegidas por RLS: Realtime solo entrega al usuario autenticado las
--    filas que sus politicas le permiten leer, y el cliente filtran ademas
--    por business_id.
-- 2) Refuerza en la base de datos las transiciones de estado de una cita:
--    solo una cita confirmada puede pasar a atendida, no_asistio o cancelada;
--    una cita cerrada no cambia de estado. Al atender se propone el precio del
--    snapshot si no se envio uno y el precio final solo existe al atender.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_publication
     WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'appointments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
  END IF;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION private.validar_cambio_estado_cita()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    IF OLD.estado <> 'confirmada' THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'transicion_cita_invalida';
    END IF;

    IF NEW.estado NOT IN ('atendida', 'no_asistio', 'cancelada') THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'transicion_cita_invalida';
    END IF;
  END IF;

  IF NEW.estado = 'atendida' THEN
    IF NEW.precio_final_centavos IS NULL THEN
      NEW.precio_final_centavos := NEW.precio_centavos;
    END IF;
  ELSIF NEW.precio_final_centavos IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'precio_final_solo_atendida';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION private.validar_cambio_estado_cita()
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint

DROP TRIGGER IF EXISTS appointments_validar_cambio_estado ON public.appointments;
--> statement-breakpoint

CREATE TRIGGER appointments_validar_cambio_estado
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION private.validar_cambio_estado_cita();
