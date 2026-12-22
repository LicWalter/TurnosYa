-- Fase 19: cobro de suscripciones con Wompi.
--
-- - subscription_payments: un registro por intento de cobro, creado ANTES de
--   llamar a Wompi. Su referencia es unica y se reutiliza en los reintentos de
--   red, por lo que un mismo cobro no puede hacerse dos veces.
-- - subscriptions.id_pasarela: id de la fuente de pago en Wompi. Nunca se
--   guardan datos de la tarjeta.
-- - pagos_worker: rol interno sin login ni privilegios de tabla. Las funciones
--   no se conceden a authenticated: quien pudiera llamarlas por PostgREST
--   podria asociar una fuente de pago ajena o activar un plan sin pagar.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pagos_worker'
  ) THEN
    EXECUTE 'CREATE ROLE pagos_worker';
  END IF;
END
$$;
--> statement-breakpoint
ALTER ROLE pagos_worker NOLOGIN NOINHERIT NOBYPASSRLS;
--> statement-breakpoint
GRANT pagos_worker TO app_runtime WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
REVOKE ALL ON SCHEMA public FROM pagos_worker;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO pagos_worker;
--> statement-breakpoint
ALTER TABLE public.subscriptions
  ADD COLUMN prueba_usada_en timestamptz,
  ADD COLUMN plan_siguiente text,
  ADD COLUMN correo_pago text,
  ADD CONSTRAINT subscriptions_plan_siguiente_check
    CHECK (plan_siguiente IN ('basico', 'pro'));
--> statement-breakpoint
CREATE TABLE public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  plan text NOT NULL,
  monto_centavos bigint NOT NULL,
  moneda text NOT NULL DEFAULT 'COP',
  referencia text NOT NULL,
  fuente_pago text NOT NULL,
  transaccion_id text,
  estado text NOT NULL DEFAULT 'pendiente',
  revisado_en timestamptz NOT NULL DEFAULT now(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_payments_referencia_unique UNIQUE (referencia),
  CONSTRAINT subscription_payments_transaccion_unique UNIQUE (transaccion_id),
  CONSTRAINT subscription_payments_plan_check CHECK (plan IN ('basico', 'pro')),
  CONSTRAINT subscription_payments_monto_check CHECK (monto_centavos > 0),
  CONSTRAINT subscription_payments_moneda_check CHECK (moneda = 'COP'),
  CONSTRAINT subscription_payments_estado_check
    CHECK (estado IN ('pendiente', 'aprobado', 'rechazado', 'error', 'anulado'))
);
--> statement-breakpoint
-- Un solo cobro abierto por negocio.
CREATE UNIQUE INDEX subscription_payments_un_pendiente_idx
  ON public.subscription_payments (business_id) WHERE estado = 'pendiente';
--> statement-breakpoint
CREATE INDEX subscription_payments_business_id_creado_en_idx
  ON public.subscription_payments (business_id, creado_en DESC);
--> statement-breakpoint
CREATE TRIGGER subscription_payments_actualizado_en
  BEFORE UPDATE ON public.subscription_payments
  FOR EACH ROW EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.subscription_payments
  FROM PUBLIC, anon, authenticated, app_runtime, recordatorios_worker, webhooks_worker, pagos_worker;
--> statement-breakpoint
GRANT SELECT ON TABLE public.subscription_payments TO authenticated;
--> statement-breakpoint
CREATE POLICY subscription_payments_select_owner
  ON public.subscription_payments
  FOR SELECT TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- Prueba de 14 dias, una sola vez por negocio y sin tarjeta.
CREATE FUNCTION public.iniciar_prueba_plan(
  p_business_id uuid,
  p_plan text,
  p_ahora timestamptz
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
BEGIN
  IF p_plan IS NULL OR p_plan NOT IN ('basico', 'pro') THEN
    RETURN 'plan_invalido';
  END IF;
  SELECT * INTO v_sub FROM public.subscriptions
   WHERE business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'no_encontrado';
  END IF;
  -- Quien ya pago o ya probo no tiene prueba.
  IF v_sub.prueba_usada_en IS NOT NULL OR v_sub.plan <> 'gratis' THEN
    RETURN 'prueba_usada';
  END IF;
  UPDATE public.subscriptions
     SET plan = p_plan,
         estado = 'prueba',
         periodo_actual_fin = p_ahora + interval '14 days',
         prueba_usada_en = p_ahora
   WHERE id = v_sub.id;
  RETURN 'ok';
END;
$$;
--> statement-breakpoint
-- Guarda la fuente de pago y el plan elegido. Con un periodo vigente no cobra:
-- en prueba el plan cambia ya y se cobra al terminar; en un periodo pagado el
-- plan nuevo empieza en la siguiente renovacion. Devuelve 'cobrar' cuando no
-- hay periodo vigente.
CREATE FUNCTION public.guardar_fuente_pago(
  p_business_id uuid,
  p_plan text,
  p_fuente text,
  p_correo text,
  p_ahora timestamptz
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_pagado boolean;
BEGIN
  IF p_plan IS NULL OR p_plan NOT IN ('basico', 'pro')
     OR NULLIF(btrim(p_fuente), '') IS NULL
     OR NULLIF(btrim(p_correo), '') IS NULL THEN
    RETURN 'datos_invalidos';
  END IF;
  SELECT s.* INTO v_sub
    FROM public.subscriptions AS s
    JOIN public.businesses AS b ON b.id = s.business_id
   WHERE s.business_id = p_business_id AND b.eliminar_despues_de IS NULL
     FOR UPDATE OF s;
  IF NOT FOUND THEN
    RETURN 'no_encontrado';
  END IF;

  IF v_sub.plan <> 'gratis' AND v_sub.periodo_actual_fin > p_ahora
     AND v_sub.estado <> 'vencida' THEN
    v_pagado := EXISTS (
      SELECT 1 FROM public.subscription_payments AS p
       WHERE p.business_id = p_business_id AND p.estado = 'aprobado'
    );
    UPDATE public.subscriptions
       SET id_pasarela = p_fuente,
           correo_pago = p_correo,
           plan = CASE WHEN v_pagado THEN plan ELSE p_plan END,
           plan_siguiente = CASE WHEN v_pagado AND p_plan <> plan THEN p_plan END,
           estado = CASE WHEN v_pagado THEN 'activa' ELSE 'prueba' END
     WHERE id = v_sub.id;
    RETURN 'programado';
  END IF;

  UPDATE public.subscriptions
     SET id_pasarela = p_fuente,
         correo_pago = p_correo,
         plan_siguiente = p_plan
   WHERE id = v_sub.id;
  RETURN 'cobrar';
END;
$$;
--> statement-breakpoint
-- Cancela la renovacion. El plan sigue hasta el fin del periodo ya pagado.
CREATE FUNCTION public.cancelar_suscripcion(p_business_id uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.subscriptions
     SET estado = 'cancelada',
         plan_siguiente = NULL,
         id_pasarela = NULL,
         correo_pago = NULL
   WHERE business_id = p_business_id
     AND plan <> 'gratis'
     AND estado IN ('prueba', 'activa', 'gracia')
     AND periodo_actual_fin IS NOT NULL;
  RETURN CASE WHEN FOUND THEN 'ok' ELSE 'sin_suscripcion' END;
END;
$$;
--> statement-breakpoint
-- Abre un cobro si corresponde. El monto lo pone el servidor, nunca el cliente.
CREATE FUNCTION private.abrir_cobro(
  p_business_id uuid,
  p_monto_basico bigint,
  p_monto_pro bigint,
  p_ahora timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_plan text;
  v_id uuid := gen_random_uuid();
BEGIN
  SELECT s.* INTO v_sub
    FROM public.subscriptions AS s
    JOIN public.businesses AS b ON b.id = s.business_id
   WHERE s.business_id = p_business_id AND b.eliminar_despues_de IS NULL
     FOR UPDATE OF s;
  IF NOT FOUND OR v_sub.id_pasarela IS NULL THEN
    RETURN NULL;
  END IF;
  v_plan := coalesce(v_sub.plan_siguiente, v_sub.plan);
  IF v_plan = 'gratis' OR EXISTS (
    SELECT 1 FROM public.subscription_payments AS p
     WHERE p.business_id = p_business_id AND p.estado = 'pendiente'
  ) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.subscription_payments
    (id, business_id, plan, monto_centavos, referencia, fuente_pago, revisado_en, creado_en)
  VALUES (
    v_id, p_business_id, v_plan,
    CASE v_plan WHEN 'pro' THEN p_monto_pro ELSE p_monto_basico END,
    'turnoya-' || v_id::text, v_sub.id_pasarela, p_ahora, p_ahora
  );
  RETURN v_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION private.cobro_json(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'referencia', p.referencia,
    'monto', p.monto_centavos,
    'fuente', p.fuente_pago,
    'transaccion', p.transaccion_id,
    'correo', s.correo_pago
  )
    FROM public.subscription_payments AS p
    JOIN public.subscriptions AS s ON s.business_id = p.business_id
   WHERE p.id = p_id;
$$;
--> statement-breakpoint
-- Cobro inmediato al suscribirse sin periodo vigente.
CREATE FUNCTION public.abrir_cobro_suscripcion(
  p_business_id uuid,
  p_monto_basico bigint,
  p_monto_pro bigint,
  p_ahora timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.subscriptions AS s
     WHERE s.business_id = p_business_id AND s.plan <> 'gratis'
       AND s.estado <> 'vencida' AND s.periodo_actual_fin > p_ahora
  ) THEN
    RETURN NULL;
  END IF;
  v_id := private.abrir_cobro(p_business_id, p_monto_basico, p_monto_pro, p_ahora);
  RETURN private.cobro_json(v_id);
END;
$$;
--> statement-breakpoint
-- Trabajo del cron: vence lo que supero su plazo, abre las renovaciones y
-- devuelve los cobros que hay que enviar o consultar.
CREATE FUNCTION public.reclamar_cobros(
  p_monto_basico bigint,
  p_monto_pro bigint,
  p_ahora timestamptz,
  p_limite integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_negocio uuid;
  v_id uuid;
  v_ids uuid[] := '{}';
BEGIN
  -- Un cobro sin respuesta mantiene la suscripcion abierta: aun puede aprobarse.
  UPDATE public.subscriptions AS s
     SET estado = 'vencida', plan_siguiente = NULL
   WHERE s.plan <> 'gratis'
     AND (
       (s.estado IN ('activa', 'gracia')
         AND s.periodo_actual_fin + interval '120 hours' <= p_ahora)
       OR (s.estado = 'prueba' AND s.id_pasarela IS NULL
         AND s.periodo_actual_fin <= p_ahora)
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.subscription_payments AS p
        WHERE p.business_id = s.business_id AND p.estado = 'pendiente'
     );

  FOR v_id IN
    SELECT p.id FROM public.subscription_payments AS p
     WHERE p.estado = 'pendiente'
       AND p.revisado_en <= p_ahora - interval '10 minutes'
     ORDER BY p.revisado_en
     LIMIT p_limite
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.subscription_payments SET revisado_en = p_ahora WHERE id = v_id;
    v_ids := v_ids || v_id;
  END LOOP;

  -- Renovacion al vencer y un reintento diario durante la gracia.
  FOR v_negocio IN
    SELECT s.business_id FROM public.subscriptions AS s
     WHERE s.id_pasarela IS NOT NULL
       AND s.plan <> 'gratis'
       AND s.estado IN ('prueba', 'activa', 'gracia')
       AND s.periodo_actual_fin <= p_ahora
       AND NOT EXISTS (
         SELECT 1 FROM public.subscription_payments AS p
          WHERE p.business_id = s.business_id
            AND (p.estado = 'pendiente'
              OR (p.estado <> 'aprobado' AND p.creado_en > p_ahora - interval '24 hours'))
       )
     ORDER BY s.periodo_actual_fin
     LIMIT p_limite
     FOR UPDATE SKIP LOCKED
  LOOP
    v_id := private.abrir_cobro(v_negocio, p_monto_basico, p_monto_pro, p_ahora);
    IF v_id IS NOT NULL THEN
      v_ids := v_ids || v_id;
    END IF;
  END LOOP;

  RETURN coalesce(
    (SELECT jsonb_agg(private.cobro_json(u.id)) FROM unnest(v_ids) AS u(id)),
    '[]'::jsonb
  );
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.registrar_transaccion_cobro(
  p_referencia text,
  p_transaccion text
)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.subscription_payments
     SET transaccion_id = p_transaccion
   WHERE referencia = p_referencia AND transaccion_id IS NULL;
$$;
--> statement-breakpoint
-- Aplica el estado final de un cobro. Idempotente: un cobro cerrado solo puede
-- pasar de aprobado a anulado, que se registra sin tocar el plan.
CREATE FUNCTION public.resolver_cobro(
  p_referencia text,
  p_transaccion text,
  p_estado text,
  p_monto bigint,
  p_ahora timestamptz
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cobro public.subscription_payments%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_negocio uuid;
  v_base timestamptz;
BEGIN
  IF p_estado IS NULL
     OR p_estado NOT IN ('aprobado', 'rechazado', 'error', 'anulado') THEN
    RETURN 'estado_invalido';
  END IF;
  SELECT business_id INTO v_negocio FROM public.subscription_payments
   WHERE referencia = p_referencia;
  IF NOT FOUND THEN
    RETURN 'no_encontrado';
  END IF;
  -- Mismo orden de bloqueo que abrir_cobro: suscripcion y luego cobro.
  SELECT * INTO v_sub FROM public.subscriptions
   WHERE business_id = v_negocio FOR UPDATE;
  SELECT * INTO v_cobro FROM public.subscription_payments
   WHERE referencia = p_referencia FOR UPDATE;

  IF v_cobro.transaccion_id IS NOT NULL
     AND v_cobro.transaccion_id IS DISTINCT FROM p_transaccion THEN
    RETURN 'transaccion_distinta';
  END IF;
  IF v_cobro.estado = 'aprobado' AND p_estado = 'anulado' THEN
    UPDATE public.subscription_payments SET estado = 'anulado' WHERE id = v_cobro.id;
    RETURN 'anulado';
  END IF;
  IF v_cobro.estado <> 'pendiente' THEN
    RETURN 'repetido';
  END IF;
  IF p_estado = 'aprobado' AND p_monto IS DISTINCT FROM v_cobro.monto_centavos THEN
    RETURN 'monto_distinto';
  END IF;

  UPDATE public.subscription_payments
     SET estado = p_estado, transaccion_id = coalesce(p_transaccion, transaccion_id)
   WHERE id = v_cobro.id;

  IF p_estado = 'aprobado' THEN
    -- La renovacion dentro de la gracia continua el periodo anterior; un alta
    -- nueva empieza ahora. El mes se cuenta en hora de Bogota.
    v_base := CASE
      WHEN v_sub.plan <> 'gratis' AND v_sub.estado <> 'vencida'
        AND v_sub.periodo_actual_fin + interval '120 hours' > p_ahora
      THEN v_sub.periodo_actual_fin ELSE p_ahora END;
    UPDATE public.subscriptions
       SET plan = v_cobro.plan,
           plan_siguiente = NULL,
           -- Si cancelo mientras se cobraba, conserva lo pagado sin renovar.
           estado = CASE WHEN id_pasarela IS NULL THEN 'cancelada' ELSE 'activa' END,
           periodo_actual_fin =
             ((v_base AT TIME ZONE 'America/Bogota') + interval '1 month')
               AT TIME ZONE 'America/Bogota'
     WHERE id = v_sub.id;
  ELSE
    UPDATE public.subscriptions
       SET estado = 'gracia'
     WHERE id = v_sub.id AND plan <> 'gratis'
       AND estado IN ('prueba', 'activa')
       AND periodo_actual_fin <= p_ahora;
  END IF;
  RETURN 'ok';
END;
$$;
--> statement-breakpoint
-- Evento del webhook. El servidor ya verifico la firma y consulto la
-- transaccion en Wompi; aqui se registra y se aplica en una transaccion.
CREATE FUNCTION public.procesar_evento_pago(
  p_evento_id text,
  p_tipo text,
  p_referencia text,
  p_transaccion text,
  p_estado text,
  p_monto bigint,
  p_ahora timestamptz
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_evento uuid;
  v_resultado text;
BEGIN
  INSERT INTO public.webhook_events (proveedor, event_id, tipo, payload, recibido_en)
  VALUES ('wompi', p_evento_id, p_tipo,
    jsonb_build_object('referencia', p_referencia, 'estado', p_estado), p_ahora)
  ON CONFLICT (proveedor, event_id) DO NOTHING
  RETURNING id INTO v_evento;
  IF v_evento IS NULL THEN
    RETURN 'repetido';
  END IF;
  v_resultado := public.resolver_cobro(
    p_referencia, p_transaccion, p_estado, p_monto, p_ahora);
  UPDATE public.webhook_events
     SET resultado = jsonb_build_object('resultado', v_resultado), procesado_en = p_ahora
   WHERE id = v_evento;
  RETURN v_resultado;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  v_funcion text;
BEGIN
  FOREACH v_funcion IN ARRAY ARRAY[
    'private.abrir_cobro(uuid, bigint, bigint, timestamptz)',
    'private.cobro_json(uuid)',
    'public.iniciar_prueba_plan(uuid, text, timestamptz)',
    'public.guardar_fuente_pago(uuid, text, text, text, timestamptz)',
    'public.cancelar_suscripcion(uuid)',
    'public.abrir_cobro_suscripcion(uuid, bigint, bigint, timestamptz)',
    'public.reclamar_cobros(bigint, bigint, timestamptz, integer)',
    'public.registrar_transaccion_cobro(text, text)',
    'public.resolver_cobro(text, text, text, bigint, timestamptz)',
    'public.procesar_evento_pago(text, text, text, text, text, bigint, timestamptz)'
  ] LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, recordatorios_worker, webhooks_worker, pagos_worker',
      v_funcion);
    IF v_funcion LIKE 'public.%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO pagos_worker', v_funcion);
    END IF;
  END LOOP;
END
$$;
