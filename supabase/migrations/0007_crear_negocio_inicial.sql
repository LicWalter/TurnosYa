-- Alta inicial de un negocio en una sola transaccion: negocio, miembro dueño
-- activo y suscripcion inicial Gratis en estado de prueba. El usuario se toma
-- siempre de auth.uid(); el cliente no envia business_id ni rol.
--
-- El slug reservado se valida en el servidor de la app contra la lista unica
-- de src/config/slugs.ts. Aqui se validan formato, longitud y unicidad, que
-- son las garantias que deben cumplirse aunque se llame a la RPC directamente.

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
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_slug text := btrim(coalesce(p_slug, ''));
BEGIN
  IF v_usuario_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_autenticado';
  END IF;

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
         )
    INTO v_owner_nombre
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
    rol,
    nombre,
    es_atendible,
    activo
  )
  VALUES (
    v_business_id,
    v_usuario_id,
    'owner',
    v_owner_nombre,
    true,
    true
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
