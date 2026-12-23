# Diseño Fase 9 - Página pública de reservas: lectura y wizard

> Cierre de la Fase 9 sobre `turnoya-dev` (PostgreSQL 17), 20 de diciembre de 2026. No se tocó el esquema de tablas ni RLS: solo se agregaron funciones públicas `SECURITY DEFINER` y el permiso mínimo de esquema para `anon`.

## 1. Alcance

- Página pública por slug (`/[slug]`) con el negocio y sus servicios activos.
- Wizard móvil de reserva en `/[slug]/reservar`: servicio → profesional («cualquiera» o concreto) → día → hora → resumen, sin crear todavía la cita.
- API pública de lectura (`/api/publico/[slug]` y `/api/publico/[slug]/disponibilidad`) que reutiliza el motor puro de la Fase 8.
- Migraciones `0012_publico_lectura.sql` y `0013_publico_permisos.sql`.
- Queda fuera: confirmar la reserva, límite de intentos, calendario y notificaciones (Fase 10 en adelante).

## 2. Decisiones de implementación

### Acceso público con RLS estricta

- Las tablas siguen sin privilegios para `anon`. La lectura pública entra por `conAnonimo` y solo puede ejecutar dos funciones `SECURITY DEFINER` con `search_path = ''`:
  - `public.negocio_publico(p_slug)`: devuelve nombre, slug, zona horaria, moneda, servicios activos y profesionales activos/atendibles con sus servicios activos asignados.
  - `public.disponibilidad_publica(p_slug, p_servicio_id, p_miembro_id, p_desde, p_hasta)`: valida rango (máximo 60 días), negocio, servicio activo y profesional elegible; devuelve configuración de agenda, servicio y por profesional sus tramos, bloqueos y citas no canceladas (solo `inicio`/`fin`). No expone clientes, teléfonos, correos ni ids de citas.
- `0012` revoca `EXECUTE` de `PUBLIC`, `anon`, `authenticated` y `app_runtime` y lo concede solo a `anon`. `0013` otorga `USAGE` del esquema `public` a `anon`, necesario para resolver las funciones; las tablas continúan revocadas.
- `src/features/reservas/publico.ts` valida el slug con la lista única de `src/config/slugs.ts` (`esSlugReservado`, normalización y longitud) antes de consultar. Un slug reservado, inexistente o sin normalizar devuelve `null` → 404.
- La RPC de disponibilidad devuelve datos crudos; el servidor aplica el mismo motor puro `calcularDisponibilidad` con la configuración del negocio (`slot_interval_min`, `min_advance_min`, `max_advance_days`). La respuesta HTTP solo contiene servicio y huecos (`inicio`, `fin`, `miembroId`), sin PII.

### API y cliente

- `GET /api/publico/[slug]` devuelve el negocio público; `GET /api/publico/[slug]/disponibilidad?servicioId=&miembroId=&desde=&hasta=` valida con Zod (`esquemaConsultaDisponibilidad`) y responde 400 si la consulta es inválida, 404 si el negocio, servicio o profesional no existe. Siempre `Cache-Control: no-store`.
- `src/components/providers/QueryProvider.tsx` crea un `QueryClient` por árbol y envuelve la app en `src/app/layout.tsx`. Se instaló `@tanstack/react-query@5.108.9` (fijado exacto), única dependencia nueva de la fase.
- `src/features/reservas/hooks/useDisponibilidad.ts` consulta la API con la clave `(slug, servicioId, miembroId, desde, hasta)` y solo se habilita cuando hay servicio y el paso lo requiere.
- El wizard (`src/features/reservas/components/ReservaWizard.tsx`) vive en estado local del cliente; el rango consultado es hoy (Bogotá) + 14 días. Muestra estados de carga, error con reintento, sin resultados y fechas legibles; objetivos táctiles de al menos 44 px y sin scroll horizontal a 360 px.
- Las páginas públicas exportan `instant = false` porque leen datos sin caché compartida en cada solicitud (Cache Components / Partial Prerendering de Next.js 16.5.3).
- `formatearFechaLocalLegible` en `src/lib/fechas.ts` formatea fechas locales en español interpretándolas al mediodía UTC, sin depender de la zona del navegador.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/fechas.test.ts`: formato legible de fechas locales.
- `tests/unit/publico.test.ts`: acepta slugs normalizados y rechaza reservados, cortos, con espacios, mayúsculas o demasiado largos.

### Integración (`npm run test:db`)

- `tests/integration/publico.test.ts`:
  - `anon` no puede hacer `SELECT` directo sobre tablas del negocio (SQLSTATE `42501`).
  - `negocio_publico` solo devuelve servicios activos y profesionales activos/atendibles del negocio, sin datos de clientes ni de otro negocio.
  - `disponibilidad_publica` no expone PII, rechaza profesionales ajenos o servicios inactivos.
  - `obtenerNegocioPublico`/`obtenerDisponibilidadPublica` validan slug y coinciden exactamente con el motor puro para un conjunto fijo: carga del día en «cualquiera», cita adyacente, bloqueo parcial, selección por profesional concreto y exclusión de inactivos.

### E2E (`npm run test:e2e`)

- `tests/e2e/publico.spec.ts`: a 360×800, sin iniciar sesión, recorre servicio → profesional → día → hora → resumen; verifica ausencia de scroll horizontal, que la respuesta de disponibilidad no contiene datos del cliente sembrado y que slugs reservados/inexistentes devuelven 404. Se añadió `sembrarNegocioReservableE2E` en `tests/e2e/soporte.ts`.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde.
- Migraciones `0012_publico_lectura.sql` y `0013_publico_permisos.sql` aplicadas a `turnoya-dev`.
- Pendientes heredados (no bloquean la Fase 10): invitación real con `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth manual, correo/Auth para CI/staging.
- Fase 10 y posteriores no iniciadas.
