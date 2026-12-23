-- Fase 22: consentimientos, anonimizacion de clientes y borrado de negocios.
CREATE FUNCTION private.version_politica()
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT '2026-12-22'::text $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.version_politica()
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
-- Registro de autorizaciones: que se autorizo, con que version y donde. No
-- guarda datos de contacto, asi que sobrevive a la anonimizacion del cliente.
CREATE TABLE public.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  version text NOT NULL,
  origen text NOT NULL,
  creado_en timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT consents_titular_check CHECK (num_nonnulls(customer_id, user_id) = 1),
  CONSTRAINT consents_tipo_check CHECK (
    (user_id IS NOT NULL AND tipo = 'terminos' AND origen = 'onboarding')
    OR (customer_id IS NOT NULL AND tipo IN ('datos', 'whatsapp') AND origen = 'reserva')
  ),
  CONSTRAINT consents_customer_fk
    FOREIGN KEY (customer_id, business_id)
    REFERENCES public.customers(id, business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX consents_cliente_unique ON public.consents (customer_id, tipo, version)
  WHERE customer_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX consents_business_id_idx ON public.consents (business_id);
--> statement-breakpoint
CREATE INDEX consents_user_id_idx ON public.consents (user_id);
--> statement-breakpoint
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.consents
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE public.consents TO authenticated;
--> statement-breakpoint
CREATE POLICY consents_select_owner ON public.consents
  FOR SELECT TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- El dueno solo registra su propia aceptacion; las de clientes las escribe el
-- trigger de la reserva publica.
CREATE POLICY consents_insert_owner ON public.consents
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (SELECT private.is_business_owner(business_id))
  );
--> statement-breakpoint
-- crear_reserva_publica exige la autorizacion de datos antes de insertar la
-- cita. Se guarda la primera vez por cliente y version de la politica.
CREATE FUNCTION private.registrar_consentimiento_reserva()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.consents (business_id, customer_id, tipo, version, origen)
  SELECT c.business_id, c.id, t.tipo, private.version_politica(), 'reserva'
    FROM public.customers AS c
    CROSS JOIN LATERAL (
      VALUES ('datos', c.autoriza_datos), ('whatsapp', c.autoriza_whatsapp)
    ) AS t(tipo, otorgado)
   WHERE c.id = NEW.customer_id
     AND c.business_id = NEW.business_id
     AND t.otorgado
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.registrar_consentimiento_reserva()
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
CREATE TRIGGER appointments_registrar_consentimiento
  AFTER INSERT ON public.appointments
  FOR EACH ROW WHEN (NEW.origen = 'publico')
  EXECUTE FUNCTION private.registrar_consentimiento_reserva();
--> statement-breakpoint
-- Un cliente anonimizado conserva su fila para no romper citas ni reportes.
ALTER TABLE public.customers ADD COLUMN anonimizado_en timestamptz;
--> statement-breakpoint
ALTER TABLE public.customers ALTER COLUMN telefono DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE public.customers ADD CONSTRAINT customers_anonimizado_check CHECK (
  (anonimizado_en IS NULL AND telefono IS NOT NULL)
  OR (anonimizado_en IS NOT NULL AND telefono IS NULL AND correo IS NULL AND notas IS NULL)
);
--> statement-breakpoint
CREATE FUNCTION public.anonimizar_cliente(p_cliente_id uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cliente record;
BEGIN
  SELECT c.id, c.business_id, c.anonimizado_en INTO v_cliente
    FROM public.customers AS c
   WHERE c.id = p_cliente_id
     AND private.is_business_owner(c.business_id)
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'no_encontrado';
  END IF;
  IF v_cliente.anonimizado_en IS NOT NULL THEN
    RETURN 'ok';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.appointments AS a
     WHERE a.customer_id = v_cliente.id
       AND a.business_id = v_cliente.business_id
       AND a.estado = 'confirmada'
       AND a.fin > now()
  ) THEN
    RETURN 'citas_pendientes';
  END IF;

  UPDATE public.customers
     SET nombre = 'Cliente eliminado',
         telefono = NULL,
         correo = NULL,
         notas = NULL,
         autoriza_datos = false,
         autoriza_whatsapp = false,
         anonimizado_en = now()
   WHERE id = v_cliente.id;
  -- Una cita pasada sin cerrar no debe volver a escribirle.
  UPDATE public.reminders AS r
     SET estado = 'cancelado'
    FROM public.appointments AS a
   WHERE a.id = r.appointment_id
     AND a.business_id = r.business_id
     AND a.customer_id = v_cliente.id
     AND r.estado IN ('programado', 'procesando', 'fallido');
  DELETE FROM public.appointment_tokens AS t
   USING public.appointments AS a
   WHERE a.id = t.appointment_id
     AND a.business_id = t.business_id
     AND a.customer_id = v_cliente.id;
  RETURN 'ok';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.anonimizar_cliente(uuid)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.anonimizar_cliente(uuid) TO authenticated;
--> statement-breakpoint
-- Fecha desde la que se borra el negocio. Mientras tenga valor, la pagina
-- publica no existe y el panel queda cerrado.
ALTER TABLE public.businesses ADD COLUMN eliminar_despues_de timestamptz;
--> statement-breakpoint
CREATE INDEX businesses_eliminar_despues_de_idx ON public.businesses (eliminar_despues_de)
  WHERE eliminar_despues_de IS NOT NULL;
--> statement-breakpoint
-- Las tres funciones publicas buscan el negocio por slug con la misma linea.
-- Se agrega la condicion a su definicion vigente, sin repetir su cuerpo.
DO $$
DECLARE
  v_funcion text;
  v_actual text;
  v_nueva text;
  v_busqueda constant text := 'WHERE b.slug = lower(btrim(coalesce(p_slug, '''')))';
BEGIN
  FOREACH v_funcion IN ARRAY ARRAY[
    'negocio_publico', 'disponibilidad_publica', 'crear_reserva_publica'
  ] LOOP
    SELECT pg_catalog.pg_get_functiondef(p.oid) INTO STRICT v_actual
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_funcion;
    v_nueva := replace(
      v_actual, v_busqueda, v_busqueda || E'\n    AND b.eliminar_despues_de IS NULL'
    );
    IF (length(v_actual) - length(replace(v_actual, v_busqueda, '')))
       <> length(v_busqueda) THEN
      RAISE EXCEPTION 'No se encontro una unica busqueda por slug en %', v_funcion;
    END IF;
    EXECUTE v_nueva;
  END LOOP;
END
$$;
--> statement-breakpoint
-- Borra los negocios cuyo plazo vencio y la cuenta de su dueno. Las cuentas
-- del equipo se conservan: solo pierden la membresia.
CREATE FUNCTION private.purgar_negocios_eliminados(p_ahora timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_duenos uuid[];
  v_total integer := 0;
BEGIN
  FOR v_id IN
    SELECT b.id FROM public.businesses AS b
     WHERE b.eliminar_despues_de <= p_ahora
     FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      SELECT coalesce(array_agg(m.user_id), '{}') INTO v_duenos
        FROM public.members AS m
       WHERE m.business_id = v_id AND m.rol = 'owner' AND m.user_id IS NOT NULL;
      DELETE FROM public.rate_limits WHERE business_id = v_id;
      -- En cascada: recordatorios, tokens y avisos.
      DELETE FROM public.appointments WHERE business_id = v_id;
      DELETE FROM public.customers WHERE business_id = v_id;
      -- En cascada: servicios asignados, horarios y bloqueos.
      DELETE FROM public.members WHERE business_id = v_id;
      DELETE FROM public.services WHERE business_id = v_id;
      DELETE FROM public.subscriptions WHERE business_id = v_id;
      DELETE FROM public.businesses WHERE id = v_id;
      DELETE FROM auth.users AS u
       WHERE u.id = ANY (v_duenos)
         AND NOT EXISTS (
           SELECT 1 FROM public.members AS m WHERE m.user_id = u.id
         );
      v_total := v_total + 1;
    EXCEPTION WHEN OTHERS THEN
      -- Un negocio con problemas no detiene a los demas; se reintenta al dia
      -- siguiente y queda en el registro de Postgres.
      RAISE WARNING 'purga_negocio_fallida % %', v_id, SQLSTATE;
    END;
  END LOOP;
  RETURN v_total;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.purgar_negocios_eliminados(timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'turnoya-purga-negocios') THEN
    PERFORM cron.unschedule('turnoya-purga-negocios'::text);
  END IF;
  -- 03:15 en Colombia.
  PERFORM cron.schedule(
    'turnoya-purga-negocios'::text,
    '15 8 * * *'::text,
    'SELECT private.purgar_negocios_eliminados();'::text
  );
END
$$;
