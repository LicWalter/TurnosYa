-- Fase 15: cancelar y reprogramar desde un enlace opaco.
--
-- 1) notifications: avisos al dueno (evento en la app y cola de correo).
-- 2) RPC publicas cancelar_cita_publica y reprogramar_cita_publica.
-- 3) Recalculo de recordatorios al reprogramar.
-- 4) El worker registra tokens de gestion para el enlace de los mensajes.
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  appointment_id uuid NOT NULL,
  tipo text NOT NULL,
  inicio timestamptz NOT NULL,
  inicio_anterior timestamptz,
  leida_en timestamptz,
  correo_estado text DEFAULT 'programado' NOT NULL,
  correo_intentos integer DEFAULT 0 NOT NULL,
  correo_proximo_intento timestamptz,
  correo_error text,
  creado_en timestamptz DEFAULT now() NOT NULL,
  actualizado_en timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT notifications_tipo_check CHECK (tipo IN ('cancelada', 'reprogramada')),
  CONSTRAINT notifications_correo_estado_check CHECK (
    correo_estado IN ('programado', 'procesando', 'enviado', 'fallido', 'omitido')
  ),
  CONSTRAINT notifications_correo_intentos_check CHECK (correo_intentos >= 0),
  CONSTRAINT notifications_appointment_fk
    FOREIGN KEY (appointment_id, business_id)
    REFERENCES public.appointments(id, business_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX notifications_business_id_creado_en_idx ON public.notifications (business_id, creado_en);
--> statement-breakpoint
CREATE INDEX notifications_correo_estado_idx ON public.notifications (correo_estado, creado_en);
--> statement-breakpoint
CREATE INDEX notifications_appointment_id_idx ON public.notifications (appointment_id);
--> statement-breakpoint
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.notifications
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT SELECT, UPDATE (leida_en) ON TABLE public.notifications TO authenticated;
--> statement-breakpoint
CREATE POLICY notifications_select_owner ON public.notifications
  FOR SELECT TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY notifications_update_owner ON public.notifications
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE TRIGGER notifications_actualizado_en
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
-- Una cancelacion hecha por el cliente (enlace o boton de WhatsApp) marca
-- respuesta_cliente = 'cancelada'. Las del panel no avisan al propio negocio.
CREATE FUNCTION private.notificar_cancelacion_cliente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notifications (business_id, appointment_id, tipo, inicio)
  VALUES (NEW.business_id, NEW.id, 'cancelada', NEW.inicio);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.notificar_cancelacion_cliente()
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
CREATE TRIGGER appointments_notificar_cancelacion
  AFTER UPDATE OF estado ON public.appointments
  FOR EACH ROW
  WHEN (
    OLD.estado = 'confirmada'
    AND NEW.estado = 'cancelada'
    AND NEW.respuesta_cliente IS NOT DISTINCT FROM 'cancelada'
  )
  EXECUTE FUNCTION private.notificar_cancelacion_cliente();
--> statement-breakpoint
-- Recalcula los avisos de una cita confirmada con las reglas de la reserva.
-- Los pendientes se anulan y las filas del canal vigente se reutilizan. Un
-- envio en curso ya no podra marcarse como enviado y sale con la fecha nueva.
CREATE FUNCTION private.reprogramar_recordatorios(
  p_business_id uuid,
  p_appointment_id uuid,
  p_ahora timestamptz
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cita record;
  v_canal text;
BEGIN
  UPDATE public.reminders
     SET estado = 'cancelado', proximo_intento = NULL
   WHERE appointment_id = p_appointment_id
     AND business_id = p_business_id
     AND estado IN ('programado', 'procesando', 'fallido');

  SELECT a.inicio, c.correo, c.autoriza_whatsapp,
         coalesce(s.plan, 'gratis') AS plan
    INTO v_cita
    FROM public.appointments AS a
    JOIN public.customers AS c
      ON c.id = a.customer_id AND c.business_id = a.business_id
    LEFT JOIN public.subscriptions AS s ON s.business_id = a.business_id
   WHERE a.id = p_appointment_id
     AND a.business_id = p_business_id
     AND a.estado = 'confirmada';
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_cita.plan IN ('basico', 'pro') AND v_cita.autoriza_whatsapp THEN
    v_canal := 'whatsapp';
  ELSIF nullif(btrim(coalesce(v_cita.correo, '')), '') IS NOT NULL THEN
    v_canal := 'correo';
  ELSE
    RETURN;
  END IF;

  INSERT INTO public.reminders AS r (
    business_id, appointment_id, canal, tipo, programado_para, estado
  )
  SELECT p_business_id, p_appointment_id, v_canal, t.tipo, t.momento, 'programado'
    FROM (VALUES
      ('confirmacion', p_ahora, interval '0'),
      ('24h', v_cita.inicio - interval '24 hours', interval '24 hours'),
      ('2h', v_cita.inicio - interval '2 hours', interval '2 hours')
    ) AS t(tipo, momento, minimo)
   WHERE v_cita.inicio >= p_ahora + t.minimo
  ON CONFLICT (appointment_id, tipo, canal) DO UPDATE
    SET programado_para = EXCLUDED.programado_para,
        estado = 'programado',
        intentos = 0,
        proximo_intento = NULL,
        enviado_en = NULL,
        ultimo_error = NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.reprogramar_recordatorios(uuid, uuid, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
-- Datos que necesita la pagina de gestion. No incluye datos del cliente.
CREATE FUNCTION public.cita_gestion_por_token(p_slug text, p_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'negocio', jsonb_build_object('nombre', b.nombre, 'slug', b.slug),
    'servicio', jsonb_build_object(
      'id', a.service_id,
      'nombre', a.servicio_nombre,
      'duracionMin', a.duracion_min,
      'precioCentavos', a.precio_centavos
    ),
    'profesional', m.nombre,
    'miembroId', a.member_id,
    'inicio', a.inicio,
    'fin', a.fin,
    'estado', a.estado,
    'gestionable', a.estado = 'confirmada' AND a.inicio > now()
  )
  FROM public.appointment_tokens AS t
  JOIN public.appointments AS a
    ON a.id = t.appointment_id AND a.business_id = t.business_id
  JOIN public.businesses AS b ON b.id = t.business_id
  JOIN public.members AS m
    ON m.id = a.member_id AND m.business_id = a.business_id
  WHERE t.token_hash = encode(
      sha256(convert_to(lower(btrim(coalesce(p_token, ''))), 'UTF8')), 'hex'
    )
    AND b.slug = lower(btrim(coalesce(p_slug, '')))
    AND t.revocado_en IS NULL
    AND t.expira_en > now()
    AND t.proposito IN ('confirmacion', 'gestion')
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cita_gestion_por_token(text, text)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cita_gestion_por_token(text, text) TO anon;
--> statement-breakpoint
-- Resuelve negocio, limite de intentos, token y cita de una accion publica.
-- Toma el mismo advisory lock que las reservas y bloquea la cita. Devuelve
-- {ok:false, codigo} o los identificadores internos (no se exponen a anon).
CREATE FUNCTION private.autorizar_gestion_cita(
  p_slug text,
  p_token text,
  p_clave_limite text,
  p_ahora timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_business_id uuid;
  v_limite jsonb;
  v_cita record;
BEGIN
  SELECT b.id INTO v_business_id
    FROM public.businesses AS b
   WHERE b.slug = lower(btrim(coalesce(p_slug, '')));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'enlace_invalido');
  END IF;
  IF coalesce(p_clave_limite, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;

  v_limite := private.consumir_limite_intentos(
    v_business_id, p_clave_limite, 10, 900, p_ahora
  );
  IF NOT (v_limite->>'permitido')::boolean THEN
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'demasiados_intentos',
      'reintentarEnSegundos', (v_limite->>'reintentarEnSegundos')::integer
    );
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('reservas:' || v_business_id::text, 0)
  );

  SELECT a.id, a.estado, a.inicio INTO v_cita
    FROM public.appointment_tokens AS t
    JOIN public.appointments AS a
      ON a.id = t.appointment_id AND a.business_id = t.business_id
   WHERE t.token_hash = encode(
       sha256(convert_to(lower(btrim(coalesce(p_token, ''))), 'UTF8')), 'hex'
     )
     AND t.business_id = v_business_id
     AND t.revocado_en IS NULL
     AND t.expira_en > p_ahora
     AND t.proposito IN ('confirmacion', 'gestion')
   LIMIT 1
   FOR UPDATE OF a;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'enlace_invalido');
  END IF;
  IF v_cita.estado <> 'confirmada' THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'cita_cerrada');
  END IF;
  IF v_cita.inicio <= p_ahora THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'cita_iniciada');
  END IF;
  RETURN jsonb_build_object(
    'ok', true, 'negocioId', v_business_id, 'citaId', v_cita.id
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.autorizar_gestion_cita(text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
CREATE FUNCTION public.cancelar_cita_publica(
  p_slug text,
  p_token text,
  p_clave_limite text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ahora timestamptz := now();
  v_permiso jsonb;
BEGIN
  v_permiso := private.autorizar_gestion_cita(
    p_slug, p_token, p_clave_limite, v_ahora
  );
  IF NOT (v_permiso->>'ok')::boolean THEN
    RETURN v_permiso;
  END IF;

  -- Los triggers anulan recordatorios y avisan al dueno.
  UPDATE public.appointments
     SET estado = 'cancelada',
         respuesta_cliente = 'cancelada',
         respondido_en = v_ahora
   WHERE id = (v_permiso->>'citaId')::uuid
     AND business_id = (v_permiso->>'negocioId')::uuid;
  RETURN jsonb_build_object('ok', true, 'estado', 'cancelada');
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cancelar_cita_publica(text, text, text)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cancelar_cita_publica(text, text, text) TO anon;
--> statement-breakpoint
-- Mueve la misma cita. Conserva servicio, duracion y precio del snapshot.
-- p_miembro_id NULL mantiene el profesional actual. No consume cupo del plan.
CREATE FUNCTION public.reprogramar_cita_publica(
  p_slug text,
  p_token text,
  p_inicio timestamptz,
  p_miembro_id uuid,
  p_clave_limite text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ahora timestamptz := now();
  v_permiso jsonb;
  v_negocio record;
  v_cita record;
  v_miembro uuid;
  v_fin timestamptz;
  v_inicio_local timestamp;
  v_fin_local timestamp;
  v_hoy date := (now() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  v_permiso := private.autorizar_gestion_cita(
    p_slug, p_token, p_clave_limite, v_ahora
  );
  IF NOT (v_permiso->>'ok')::boolean THEN
    RETURN v_permiso;
  END IF;
  IF p_inicio IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;

  SELECT b.id, b.slot_interval_min, b.min_advance_min, b.max_advance_days
    INTO v_negocio
    FROM public.businesses AS b
   WHERE b.id = (v_permiso->>'negocioId')::uuid;
  SELECT a.id, a.member_id, a.service_id, a.duracion_min, a.inicio
    INTO v_cita
    FROM public.appointments AS a
   WHERE a.id = (v_permiso->>'citaId')::uuid
     AND a.business_id = v_negocio.id;

  v_miembro := coalesce(p_miembro_id, v_cita.member_id);
  IF v_miembro = v_cita.member_id AND p_inicio = v_cita.inicio THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'mismo_horario');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.services AS s
     WHERE s.id = v_cita.service_id
       AND s.business_id = v_negocio.id
       AND s.activo = true
  ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'servicio_no_disponible');
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM public.members AS m
      JOIN public.member_services AS ms
        ON ms.member_id = m.id AND ms.business_id = m.business_id
     WHERE m.id = v_miembro
       AND m.business_id = v_negocio.id
       AND m.activo = true
       AND m.es_atendible = true
       AND ms.service_id = v_cita.service_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'profesional_no_disponible');
  END IF;

  v_fin := p_inicio + make_interval(mins => v_cita.duracion_min);
  v_inicio_local := p_inicio AT TIME ZONE 'America/Bogota';
  v_fin_local := v_fin AT TIME ZONE 'America/Bogota';
  IF date_trunc('minute', v_inicio_local) <> v_inicio_local
     OR p_inicio < v_ahora + make_interval(mins => v_negocio.min_advance_min)
     OR p_inicio <= v_ahora
     OR v_inicio_local::date > v_hoy + v_negocio.max_advance_days
     OR NOT EXISTS (
       SELECT 1
         FROM public.working_hours AS wh
        WHERE wh.business_id = v_negocio.id
          AND wh.member_id = v_miembro
          AND wh.dia_semana = EXTRACT(DOW FROM v_inicio_local)::integer
          AND v_inicio_local::time >= wh.hora_inicio
          AND v_fin_local::date = v_inicio_local::date
          AND v_fin_local::time <= wh.hora_fin
          AND (
            EXTRACT(EPOCH FROM (v_inicio_local::time - wh.hora_inicio))::bigint
            % (v_negocio.slot_interval_min * 60)
          ) = 0
     )
     OR EXISTS (
       SELECT 1
         FROM public.time_off AS t
        WHERE t.business_id = v_negocio.id
          AND t.member_id = v_miembro
          AND t.inicio < v_fin
          AND t.fin > p_inicio
     ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'horario_no_disponible');
  END IF;

  -- La exclusion protege del solapamiento; si falla, la cita queda igual.
  BEGIN
    UPDATE public.appointments
       SET inicio = p_inicio,
           fin = v_fin,
           member_id = v_miembro,
           respuesta_cliente = NULL,
           respondido_en = NULL
     WHERE id = v_cita.id
       AND business_id = v_negocio.id;
  EXCEPTION
    WHEN exclusion_violation THEN
      RETURN jsonb_build_object('ok', false, 'codigo', 'conflicto_horario');
  END;

  UPDATE public.appointment_tokens
     SET expira_en = greatest(expira_en, p_inicio + interval '7 days')
   WHERE appointment_id = v_cita.id
     AND business_id = v_negocio.id
     AND revocado_en IS NULL
     AND expira_en > v_ahora;
  PERFORM private.reprogramar_recordatorios(v_negocio.id, v_cita.id, v_ahora);
  INSERT INTO public.notifications (
    business_id, appointment_id, tipo, inicio, inicio_anterior
  )
  VALUES (
    v_negocio.id, v_cita.id, 'reprogramada', p_inicio, v_cita.inicio
  );
  RETURN jsonb_build_object('ok', true, 'inicio', p_inicio, 'fin', v_fin);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reprogramar_cita_publica(text, text, timestamptz, uuid, text)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reprogramar_cita_publica(text, text, timestamptz, uuid, text) TO anon;
--> statement-breakpoint
-- La confirmacion y el .ics aceptan tambien el token de gestion.
CREATE OR REPLACE FUNCTION public.cita_publica_por_token(
  p_slug text,
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token text := lower(btrim(coalesce(p_token, '')));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_hash text;
  v_datos jsonb;
BEGIN
  IF v_token !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  IF p_slug IS NOT NULL AND v_slug = '' THEN
    RETURN NULL;
  END IF;

  v_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');

  SELECT jsonb_build_object(
    'negocio', jsonb_build_object(
      'nombre', b.nombre,
      'slug', b.slug
    ),
    'servicio', jsonb_build_object(
      'nombre', a.servicio_nombre,
      'duracionMin', a.duracion_min,
      'precioCentavos', a.precio_centavos
    ),
    'profesional', m.nombre,
    'inicio', a.inicio,
    'fin', a.fin,
    'estado', a.estado
  )
  INTO v_datos
  FROM public.appointment_tokens AS t
  JOIN public.appointments AS a
    ON a.id = t.appointment_id
   AND a.business_id = t.business_id
  JOIN public.businesses AS b
    ON b.id = t.business_id
  JOIN public.members AS m
    ON m.id = a.member_id
   AND m.business_id = a.business_id
  WHERE t.token_hash = v_hash
    AND t.revocado_en IS NULL
    AND t.expira_en > now()
    AND t.proposito IN ('confirmacion', 'gestion', 'calendario')
    AND (p_slug IS NULL OR b.slug = v_slug)
  LIMIT 1;

  RETURN v_datos;
END;
$$;
--> statement-breakpoint
-- Un solo token por mensaje: sirve para el enlace y para los botones de
-- WhatsApp. Reemplaza a registrar_token_whatsapp y admite ambos canales.
DROP FUNCTION public.registrar_token_whatsapp(uuid, text, timestamptz);
--> statement-breakpoint
CREATE FUNCTION public.registrar_token_gestion(
  p_reminder_id uuid,
  p_token_hash text,
  p_ahora timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ahora timestamptz := coalesce(p_ahora, now());
  v_filas integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;
  INSERT INTO public.appointment_tokens (
    business_id, appointment_id, token_hash, proposito, expira_en, creado_en
  )
  SELECT r.business_id, r.appointment_id, p_token_hash, 'gestion',
         greatest(v_ahora + interval '90 days', a.inicio + interval '7 days'),
         v_ahora
    FROM public.reminders AS r
    JOIN public.appointments AS a
      ON a.id = r.appointment_id AND a.business_id = r.business_id
   WHERE r.id = p_reminder_id
     AND r.estado = 'procesando'
     AND a.estado = 'confirmada'
  ON CONFLICT (token_hash) DO NOTHING;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_filas = 1;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.registrar_token_gestion(uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.registrar_token_gestion(uuid, text, timestamptz) TO recordatorios_worker;
--> statement-breakpoint
DROP FUNCTION public.reclamar_recordatorios(timestamptz, integer);
--> statement-breakpoint
CREATE FUNCTION public.reclamar_recordatorios(
  p_ahora timestamptz,
  p_limite integer DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  appointment_id uuid,
  canal text,
  tipo text,
  intentos integer,
  negocio_nombre text,
  negocio_slug text,
  cliente_nombre text,
  cliente_correo text,
  cliente_telefono text,
  cliente_autoriza_whatsapp boolean,
  plan text,
  servicio_nombre text,
  profesional_nombre text,
  inicio timestamptz,
  fin timestamptz
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ahora timestamptz := coalesce(p_ahora, now());
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 100);
BEGIN
  -- Defensa adicional: si una cita dejo de estar confirmada sin pasar por el
  -- trigger (por ejemplo datos historicos), sus pendientes quedan cancelados.
  UPDATE public.reminders AS r
     SET estado = 'cancelado',
         proximo_intento = NULL
    FROM public.appointments AS a
   WHERE a.id = r.appointment_id
     AND a.business_id = r.business_id
     AND a.estado <> 'confirmada'
     AND r.estado IN ('programado', 'fallido');

  UPDATE public.reminders AS r
     SET estado = 'fallido',
         proximo_intento = NULL,
         ultimo_error = coalesce(r.ultimo_error, 'procesamiento_interrumpido')
   WHERE r.estado = 'procesando'
     AND r.actualizado_en < now() - interval '15 minutes';

  RETURN QUERY
  WITH candidatos AS (
    SELECT r.id
      FROM public.reminders AS r
      JOIN public.appointments AS a
        ON a.id = r.appointment_id
       AND a.business_id = r.business_id
     WHERE r.canal IN ('correo', 'whatsapp')
       AND r.estado = 'programado'
       AND r.programado_para <= v_ahora
       AND (r.proximo_intento IS NULL OR r.proximo_intento <= v_ahora)
       AND a.estado = 'confirmada'
     ORDER BY r.programado_para ASC, r.id ASC
     LIMIT v_limite
     FOR UPDATE OF r SKIP LOCKED
  ),
  reclamados AS (
    UPDATE public.reminders AS r
       SET estado = 'procesando',
           intentos = r.intentos + 1
      FROM candidatos AS c
     WHERE r.id = c.id
    RETURNING r.id, r.business_id, r.appointment_id, r.canal, r.tipo,
              r.intentos
  )
  SELECT
    rc.id,
    rc.business_id,
    rc.appointment_id,
    rc.canal,
    rc.tipo,
    rc.intentos,
    b.nombre,
    b.slug,
    c.nombre,
    c.correo,
    c.telefono,
    c.autoriza_whatsapp,
    coalesce(s.plan, 'gratis'),
    a.servicio_nombre,
    m.nombre,
    a.inicio,
    a.fin
  FROM reclamados AS rc
  JOIN public.appointments AS a
    ON a.id = rc.appointment_id
   AND a.business_id = rc.business_id
  JOIN public.businesses AS b
    ON b.id = rc.business_id
  JOIN public.customers AS c
    ON c.id = a.customer_id
   AND c.business_id = a.business_id
  JOIN public.members AS m
    ON m.id = a.member_id
   AND m.business_id = a.business_id
  LEFT JOIN public.subscriptions AS s
    ON s.business_id = rc.business_id
  ORDER BY a.inicio ASC, rc.id ASC;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reclamar_recordatorios(timestamptz, integer)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reclamar_recordatorios(timestamptz, integer) TO recordatorios_worker;
--> statement-breakpoint
-- Cola de correos al dueno, con el mismo bloqueo atomico de los recordatorios.
CREATE FUNCTION public.reclamar_notificaciones_correo(
  p_ahora timestamptz,
  p_limite integer
)
RETURNS TABLE (
  id uuid,
  tipo text,
  intentos integer,
  inicio timestamptz,
  inicio_anterior timestamptz,
  negocio_nombre text,
  dueno_correo text,
  cliente_nombre text,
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
  UPDATE public.notifications AS n
     SET correo_estado = 'fallido',
         correo_proximo_intento = NULL,
         correo_error = coalesce(n.correo_error, 'procesamiento_interrumpido')
   WHERE n.correo_estado = 'procesando'
     AND n.actualizado_en < now() - interval '15 minutes';

  RETURN QUERY
  WITH candidatas AS (
    SELECT n.id
      FROM public.notifications AS n
     WHERE n.correo_estado = 'programado'
       AND (n.correo_proximo_intento IS NULL OR n.correo_proximo_intento <= v_ahora)
     ORDER BY n.creado_en, n.id
     LIMIT least(greatest(coalesce(p_limite, 20), 1), 100)
     FOR UPDATE OF n SKIP LOCKED
  ),
  reclamadas AS (
    UPDATE public.notifications AS n
       SET correo_estado = 'procesando',
           correo_intentos = n.correo_intentos + 1
      FROM candidatas AS c
     WHERE n.id = c.id
    RETURNING n.*
  )
  SELECT r.id, r.tipo, r.correo_intentos, r.inicio, r.inicio_anterior,
         b.nombre, d.correo, c.nombre, a.servicio_nombre, m.nombre
    FROM reclamadas AS r
    JOIN public.businesses AS b ON b.id = r.business_id
    JOIN public.appointments AS a
      ON a.id = r.appointment_id AND a.business_id = r.business_id
    JOIN public.customers AS c
      ON c.id = a.customer_id AND c.business_id = a.business_id
    JOIN public.members AS m
      ON m.id = a.member_id AND m.business_id = a.business_id
    LEFT JOIN LATERAL (
      SELECT u.email::text AS correo
        FROM public.members AS o
        JOIN auth.users AS u ON u.id = o.user_id
       WHERE o.business_id = r.business_id
         AND o.rol = 'owner'
         AND o.activo = true
       ORDER BY o.creado_en
       LIMIT 1
    ) AS d ON true
   ORDER BY r.creado_en, r.id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reclamar_notificaciones_correo(timestamptz, integer)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reclamar_notificaciones_correo(timestamptz, integer) TO recordatorios_worker;
--> statement-breakpoint
CREATE FUNCTION public.finalizar_notificacion_correo(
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
DECLARE
  v_filas integer;
BEGIN
  IF p_estado IS NULL
     OR p_estado NOT IN ('programado', 'enviado', 'fallido', 'omitido') THEN
    RETURN false;
  END IF;
  UPDATE public.notifications
     SET correo_estado = p_estado,
         correo_proximo_intento =
           CASE WHEN p_estado = 'programado' THEN p_proximo_intento END,
         correo_error = CASE WHEN p_estado <> 'enviado' THEN left(p_error, 200) END
   WHERE id = p_id
     AND correo_estado = 'procesando';
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_filas = 1;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.finalizar_notificacion_correo(uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.finalizar_notificacion_correo(uuid, text, text, timestamptz) TO recordatorios_worker;
