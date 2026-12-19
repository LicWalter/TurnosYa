-- Reglas de dominio de la Fase 3 que Drizzle no expresa: restricciones de
-- exclusión, helper de pertenencia para staff, privilegios mínimos, RLS y
-- políticas de las tablas nuevas.

-- Una cita no cancelada ocupa el rango [inicio, fin) del profesional. Dos
-- rangos solapados del mismo profesional fallan con SQLSTATE 23P01; rangos
-- adyacentes, otro profesional o citas canceladas no entran en la exclusión.
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_sin_solapamiento_excl
  EXCLUDE USING gist (
    member_id WITH =,
    tstzrange(inicio, fin, '[)') WITH &&
  )
  WHERE (estado <> 'cancelada');
--> statement-breakpoint
-- Dos tramos de horario del mismo profesional y día no pueden solaparse. La
-- fecha fija solo convierte la hora local en un rango comparable.
ALTER TABLE public.working_hours
  ADD CONSTRAINT working_hours_sin_solapamiento_excl
  EXCLUDE USING gist (
    member_id WITH =,
    dia_semana WITH =,
    tsrange(
      DATE '2000-01-01' + hora_inicio,
      DATE '2000-01-01' + hora_fin,
      '[)'
    ) WITH &&
  );
--> statement-breakpoint
-- Miembro activo vinculado al usuario autenticado. Permite que un staff vea
-- solo sus propios horarios, bloqueos, asignaciones y citas.
CREATE OR REPLACE FUNCTION private.is_member_of_user(target_member_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.id = target_member_id
      AND m.user_id = (SELECT auth.uid())
      AND m.activo = true
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.is_member_of_user(uuid)
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.is_member_of_user(uuid)
  TO authenticated;
--> statement-breakpoint
-- Triggers de actualizado_en en las tablas nuevas que lo tienen.
CREATE TRIGGER services_actualizado_en
  BEFORE UPDATE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER working_hours_actualizado_en
  BEFORE UPDATE ON public.working_hours
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER time_off_actualizado_en
  BEFORE UPDATE ON public.time_off
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER customers_actualizado_en
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER appointments_actualizado_en
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
CREATE TRIGGER reminders_actualizado_en
  BEFORE UPDATE ON public.reminders
  FOR EACH ROW
  EXECUTE FUNCTION private.actualizado_en();
--> statement-breakpoint
-- Sin privilegios directos para PUBLIC, anon ni app_runtime en ninguna tabla
-- nueva. El runtime solo actúa tras SET LOCAL ROLE authenticated o anon.
REVOKE ALL ON TABLE
  public.services,
  public.member_services,
  public.working_hours,
  public.time_off,
  public.customers,
  public.appointments,
  public.reminders,
  public.appointment_tokens,
  public.webhook_events
  FROM PUBLIC, anon, authenticated, app_runtime;
--> statement-breakpoint
-- Privilegios mínimos para authenticated; las políticas RLS restringen filas.
-- No hay DELETE en servicios, clientes, citas, recordatorios ni tokens.
GRANT SELECT, INSERT, UPDATE ON TABLE public.services TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE public.member_services TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.working_hours TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.time_off TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.customers TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.appointments TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.reminders TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.appointment_tokens TO authenticated;
--> statement-breakpoint
-- webhook_events es global y no se expone a los roles de la app: solo
-- funciones privilegiadas de webhooks la usarán en su fase. RLS activa sin
-- políticas.
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- RLS activa en todas las tablas nuevas de negocio.
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.member_services ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.working_hours ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.time_off ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.appointment_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- services: cualquier miembro activo lee los servicios de su negocio; solo el
-- owner crea y actualiza.
CREATE POLICY services_select_members
  ON public.services
  FOR SELECT
  TO authenticated
  USING (business_id IN (SELECT private.user_business_ids()));
--> statement-breakpoint
CREATE POLICY services_insert_owner
  ON public.services
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY services_update_owner
  ON public.services
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- member_services: el owner ve y gestiona todas las asignaciones; el staff
-- solo ve las de su propio miembro.
CREATE POLICY member_services_select_owner_or_self
  ON public.member_services
  FOR SELECT
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  );
--> statement-breakpoint
CREATE POLICY member_services_insert_owner
  ON public.member_services
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY member_services_delete_owner
  ON public.member_services
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- working_hours: el owner ve y gestiona todos; el staff solo los propios.
CREATE POLICY working_hours_select_owner_or_self
  ON public.working_hours
  FOR SELECT
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  );
--> statement-breakpoint
CREATE POLICY working_hours_insert_owner
  ON public.working_hours
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY working_hours_update_owner
  ON public.working_hours
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY working_hours_delete_owner
  ON public.working_hours
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- time_off: el owner ve y gestiona todos; el staff solo los propios.
CREATE POLICY time_off_select_owner_or_self
  ON public.time_off
  FOR SELECT
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  );
--> statement-breakpoint
CREATE POLICY time_off_insert_owner
  ON public.time_off
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY time_off_update_owner
  ON public.time_off
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY time_off_delete_owner
  ON public.time_off
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- customers: datos personales; solo el owner del negocio los lee y gestiona.
-- El staff no tiene acceso. Sin DELETE: se anonimiza/elimina según la política
-- de datos de la Fase 22.
CREATE POLICY customers_select_owner
  ON public.customers
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY customers_insert_owner
  ON public.customers
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY customers_update_owner
  ON public.customers
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- appointments: el owner ve y gestiona todas las citas de su negocio; el
-- staff solo ve y actualiza las citas asignadas a su propio miembro.
CREATE POLICY appointments_select_owner_or_member
  ON public.appointments
  FOR SELECT
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  );
--> statement-breakpoint
CREATE POLICY appointments_insert_owner
  ON public.appointments
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY appointments_update_owner_or_member
  ON public.appointments
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  )
  WITH CHECK (
    (SELECT private.is_business_owner(business_id))
    OR (SELECT private.is_member_of_user(member_id))
  );
--> statement-breakpoint
-- reminders: solo el owner del negocio los lee y gestiona. Las reservas
-- públicas crearán/cancelarán recordatorios mediante funciones privilegiadas.
CREATE POLICY reminders_select_owner
  ON public.reminders
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY reminders_insert_owner
  ON public.reminders
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY reminders_update_owner
  ON public.reminders
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- appointment_tokens: solo el owner del negocio los lee y gestiona. El hash
-- nunca se expone a anon; los flujos públicos validarán con funciones
-- privilegiadas en fases posteriores.
CREATE POLICY appointment_tokens_select_owner
  ON public.appointment_tokens
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY appointment_tokens_insert_owner
  ON public.appointment_tokens
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY appointment_tokens_update_owner
  ON public.appointment_tokens
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
