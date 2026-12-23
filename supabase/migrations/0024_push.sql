-- Fase 17: notificaciones push del dueno. Las suscripciones contienen claves
-- del navegador: ninguna de las dos tablas se lee desde la app, solo por RPC.
CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  creado_en timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT push_subscriptions_endpoint_unique UNIQUE (endpoint),
  CONSTRAINT push_subscriptions_id_business_id_unique UNIQUE (id, business_id),
  CONSTRAINT push_subscriptions_formato_check CHECK (
    endpoint LIKE 'https://%' AND char_length(endpoint) <= 1000
    AND char_length(p256dh) <= 120 AND char_length(auth) <= 40
  )
);
--> statement-breakpoint
CREATE INDEX push_subscriptions_business_id_idx ON public.push_subscriptions (business_id);
--> statement-breakpoint
CREATE INDEX push_subscriptions_user_id_idx ON public.push_subscriptions (user_id);
--> statement-breakpoint
-- Una fila por evento y dispositivo: cada una se reintenta por separado.
CREATE TABLE public.push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL,
  appointment_id uuid NOT NULL,
  tipo text NOT NULL,
  inicio timestamptz NOT NULL,
  estado text DEFAULT 'programado' NOT NULL,
  intentos integer DEFAULT 0 NOT NULL,
  proximo_intento timestamptz,
  ultimo_error text,
  creado_en timestamptz DEFAULT now() NOT NULL,
  actualizado_en timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT push_deliveries_tipo_check CHECK (tipo IN ('nueva', 'cancelada', 'reprogramada')),
  CONSTRAINT push_deliveries_estado_check CHECK (
    estado IN ('programado', 'procesando', 'enviado', 'fallido')
  ),
  CONSTRAINT push_deliveries_subscription_fk
    FOREIGN KEY (subscription_id, business_id)
    REFERENCES public.push_subscriptions(id, business_id) ON DELETE CASCADE,
  CONSTRAINT push_deliveries_appointment_fk
    FOREIGN KEY (appointment_id, business_id)
    REFERENCES public.appointments(id, business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX push_deliveries_business_id_idx ON public.push_deliveries (business_id);
--> statement-breakpoint
CREATE INDEX push_deliveries_subscription_id_idx ON public.push_deliveries (subscription_id);
--> statement-breakpoint
CREATE INDEX push_deliveries_appointment_id_idx ON public.push_deliveries (appointment_id);
--> statement-breakpoint
CREATE INDEX push_deliveries_estado_idx ON public.push_deliveries (estado, creado_en);
--> statement-breakpoint
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.push_subscriptions, public.push_deliveries
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker, pagos_worker;
--> statement-breakpoint
CREATE TRIGGER push_deliveries_actualizado_en
  BEFORE UPDATE ON public.push_deliveries
  FOR EACH ROW EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
-- Guarda el dispositivo de la cuenta actual. El negocio sale de la sesion. Si
-- el navegador lo usaba otra cuenta, pasa a esta y pierde los envios viejos.
CREATE FUNCTION public.registrar_push(p_endpoint text, p_p256dh text, p_auth text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_usuario uuid := (SELECT auth.uid());
  v_negocio uuid;
BEGIN
  SELECT m.business_id INTO v_negocio
    FROM public.members AS m
    JOIN public.businesses AS b ON b.id = m.business_id
   WHERE m.user_id = v_usuario
     AND m.rol = 'owner'
     AND m.activo = true
     AND b.eliminar_despues_de IS NULL
   ORDER BY m.creado_en
   LIMIT 1;
  IF v_negocio IS NULL OR p_endpoint IS NULL OR p_p256dh IS NULL OR p_auth IS NULL THEN
    RETURN false;
  END IF;
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint;
  -- Maximo 10 dispositivos por cuenta: salen los mas antiguos.
  DELETE FROM public.push_subscriptions
   WHERE id IN (
     SELECT s.id FROM public.push_subscriptions AS s
      WHERE s.user_id = v_usuario
      ORDER BY s.creado_en DESC, s.id
      OFFSET 9
   );
  INSERT INTO public.push_subscriptions (business_id, user_id, endpoint, p256dh, auth)
  VALUES (v_negocio, v_usuario, p_endpoint, p_p256dh, p_auth);
  RETURN true;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.eliminar_push(p_endpoint text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.push_subscriptions
   WHERE endpoint = p_endpoint AND user_id = (SELECT auth.uid());
  RETURN FOUND;
END;
$$;
--> statement-breakpoint
-- Encola un envio por dispositivo de los duenos activos. Sin dispositivos no
-- crea filas.
CREATE FUNCTION private.encolar_push(
  p_negocio uuid,
  p_cita uuid,
  p_tipo text,
  p_inicio timestamptz
)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.push_deliveries (
    business_id, subscription_id, appointment_id, tipo, inicio
  )
  SELECT s.business_id, s.id, p_cita, p_tipo, p_inicio
    FROM public.push_subscriptions AS s
   WHERE s.business_id = p_negocio
     AND EXISTS (
       SELECT 1 FROM public.members AS m
        WHERE m.business_id = s.business_id
          AND m.user_id = s.user_id
          AND m.rol = 'owner'
          AND m.activo = true
     );
$$;
--> statement-breakpoint
CREATE FUNCTION private.push_cita_nueva()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.encolar_push(NEW.business_id, NEW.id, 'nueva', NEW.inicio);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION private.push_aviso_dueno()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.encolar_push(NEW.business_id, NEW.appointment_id, NEW.tipo, NEW.inicio);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER appointments_push_nueva
  AFTER INSERT ON public.appointments
  FOR EACH ROW
  WHEN (NEW.origen = 'publico' AND NEW.estado = 'confirmada')
  EXECUTE FUNCTION private.push_cita_nueva();
--> statement-breakpoint
-- notifications ya recibe una fila por cancelacion o reprogramacion.
CREATE TRIGGER notifications_push
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION private.push_aviso_dueno();
--> statement-breakpoint
CREATE FUNCTION public.reclamar_push(p_ahora timestamptz, p_limite integer)
RETURNS TABLE (
  id uuid,
  tipo text,
  intentos integer,
  inicio timestamptz,
  endpoint text,
  p256dh text,
  auth text,
  servicio_nombre text,
  profesional_nombre text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ahora timestamptz := coalesce(p_ahora, now());
BEGIN
  DELETE FROM public.push_deliveries AS d
   WHERE d.estado IN ('enviado', 'fallido')
     AND d.creado_en < now() - interval '30 days';
  -- Pudo haberse enviado: se cierra sin repetirlo.
  UPDATE public.push_deliveries AS d
     SET estado = 'fallido',
         proximo_intento = NULL,
         ultimo_error = coalesce(d.ultimo_error, 'procesamiento_interrumpido')
   WHERE d.estado = 'procesando'
     AND d.actualizado_en < now() - interval '15 minutes';

  RETURN QUERY
  WITH candidatas AS (
    SELECT d.id
      FROM public.push_deliveries AS d
     WHERE d.estado = 'programado'
       AND (d.proximo_intento IS NULL OR d.proximo_intento <= v_ahora)
     ORDER BY d.creado_en, d.id
     LIMIT least(greatest(coalesce(p_limite, 20), 1), 100)
     FOR UPDATE OF d SKIP LOCKED
  ),
  reclamadas AS (
    UPDATE public.push_deliveries AS d
       SET estado = 'procesando',
           intentos = d.intentos + 1
      FROM candidatas AS c
     WHERE d.id = c.id
    RETURNING d.*
  )
  SELECT r.id, r.tipo, r.intentos, r.inicio, s.endpoint, s.p256dh, s.auth,
         a.servicio_nombre, m.nombre
    FROM reclamadas AS r
    JOIN public.push_subscriptions AS s ON s.id = r.subscription_id
    JOIN public.appointments AS a ON a.id = r.appointment_id
    JOIN public.members AS m ON m.id = a.member_id
   ORDER BY r.creado_en, r.id;
END;
$$;
--> statement-breakpoint
-- 'caducado' borra el dispositivo y, en cascada, sus envios pendientes.
CREATE FUNCTION public.finalizar_push(
  p_id uuid,
  p_estado text,
  p_error text,
  p_proximo_intento timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_estado = 'caducado' THEN
    DELETE FROM public.push_subscriptions AS s
     USING public.push_deliveries AS d
     WHERE d.id = p_id AND d.estado = 'procesando' AND s.id = d.subscription_id;
    RETURN FOUND;
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('programado', 'enviado', 'fallido') THEN
    RETURN false;
  END IF;
  UPDATE public.push_deliveries
     SET estado = p_estado,
         proximo_intento = CASE WHEN p_estado = 'programado' THEN p_proximo_intento END,
         ultimo_error = CASE WHEN p_estado <> 'enviado' THEN left(p_error, 200) END
   WHERE id = p_id AND estado = 'procesando';
  RETURN FOUND;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION
  public.registrar_push(text, text, text),
  public.eliminar_push(text),
  private.encolar_push(uuid, uuid, text, timestamptz),
  private.push_cita_nueva(),
  private.push_aviso_dueno(),
  public.reclamar_push(timestamptz, integer),
  public.finalizar_push(uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker, pagos_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  public.registrar_push(text, text, text),
  public.eliminar_push(text)
  TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  public.reclamar_push(timestamptz, integer),
  public.finalizar_push(uuid, text, text, timestamptz)
  TO recordatorios_worker;
