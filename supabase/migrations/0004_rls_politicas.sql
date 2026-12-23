-- RLS activa en todas las tablas de negocio. Las políticas son solo para
-- authenticated; anon no tiene permisos sobre las tablas y app_runtime no
-- tiene privilegios directos ni políticas.
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- businesses: cualquier miembro activo lee su negocio; solo el owner actualiza.
-- Sin INSERT ni DELETE para usuarios (la creación será una función SECURITY
-- DEFINER en Fase 4).
CREATE POLICY businesses_select_members
  ON public.businesses
  FOR SELECT
  TO authenticated
  USING (id IN (SELECT private.user_business_ids()));
--> statement-breakpoint
CREATE POLICY businesses_update_owner
  ON public.businesses
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(id)))
  WITH CHECK ((SELECT private.is_business_owner(id)));
--> statement-breakpoint
-- members: el owner ve y gestiona miembros de su negocio; el staff solo ve su
-- propia fila activa. Sin DELETE: se desactiva con activo = false.
CREATE POLICY members_select_owner_or_self
  ON public.members
  FOR SELECT
  TO authenticated
  USING (
    (SELECT private.is_business_owner(business_id))
    OR (user_id = (SELECT auth.uid()) AND activo = true)
  );
--> statement-breakpoint
CREATE POLICY members_insert_owner
  ON public.members
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
CREATE POLICY members_update_owner
  ON public.members
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)))
  WITH CHECK ((SELECT private.is_business_owner(business_id)));
--> statement-breakpoint
-- subscriptions: solo el owner lee la suscripción de su negocio. Sin escritura
-- para usuarios.
CREATE POLICY subscriptions_select_owner
  ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_business_owner(business_id)));
