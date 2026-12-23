-- Fase 13: recordatorios por correo y procesamiento con pg_cron/pg_net.
--
-- 1) La reserva publica programa confirmacion inmediata, recordatorio de 24 h
--    (solo si faltan >= 24 h) y de 2 h (solo si faltan >= 2 h) por correo y
--    solo si el cliente tiene correo. Al cancelar o cerrar la cita un trigger
--    anula los recordatorios pendientes.
-- 2) La cola se procesa con el rol sin login recordatorios_worker, que solo
--    puede ejecutar funciones SECURITY DEFINER acotadas; nunca tiene
--    privilegios directos sobre tablas ni bypass de RLS.
-- 3) pg_cron agenda cada 5 minutos una funcion que lee de Vault la URL y el
--    secreto del cron y llama por pg_net a POST /api/cron/recordatorios.
--    Los secretos no viven en las migraciones: se crean en Vault con los
--    nombres turnoya_app_url (URL base publica de la app) y
--    turnoya_cron_secret (mismo valor que CRON_SECRET en la app).

-- En Supabase estas extensiones se habilitan desde el panel del proyecto; las
-- sentencias son idempotentes y documentan la dependencia.
CREATE EXTENSION IF NOT EXISTS pg_cron;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_net;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS supabase_vault;
--> statement-breakpoint

-- Rol interno que el runtime adopta dentro de una transaccion solo para hablar
-- con la cola. Sin login, sin herencia y sin BYPASSRLS.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'recordatorios_worker'
  ) THEN
    EXECUTE 'CREATE ROLE recordatorios_worker';
  END IF;
END
$$;
--> statement-breakpoint
ALTER ROLE recordatorios_worker NOLOGIN NOINHERIT NOBYPASSRLS;
--> statement-breakpoint
GRANT recordatorios_worker TO app_runtime WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
REVOKE ALL ON SCHEMA public FROM recordatorios_worker;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO recordatorios_worker;
--> statement-breakpoint

-- Anula recordatorios pendientes cuando una cita deja de estar confirmada
-- (cancelada, atendida o no_asistio). Es SECURITY DEFINER porque el staff
-- puede cerrar sus propias citas y reminders es solo del dueno.
CREATE OR REPLACE FUNCTION private.cancelar_recordatorios_al_cerrar_cita()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.estado = 'confirmada' AND NEW.estado <> 'confirmada' THEN
    UPDATE public.reminders
       SET estado = 'cancelado',
           proximo_intento = NULL
     WHERE appointment_id = NEW.id
       AND business_id = NEW.business_id
       AND estado IN ('programado', 'procesando', 'fallido');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.cancelar_recordatorios_al_cerrar_cita()
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint
DROP TRIGGER IF EXISTS appointments_cancelar_recordatorios ON public.appointments;
--> statement-breakpoint
CREATE TRIGGER appointments_cancelar_recordatorios
  AFTER UPDATE OF estado ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION private.cancelar_recordatorios_al_cerrar_cita();
--> statement-breakpoint

-- Reclama de forma atomica hasta p_limite recordatorios de correo vencidos.
-- FOR UPDATE SKIP LOCKED permite ejecuciones concurrentes sin duplicar filas.
-- Cada fila reclamada pasa a procesando y suma un intento; solo el worker que
-- la reclamo puede finalizarla. Las filas en procesando demasiado tiempo se
-- cierran como fallidas sin reenviar para no duplicar mensajes.
CREATE OR REPLACE FUNCTION public.reclamar_recordatorios(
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
  cliente_nombre text,
  cliente_correo text,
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
     WHERE r.canal = 'correo'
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
    c.nombre,
    c.correo,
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
  ORDER BY a.inicio ASC, rc.id ASC;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reclamar_recordatorios(timestamptz, integer)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reclamar_recordatorios(timestamptz, integer)
  TO recordatorios_worker;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.marcar_recordatorio_enviado(
  p_id uuid,
  p_ahora timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actualizados integer;
BEGIN
  UPDATE public.reminders
     SET estado = 'enviado',
         enviado_en = coalesce(p_ahora, now()),
         proximo_intento = NULL,
         ultimo_error = NULL
   WHERE id = p_id
     AND estado = 'procesando';
  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  RETURN v_actualizados = 1;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.marcar_recordatorio_enviado(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.marcar_recordatorio_enviado(uuid, timestamptz)
  TO recordatorios_worker;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.marcar_recordatorio_fallido(
  p_id uuid,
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
  v_actualizados integer;
BEGIN
  UPDATE public.reminders
     SET estado = CASE
           WHEN p_proximo_intento IS NULL THEN 'fallido'
           ELSE 'programado'
         END,
         proximo_intento = p_proximo_intento,
         ultimo_error = left(
           coalesce(nullif(btrim(p_error), ''), 'error_envio'),
           200
         )
   WHERE id = p_id
     AND estado = 'procesando';
  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  RETURN v_actualizados = 1;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.marcar_recordatorio_fallido(uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.marcar_recordatorio_fallido(uuid, text, timestamptz)
  TO recordatorios_worker;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.marcar_recordatorio_omitido(
  p_id uuid,
  p_motivo text
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actualizados integer;
BEGIN
  UPDATE public.reminders
     SET estado = 'omitido',
         proximo_intento = NULL,
         ultimo_error = left(
           coalesce(nullif(btrim(p_motivo), ''), 'omitido'),
           200
         )
   WHERE id = p_id
     AND estado = 'procesando';
  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  RETURN v_actualizados = 1;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.marcar_recordatorio_omitido(uuid, text)
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.marcar_recordatorio_omitido(uuid, text)
  TO recordatorios_worker;
--> statement-breakpoint

-- Llamada protegida por Vault. Si falta cualquiera de los dos secretos no
-- hace la peticion HTTP; el job sigue programado y se activa al configurarlos.
CREATE OR REPLACE FUNCTION private.disparar_recordatorios()
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_secreto text;
  v_solicitud bigint;
BEGIN
  SELECT s.decrypted_secret
    INTO v_url
    FROM vault.decrypted_secrets AS s
   WHERE s.name = 'turnoya_app_url'
   LIMIT 1;

  SELECT s.decrypted_secret
    INTO v_secreto
    FROM vault.decrypted_secrets AS s
   WHERE s.name = 'turnoya_cron_secret'
   LIMIT 1;

  IF v_url IS NULL
     OR btrim(v_url) = ''
     OR v_secreto IS NULL
     OR btrim(v_secreto) = '' THEN
    RETURN NULL;
  END IF;

  v_url := rtrim(btrim(v_url), '/') || '/api/cron/recordatorios';

  SELECT net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_secreto)
    ),
    timeout_milliseconds := 15000
  )
  INTO v_solicitud;

  RETURN v_solicitud;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.disparar_recordatorios()
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker;
--> statement-breakpoint

-- Agenda idempotente del procesamiento cada 5 minutos. El job queda en
-- cron.job y se ejecuta como postgres (dueno de la funcion anterior).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'turnoya-recordatorios'
  ) THEN
    PERFORM cron.unschedule('turnoya-recordatorios'::text);
  END IF;
  PERFORM cron.schedule(
    'turnoya-recordatorios'::text,
    '*/5 * * * *'::text,
    'SELECT private.disparar_recordatorios();'::text
  );
END
$$;
--> statement-breakpoint

-- Crea la reserva publica en una sola transaccion. Ademas de la cita, crea
-- los recordatorios por correo de la Fase 13 cuando el cliente tiene correo:
-- confirmacion inmediata, 24 h si faltan >= 24 h y 2 h si faltan >= 2 h.
-- - Valida negocio, servicio activo, profesional elegible, horario (dia local
--   de Bogota, tramo, paso, antelacion, rango), bloqueos, consentimiento y
--   formato de telefono/correo.
-- - Limita intentos por IP/slug (clave ya anonimizada) con ventana fija.
-- - Serializa por negocio con advisory lock para cupo, idempotencia y
--   asignacion «cualquiera»; captura la exclusion 23P01 y prueba el siguiente
--   profesional elegible antes de devolver conflicto.
-- - Devuelve un jsonb con codigos de dominio; nunca lanza excepcion por
--   errores esperados, de modo que el incremento de rate_limits se conserve.
CREATE OR REPLACE FUNCTION public.crear_reserva_publica(
  p_slug text,
  p_servicio_id uuid,
  p_miembro_id uuid,
  p_inicio timestamptz,
  p_cliente_nombre text,
  p_cliente_telefono text,
  p_cliente_correo text,
  p_autoriza_datos boolean,
  p_autoriza_whatsapp boolean,
  p_idempotencia text,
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
  v_negocio record;
  v_plan text;
  v_limite_citas integer;
  v_nombre text;
  v_telefono text;
  v_correo text;
  v_autoriza_datos boolean := coalesce(p_autoriza_datos, false);
  v_autoriza_whatsapp boolean;
  v_idempotencia text;
  v_clave_limite text;
  v_limite jsonb;
  v_servicio record;
  v_inicio timestamptz := p_inicio;
  v_fin timestamptz;
  v_inicio_local timestamp;
  v_fin_local timestamp;
  v_fecha date;
  v_dia_semana integer;
  v_dia_inicio timestamptz;
  v_dia_fin timestamptz;
  v_mes_inicio timestamptz;
  v_mes_fin timestamptz;
  v_citas_mes integer;
  v_existente record;
  v_candidato record;
  v_horario_ok boolean;
  v_cliente_id uuid;
  v_correo_cliente text;
  v_cita_id uuid;
  v_profesional_nombre text;
  v_token text;
  v_expira timestamptz;
  v_insertada boolean := false;
  v_intento_conflicto boolean := false;
  v_candidatos integer := 0;
BEGIN
  -- 1. Negocio por slug.
  SELECT
    b.id,
    b.nombre,
    b.slug,
    b.slot_interval_min,
    b.min_advance_min,
    b.max_advance_days
  INTO v_negocio
  FROM public.businesses AS b
  WHERE b.slug = lower(btrim(coalesce(p_slug, '')))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'negocio_no_encontrado');
  END IF;

  -- 2. Entradas minimas para el limite de intentos. La clave debe ser un hash
  -- SHA-256 hexadecimal de 64 caracteres (nunca una IP en claro).
  v_idempotencia := nullif(btrim(coalesce(p_idempotencia, '')), '');
  v_clave_limite := nullif(btrim(coalesce(p_clave_limite, '')), '');
  IF v_idempotencia IS NULL
     OR char_length(v_idempotencia) < 8
     OR char_length(v_idempotencia) > 128
     OR v_clave_limite IS NULL
     OR v_clave_limite !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;

  -- 3. Limite de intentos por IP/slug: 10 intentos por ventana de 15 minutos.
  v_limite := private.consumir_limite_intentos(
    v_negocio.id,
    v_clave_limite,
    10,
    900,
    v_ahora
  );
  IF NOT (v_limite->>'permitido')::boolean THEN
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'demasiados_intentos',
      'reintentarEnSegundos', (v_limite->>'reintentarEnSegundos')::integer
    );
  END IF;

  -- 4. Datos del cliente y consentimiento.
  v_nombre := btrim(coalesce(p_cliente_nombre, ''));
  v_telefono := btrim(coalesce(p_cliente_telefono, ''));
  v_correo := nullif(lower(btrim(coalesce(p_cliente_correo, ''))), '');
  v_autoriza_whatsapp := coalesce(p_autoriza_whatsapp, false)
    AND v_autoriza_datos;

  IF NOT v_autoriza_datos THEN
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'consentimiento_requerido'
    );
  END IF;
  IF char_length(v_nombre) < 1 OR char_length(v_nombre) > 120 THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;
  IF v_telefono !~ '^\+57[0-9]{10}$' THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'telefono_invalido');
  END IF;
  IF v_correo IS NOT NULL
     AND (
       char_length(v_correo) > 254
       OR v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;

  -- 5. Servicio activo del negocio.
  SELECT s.id, s.nombre, s.duracion_min, s.precio_centavos
  INTO v_servicio
  FROM public.services AS s
  WHERE s.id = p_servicio_id
    AND s.business_id = v_negocio.id
    AND s.activo = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'servicio_no_disponible'
    );
  END IF;

  -- 6. Horario solicitado en hora local de Colombia.
  IF v_inicio IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'datos_invalidos');
  END IF;
  v_fin := v_inicio + make_interval(mins => v_servicio.duracion_min);
  v_inicio_local := v_inicio AT TIME ZONE 'America/Bogota';
  v_fin_local := v_fin AT TIME ZONE 'America/Bogota';
  v_fecha := v_inicio_local::date;
  v_dia_semana := EXTRACT(DOW FROM v_inicio_local)::integer;

  IF date_trunc('minute', v_inicio_local) <> v_inicio_local THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'horario_no_disponible');
  END IF;
  IF v_inicio < v_ahora + make_interval(mins => v_negocio.min_advance_min) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'horario_no_disponible');
  END IF;
  IF v_fecha < (v_ahora AT TIME ZONE 'America/Bogota')::date
     OR v_fecha > (
       (v_ahora AT TIME ZONE 'America/Bogota')::date
       + v_negocio.max_advance_days
     ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'horario_no_disponible');
  END IF;

  -- 7. Serializa reservas por negocio (cupo, idempotencia y asignacion).
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('reservas:' || v_negocio.id::text, 0)
  );

  -- 8. Idempotencia: misma clave en el mismo negocio devuelve la misma cita.
  SELECT
    a.id,
    a.inicio,
    a.fin,
    a.estado,
    a.servicio_nombre,
    a.duracion_min,
    a.precio_centavos,
    m.nombre AS profesional_nombre
  INTO v_existente
  FROM public.appointments AS a
  JOIN public.members AS m
    ON m.id = a.member_id
   AND m.business_id = a.business_id
  WHERE a.business_id = v_negocio.id
    AND a.idempotency_key = v_idempotencia;

  IF FOUND THEN
    SELECT t.token, t.expira_en
    INTO v_token, v_expira
    FROM private.emitir_token_confirmacion(
      v_negocio.id,
      v_existente.id,
      v_ahora
    ) AS t;

    RETURN jsonb_build_object(
      'ok', true,
      'repetida', true,
      'cita', jsonb_build_object(
        'inicio', v_existente.inicio,
        'fin', v_existente.fin,
        'estado', v_existente.estado,
        'servicio', v_existente.servicio_nombre,
        'duracionMin', v_existente.duracion_min,
        'precioCentavos', v_existente.precio_centavos,
        'profesional', v_existente.profesional_nombre,
        'negocio', v_negocio.nombre
      ),
      'tokenConfirmacion', v_token,
      'expiraEn', v_expira
    );
  END IF;

  -- 9. Cupo del plan: Gratis = 30 citas no canceladas creadas en el mes local.
  SELECT s.plan
  INTO v_plan
  FROM public.subscriptions AS s
  WHERE s.business_id = v_negocio.id;
  IF NOT FOUND THEN
    v_plan := 'gratis';
  END IF;
  IF v_plan NOT IN ('gratis', 'basico', 'pro') THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'plan_no_disponible');
  END IF;
  v_limite_citas := private.limite_citas_mes_plan(v_plan);
  IF v_limite_citas IS NOT NULL THEN
    v_mes_inicio := date_trunc(
      'month',
      (v_ahora AT TIME ZONE 'America/Bogota')
    ) AT TIME ZONE 'America/Bogota';
    v_mes_fin := (
      date_trunc('month', (v_ahora AT TIME ZONE 'America/Bogota'))
      + interval '1 month'
    ) AT TIME ZONE 'America/Bogota';
    SELECT count(*)::integer
    INTO v_citas_mes
    FROM public.appointments AS a
    WHERE a.business_id = v_negocio.id
      AND a.estado <> 'cancelada'
      AND a.creado_en >= v_mes_inicio
      AND a.creado_en < v_mes_fin;
    IF v_citas_mes >= v_limite_citas THEN
      RETURN jsonb_build_object('ok', false, 'codigo', 'cupo_plan');
    END IF;
  END IF;

  -- 10. Profesional concreto valido (si se pidio).
  IF p_miembro_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.members AS m
    JOIN public.member_services AS ms
      ON ms.member_id = m.id
     AND ms.business_id = m.business_id
    WHERE m.id = p_miembro_id
      AND m.business_id = v_negocio.id
      AND m.activo = true
      AND m.es_atendible = true
      AND ms.service_id = p_servicio_id
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'profesional_no_disponible'
    );
  END IF;

  -- 11. Candidatos ordenados como el motor: carga del dia local y luego id.
  v_dia_inicio := v_fecha::timestamp AT TIME ZONE 'America/Bogota';
  v_dia_fin := (v_fecha + 1)::timestamp AT TIME ZONE 'America/Bogota';

  FOR v_candidato IN
    SELECT
      m.id AS member_id,
      m.nombre AS member_nombre,
      COALESCE((
        SELECT sum(
          EXTRACT(EPOCH FROM (
            least(a.fin, v_dia_fin) - greatest(a.inicio, v_dia_inicio)
          )) / 60.0
        )
        FROM public.appointments AS a
        WHERE a.business_id = v_negocio.id
          AND a.member_id = m.id
          AND a.estado <> 'cancelada'
          AND a.inicio < v_dia_fin
          AND a.fin > v_dia_inicio
      ), 0) AS carga_min
    FROM public.members AS m
    JOIN public.member_services AS ms
      ON ms.member_id = m.id
     AND ms.business_id = m.business_id
    WHERE m.business_id = v_negocio.id
      AND m.activo = true
      AND m.es_atendible = true
      AND ms.service_id = p_servicio_id
      AND (p_miembro_id IS NULL OR m.id = p_miembro_id)
    ORDER BY carga_min ASC, m.id::text ASC
  LOOP
    v_candidatos := v_candidatos + 1;

    SELECT EXISTS (
      SELECT 1
      FROM public.working_hours AS wh
      WHERE wh.business_id = v_negocio.id
        AND wh.member_id = v_candidato.member_id
        AND wh.dia_semana = v_dia_semana
        AND v_inicio_local::time >= wh.hora_inicio
        AND v_fin_local::date = v_fecha
        AND v_fin_local::time <= wh.hora_fin
        AND (
          EXTRACT(EPOCH FROM (v_inicio_local::time - wh.hora_inicio))::bigint
          % (v_negocio.slot_interval_min * 60)
        ) = 0
    ) INTO v_horario_ok;
    IF NOT v_horario_ok THEN
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.time_off AS t
      WHERE t.business_id = v_negocio.id
        AND t.member_id = v_candidato.member_id
        AND t.inicio < v_fin
        AND t.fin > v_inicio
    ) THEN
      CONTINUE;
    END IF;

    BEGIN
      INSERT INTO public.customers AS c (
        business_id,
        nombre,
        telefono,
        correo,
        autoriza_datos,
        autoriza_whatsapp
      )
      VALUES (
        v_negocio.id,
        v_nombre,
        v_telefono,
        v_correo,
        v_autoriza_datos,
        v_autoriza_whatsapp
      )
      ON CONFLICT (business_id, telefono)
      DO UPDATE SET
        nombre = EXCLUDED.nombre,
        correo = COALESCE(EXCLUDED.correo, c.correo),
        autoriza_datos = c.autoriza_datos OR EXCLUDED.autoriza_datos,
        autoriza_whatsapp = c.autoriza_whatsapp OR EXCLUDED.autoriza_whatsapp
      RETURNING c.id, c.correo INTO v_cliente_id, v_correo_cliente;

      INSERT INTO public.appointments (
        business_id,
        customer_id,
        member_id,
        service_id,
        servicio_nombre,
        duracion_min,
        precio_centavos,
        inicio,
        fin,
        estado,
        origen,
        idempotency_key,
        creado_en,
        actualizado_en
      )
      VALUES (
        v_negocio.id,
        v_cliente_id,
        v_candidato.member_id,
        v_servicio.id,
        v_servicio.nombre,
        v_servicio.duracion_min,
        v_servicio.precio_centavos,
        v_inicio,
        v_fin,
        'confirmada',
        'publico',
        v_idempotencia,
        v_ahora,
        v_ahora
      )
      RETURNING id INTO v_cita_id;

      SELECT t.token, t.expira_en
      INTO v_token, v_expira
      FROM private.emitir_token_confirmacion(
        v_negocio.id,
        v_cita_id,
        v_ahora
      ) AS t;

      v_insertada := true;
      v_profesional_nombre := v_candidato.member_nombre;
    EXCEPTION
      WHEN exclusion_violation THEN
        v_insertada := false;
        v_intento_conflicto := true;
    END;

    IF v_insertada THEN
      EXIT;
    END IF;
  END LOOP;

  IF NOT v_insertada THEN
    IF v_intento_conflicto THEN
      RETURN jsonb_build_object('ok', false, 'codigo', 'conflicto_horario');
    END IF;
    IF v_candidatos = 0 AND p_miembro_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', false,
        'codigo', 'profesional_no_disponible'
      );
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'codigo', 'horario_no_disponible'
    );
  END IF;

  -- Recordatorios por correo solo para una cita nueva y si el cliente tiene
  -- correo. La idempotencia devuelve antes de este bloque y no duplica envios.
  IF v_correo_cliente IS NOT NULL AND btrim(v_correo_cliente) <> '' THEN
    INSERT INTO public.reminders (
      business_id, appointment_id, canal, tipo, programado_para, estado
    )
    VALUES (
      v_negocio.id, v_cita_id, 'correo', 'confirmacion', v_ahora, 'programado'
    )
    ON CONFLICT (appointment_id, tipo, canal) DO NOTHING;

    IF v_inicio >= v_ahora + interval '24 hours' THEN
      INSERT INTO public.reminders (
        business_id, appointment_id, canal, tipo, programado_para, estado
      )
      VALUES (
        v_negocio.id, v_cita_id, 'correo', '24h',
        v_inicio - interval '24 hours', 'programado'
      )
      ON CONFLICT (appointment_id, tipo, canal) DO NOTHING;
    END IF;

    IF v_inicio >= v_ahora + interval '2 hours' THEN
      INSERT INTO public.reminders (
        business_id, appointment_id, canal, tipo, programado_para, estado
      )
      VALUES (
        v_negocio.id, v_cita_id, 'correo', '2h',
        v_inicio - interval '2 hours', 'programado'
      )
      ON CONFLICT (appointment_id, tipo, canal) DO NOTHING;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'repetida', false,
    'cita', jsonb_build_object(
      'inicio', v_inicio,
      'fin', v_fin,
      'estado', 'confirmada',
      'servicio', v_servicio.nombre,
      'duracionMin', v_servicio.duracion_min,
      'precioCentavos', v_servicio.precio_centavos,
      'profesional', v_profesional_nombre,
      'negocio', v_negocio.nombre
    ),
    'tokenConfirmacion', v_token,
    'expiraEn', v_expira
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.crear_reserva_publica(
  text, uuid, uuid, timestamptz, text, text, text, boolean, boolean, text, text
) FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.crear_reserva_publica(
  text, uuid, uuid, timestamptz, text, text, text, boolean, boolean, text, text
) TO anon;
--> statement-breakpoint
