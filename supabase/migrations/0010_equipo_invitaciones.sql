-- Fase 6: equipo, invitaciones y limite de profesionales.
-- Se apoya en el esquema de 0009 (members.correo, estado_invitacion con
-- default 'aceptada' y restricciones de coherencia de invitaciones).

-- Limite de profesionales por plan, fuente unica en SQL para las RPC. El
-- servidor usa DERECHOS_POR_PLAN / obtenerDerechos con los mismos valores.
-- Profesional = miembro activo con es_atendible = true y membresia aceptada.
CREATE OR REPLACE FUNCTION private.limite_profesionales_plan(p_plan text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_plan
    WHEN 'gratis' THEN 1
    WHEN 'basico' THEN 2
    WHEN 'pro' THEN 8
    ELSE NULL
  END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.limite_profesionales_plan(text)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint

-- Alta inicial: igual que 0008 (con el advisory lock por usuario) y ademas
-- guarda el correo normalizado del dueno y deja su invitacion como aceptada.
CREATE OR REPLACE FUNCTION public.crear_negocio_inicial(
  p_nombre text,
  p_slug text
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_usuario_id uuid := (SELECT auth.uid());
  v_business_id uuid;
  v_owner_nombre text;
  v_owner_correo text;
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_slug text := btrim(coalesce(p_slug, ''));
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_autenticado';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_usuario_id::text, 0)
  );

  IF char_length(v_nombre) < 2 OR char_length(v_nombre) > 80 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'nombre_invalido';
  END IF;

  IF v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     OR char_length(v_slug) < 3
     OR char_length(v_slug) > 48 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'slug_invalido';
  END IF;

  SELECT COALESCE(
           NULLIF(btrim(u.raw_user_meta_data ->> 'nombre'), ''),
           NULLIF(split_part(u.email, '@', 1), ''),
           'Dueño'
         ),
         NULLIF(lower(btrim(u.email)), '')
    INTO v_owner_nombre, v_owner_correo
    FROM auth.users AS u
   WHERE u.id = v_usuario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_autenticado';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.user_id = v_usuario_id
      AND m.activo = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ya_tiene_negocio';
  END IF;

  BEGIN
    INSERT INTO public.businesses (nombre, slug)
    VALUES (v_nombre, v_slug)
    RETURNING id INTO v_business_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'slug_en_uso';
  END;

  INSERT INTO public.members (
    business_id,
    user_id,
    correo,
    rol,
    nombre,
    es_atendible,
    activo,
    estado_invitacion
  )
  VALUES (
    v_business_id,
    v_usuario_id,
    v_owner_correo,
    'owner',
    v_owner_nombre,
    true,
    true,
    'aceptada'
  );

  INSERT INTO public.subscriptions (business_id, plan, estado)
  VALUES (v_business_id, 'gratis', 'prueba');

  RETURN v_business_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.crear_negocio_inicial(text, text)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.crear_negocio_inicial(text, text)
  TO authenticated;
--> statement-breakpoint

-- Invitaciones pendientes del usuario autenticado. Devuelve solo lo minimo
-- para mostrar la invitacion (sin correos, ids de Auth ni datos de otros
-- miembros). Se apoya en que las invitaciones pendientes tienen user_id nulo
-- y activo = false; por eso no son visibles por RLS y se leen via esta RPC.
CREATE OR REPLACE FUNCTION public.listar_invitaciones_pendientes()
RETURNS TABLE (
  member_id uuid,
  negocio_nombre text,
  rol text,
  creado_en timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.id AS member_id,
         b.nombre AS negocio_nombre,
         m.rol,
         m.creado_en
    FROM public.members AS m
    JOIN public.businesses AS b ON b.id = m.business_id
    JOIN auth.users AS u ON u.id = (SELECT auth.uid())
   WHERE u.email IS NOT NULL
     AND m.correo IS NOT NULL
     AND m.correo = lower(btrim(u.email))
     AND m.estado_invitacion = 'pendiente'
     AND m.user_id IS NULL
     AND m.activo = false
   ORDER BY m.creado_en, m.id;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.listar_invitaciones_pendientes()
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.listar_invitaciones_pendientes()
  TO authenticated;
--> statement-breakpoint

-- Acepta una invitacion pendiente del correo del usuario autenticado. Todo
-- ocurre en una transaccion: valida que la invitacion sea suya y este
-- pendiente, serializa los cambios de equipo del negocio con el mismo
-- advisory lock que usa la app, verifica que la cuenta no pertenezca ya a un
-- negocio activo, aplica el limite de profesionales del plan y vincula la
-- membresia. Si algo falla, la invitacion queda como estaba.
CREATE OR REPLACE FUNCTION public.aceptar_invitacion(p_member_id uuid)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_usuario_id uuid := (SELECT auth.uid());
  v_correo text;
  v_miembro record;
  v_plan text;
  v_limite integer;
  v_profesionales integer;
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_autenticado';
  END IF;

  SELECT NULLIF(lower(btrim(u.email)), '')
    INTO v_correo
    FROM auth.users AS u
   WHERE u.id = v_usuario_id;

  IF v_correo IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invitacion_invalida';
  END IF;

  SELECT m.id,
         m.business_id,
         m.correo,
         m.estado_invitacion,
         m.user_id,
         m.activo,
         m.es_atendible
    INTO v_miembro
    FROM public.members AS m
   WHERE m.id = p_member_id
   FOR UPDATE;

  IF NOT FOUND
     OR v_miembro.estado_invitacion <> 'pendiente'
     OR v_miembro.user_id IS NOT NULL
     OR v_miembro.activo
     OR v_miembro.correo IS DISTINCT FROM v_correo THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invitacion_invalida';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('equipo:' || v_miembro.business_id::text, 0)
  );

  IF EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.user_id = v_usuario_id
      AND m.activo = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ya_tiene_negocio';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.business_id = v_miembro.business_id
      AND m.user_id = v_usuario_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ya_pertenece_equipo';
  END IF;

  SELECT s.plan
    INTO v_plan
    FROM public.subscriptions AS s
   WHERE s.business_id = v_miembro.business_id;

  v_limite := private.limite_profesionales_plan(v_plan);
  IF v_limite IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'plan_no_disponible';
  END IF;

  IF v_miembro.es_atendible THEN
    SELECT count(*)::integer
      INTO v_profesionales
      FROM public.members AS m
     WHERE m.business_id = v_miembro.business_id
       AND m.activo = true
       AND m.es_atendible = true
       AND m.estado_invitacion = 'aceptada';

    IF v_profesionales >= v_limite THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'limite_profesionales';
    END IF;
  END IF;

  BEGIN
    UPDATE public.members
       SET user_id = v_usuario_id,
           estado_invitacion = 'aceptada',
           activo = true
     WHERE id = v_miembro.id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ya_pertenece_equipo';
  END;

  RETURN v_miembro.business_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.aceptar_invitacion(uuid)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.aceptar_invitacion(uuid)
  TO authenticated;
--> statement-breakpoint

-- El dueno puede cancelar (eliminar) solo invitaciones pendientes sin usuario
-- vinculado. Los miembros aceptados nunca se borran: se desactivan.
GRANT DELETE ON TABLE public.members TO authenticated;
--> statement-breakpoint
CREATE POLICY members_delete_owner_pending
  ON public.members
  FOR DELETE
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    AND estado_invitacion = 'pendiente'
    AND user_id IS NULL
  );
