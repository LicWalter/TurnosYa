-- Fase 10: reserva publica transaccional, limite de intentos y confirmacion.
-- Las tablas siguen cerradas a anon; las escrituras publicas pasan por
-- funciones SECURITY DEFINER con search_path fijo y permisos minimos.

-- rate_limits: contadores por negocio y clave anonimizada en ventanas fijas.
-- Solo el owner puede leer sus contadores; las escrituras las realizan las
-- funciones privilegiadas de esta migracion.
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.rate_limits
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT SELECT ON TABLE public.rate_limits TO authenticated;
--> statement-breakpoint
CREATE POLICY rate_limits_select_owner
  ON public.rate_limits
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE TRIGGER rate_limits_actualizado_en
  BEFORE UPDATE ON public.rate_limits
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint

-- Limite de citas por mes calendario local segun el plan. NULL = ilimitado.
CREATE OR REPLACE FUNCTION private.limite_citas_mes_plan(p_plan text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_plan
    WHEN 'gratis' THEN 30
    ELSE NULL
  END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.limite_citas_mes_plan(text)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint

-- Consume un intento de la ventana fija actual. El upsert es atomico: dos
-- peticiones concurrentes no pierden incrementos. Devuelve si el intento cabe
-- y cuantos segundos faltan para la siguiente ventana.
CREATE OR REPLACE FUNCTION private.consumir_limite_intentos(
  p_business_id uuid,
  p_clave text,
  p_limite integer,
  p_ventana_segundos integer,
  p_ahora timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_epoch bigint;
  v_ventana timestamptz;
  v_fin_ventana timestamptz;
  v_contador integer;
  v_reintentar integer;
BEGIN
  IF p_limite <= 0 OR p_ventana_segundos <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'limite_invalido';
  END IF;

  v_epoch :=
    floor(extract(epoch FROM p_ahora) / p_ventana_segundos)::bigint
    * p_ventana_segundos;
  v_ventana := to_timestamp(v_epoch);
  v_fin_ventana := v_ventana + make_interval(secs => p_ventana_segundos);

  INSERT INTO public.rate_limits AS rl (
    business_id, clave, ventana_inicio, contador, creado_en, actualizado_en
  )
  VALUES (
    p_business_id, p_clave, v_ventana, 1, p_ahora, p_ahora
  )
  ON CONFLICT (business_id, clave, ventana_inicio)
  DO UPDATE SET
    contador = rl.contador + 1,
    actualizado_en = p_ahora
  RETURNING rl.contador INTO v_contador;

  v_reintentar := greatest(
    1,
    ceil(extract(epoch FROM (v_fin_ventana - p_ahora)))::integer
  );
  RETURN jsonb_build_object(
    'permitido', v_contador <= p_limite,
    'contador', v_contador,
    'reintentarEnSegundos', v_reintentar
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.consumir_limite_intentos(
  uuid, text, integer, integer, timestamptz
) FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint

-- Genera un token aleatorio de 64 hex, guarda solo su SHA-256 y lo vincula a
-- la cita como proposito 'confirmacion'. El texto plano solo se devuelve una
-- vez a quien realiza la reserva.
CREATE OR REPLACE FUNCTION private.emitir_token_confirmacion(
  p_business_id uuid,
  p_appointment_id uuid,
  p_ahora timestamptz
)
RETURNS TABLE(token text, expira_en timestamptz)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token text;
  v_hash text;
  v_inicio timestamptz;
  v_expira timestamptz;
BEGIN
  SELECT a.inicio
    INTO v_inicio
    FROM public.appointments AS a
   WHERE a.id = p_appointment_id
     AND a.business_id = p_business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'cita_no_encontrada';
  END IF;

  v_token :=
    replace(gen_random_uuid()::text, '-', '')
    || replace(gen_random_uuid()::text, '-', '');
  v_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
  -- Al menos 90 dias desde la reserva o 7 dias despues de la cita si esta es
  -- mas lejana (maximo 60 dias), para que el enlace siga vigente al usarlo.
  v_expira := greatest(
    p_ahora + interval '90 days',
    v_inicio + interval '7 days'
  );

  INSERT INTO public.appointment_tokens (
    business_id, appointment_id, token_hash, proposito, expira_en, creado_en
  )
  VALUES (
    p_business_id, p_appointment_id, v_hash, 'confirmacion', v_expira, p_ahora
  );

  RETURN QUERY SELECT v_token, v_expira;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.emitir_token_confirmacion(
  uuid, uuid, timestamptz
) FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint

-- Crea la reserva publica en una sola transaccion.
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
      RETURNING c.id INTO v_cliente_id;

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

-- Lectura publica de la cita a partir del token opaco. Con p_slug no nulo
-- exige que el token pertenezca a ese negocio; con NULL sirve para el .ics,
-- ya que el token es unico globalmente. No devuelve datos de clientes.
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
    AND t.proposito IN ('confirmacion', 'calendario')
    AND (p_slug IS NULL OR b.slug = v_slug)
  LIMIT 1;

  RETURN v_datos;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cita_publica_por_token(text, text)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cita_publica_por_token(text, text) TO anon;
