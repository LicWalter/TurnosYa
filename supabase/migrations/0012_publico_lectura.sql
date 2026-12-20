-- Fase 9: lectura publica por slug y disponibilidad.
-- Las tablas siguen cerradas a anon. La pagina publica solo puede ejecutar
-- estas funciones SECURITY DEFINER, que devuelven datos sin PII de clientes.

CREATE OR REPLACE FUNCTION public.negocio_publico(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'negocio', jsonb_build_object(
      'nombre', b.nombre,
      'slug', b.slug,
      'zonaHoraria', b.zona_horaria,
      'moneda', b.moneda
    ),
    'servicios', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'nombre', s.nombre,
          'duracionMin', s.duracion_min,
          'precioCentavos', s.precio_centavos
        )
        ORDER BY s.nombre, s.id
      )
      FROM public.services AS s
      WHERE s.business_id = b.id
        AND s.activo = true
    ), '[]'::jsonb),
    'profesionales', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'nombre', m.nombre,
          'servicios', COALESCE((
            SELECT jsonb_agg(ms.service_id ORDER BY ms.service_id)
            FROM public.member_services AS ms
            JOIN public.services AS s2
              ON s2.id = ms.service_id
             AND s2.business_id = ms.business_id
            WHERE ms.member_id = m.id
              AND ms.business_id = b.id
              AND s2.activo = true
          ), '[]'::jsonb)
        )
        ORDER BY m.nombre, m.id
      )
      FROM public.members AS m
      WHERE m.business_id = b.id
        AND m.activo = true
        AND m.es_atendible = true
        AND EXISTS (
          SELECT 1
          FROM public.member_services AS ms
          JOIN public.services AS s3
            ON s3.id = ms.service_id
           AND s3.business_id = ms.business_id
          WHERE ms.member_id = m.id
            AND ms.business_id = b.id
            AND s3.activo = true
        )
    ), '[]'::jsonb)
  )
  FROM public.businesses AS b
  WHERE b.slug = lower(btrim(coalesce(p_slug, '')))
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.negocio_publico(text)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.negocio_publico(text) TO anon;
--> statement-breakpoint

-- Devuelve solo la configuracion de agenda, el servicio y los datos de
-- horarios/bloqueos/citas necesarios para calcular huecos en el servidor. No
-- expone clientes, telefonos, correos ni ids de citas.
CREATE OR REPLACE FUNCTION public.disponibilidad_publica(
  p_slug text,
  p_servicio_id uuid,
  p_miembro_id uuid,
  p_desde date,
  p_hasta date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_business_id uuid;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_servicio jsonb;
  v_profesionales jsonb;
BEGIN
  IF p_desde IS NULL
     OR p_hasta IS NULL
     OR p_hasta < p_desde
     OR p_hasta - p_desde > 60 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'rango_invalido';
  END IF;

  SELECT b.id
    INTO v_business_id
    FROM public.businesses AS b
   WHERE b.slug = lower(btrim(coalesce(p_slug, '')));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
           'id', s.id,
           'nombre', s.nombre,
           'duracionMin', s.duracion_min,
           'precioCentavos', s.precio_centavos
         )
    INTO v_servicio
    FROM public.services AS s
   WHERE s.id = p_servicio_id
     AND s.business_id = v_business_id
     AND s.activo = true;

  IF v_servicio IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_miembro_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.members AS m
       JOIN public.member_services AS ms
         ON ms.member_id = m.id
        AND ms.business_id = m.business_id
       WHERE m.id = p_miembro_id
         AND m.business_id = v_business_id
         AND m.activo = true
         AND m.es_atendible = true
         AND ms.service_id = p_servicio_id
     ) THEN
    RETURN NULL;
  END IF;

  v_inicio := p_desde::timestamp AT TIME ZONE 'America/Bogota';
  v_fin := (p_hasta + 1)::timestamp AT TIME ZONE 'America/Bogota';

  SELECT COALESCE(jsonb_agg(
           jsonb_build_object(
             'id', m.id,
             'nombre', m.nombre,
             'tramos', COALESCE((
               SELECT jsonb_agg(
                 jsonb_build_object(
                   'diaSemana', wh.dia_semana,
                   'horaInicio', wh.hora_inicio::text,
                   'horaFin', wh.hora_fin::text
                 )
                 ORDER BY wh.dia_semana, wh.hora_inicio, wh.hora_fin
               )
               FROM public.working_hours AS wh
               WHERE wh.member_id = m.id
                 AND wh.business_id = v_business_id
             ), '[]'::jsonb),
             'bloqueos', COALESCE((
               SELECT jsonb_agg(
                 jsonb_build_object('inicio', t.inicio, 'fin', t.fin)
                 ORDER BY t.inicio, t.fin
               )
               FROM public.time_off AS t
               WHERE t.member_id = m.id
                 AND t.business_id = v_business_id
                 AND t.inicio < v_fin
                 AND t.fin > v_inicio
             ), '[]'::jsonb),
             'citas', COALESCE((
               SELECT jsonb_agg(
                 jsonb_build_object('inicio', a.inicio, 'fin', a.fin)
                 ORDER BY a.inicio, a.fin
               )
               FROM public.appointments AS a
               WHERE a.member_id = m.id
                 AND a.business_id = v_business_id
                 AND a.estado <> 'cancelada'
                 AND a.inicio < v_fin
                 AND a.fin > v_inicio
             ), '[]'::jsonb)
           )
           ORDER BY m.nombre, m.id
         ), '[]'::jsonb)
    INTO v_profesionales
    FROM public.members AS m
    JOIN public.member_services AS ms
      ON ms.member_id = m.id
     AND ms.business_id = m.business_id
   WHERE m.business_id = v_business_id
     AND m.activo = true
     AND m.es_atendible = true
     AND ms.service_id = p_servicio_id
     AND (p_miembro_id IS NULL OR m.id = p_miembro_id);

  RETURN jsonb_build_object(
    'negocio', (
      SELECT jsonb_build_object(
               'slotIntervalMin', b.slot_interval_min,
               'minAdvanceMin', b.min_advance_min,
               'maxAdvanceDays', b.max_advance_days
             )
        FROM public.businesses AS b
       WHERE b.id = v_business_id
    ),
    'servicio', v_servicio,
    'profesionales', v_profesionales
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.disponibilidad_publica(
  text, uuid, uuid, date, date
) FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.disponibilidad_publica(
  text, uuid, uuid, date, date
) TO anon;
