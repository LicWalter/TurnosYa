-- Fase 6: refuerza la aceptacion de invitaciones.
-- 1) Toma los advisory locks en orden fijo (usuario -> negocio) antes de
--    bloquear la fila del miembro: serializa por cuenta (una sola membresia
--    activa, igual que crear_negocio_inicial) y por negocio (cupo de
--    profesionales, igual que las acciones del equipo) sin ciclos de espera.
-- 2) Cuenta como profesionales solo a miembros con cuenta vinculada,
--    invitacion aceptada, activos y atendibles.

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
  v_business_id uuid;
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

  SELECT m.business_id
    INTO v_business_id
    FROM public.members AS m
   WHERE m.id = p_member_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invitacion_invalida';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_usuario_id::text, 0)
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('equipo:' || v_business_id::text, 0)
  );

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
       AND m.user_id IS NOT NULL
       AND m.estado_invitacion = 'aceptada'
       AND m.activo = true
       AND m.es_atendible = true;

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
