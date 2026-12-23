# Diseño Fase 7 - Horarios de atención y bloqueos

> Cierre de la Fase 7 sobre `turnoya-dev` (PostgreSQL 17), 20 de diciembre de 2026. Sin migraciones nuevas: `working_hours` y `time_off` ya tenían las restricciones, claves foráneas, índices, triggers y políticas RLS necesarios desde las migraciones `0005`/`0006`.

## 1. Alcance

- El dueño configura horarios semanales por profesional en `/equipo/[memberId]/horarios`: varios tramos por día (por ejemplo mañana y tarde), con horas locales de Colombia y sin solapamientos.
- El dueño agrega bloqueos o descansos (`time_off`) con inicio, fin y motivo opcional; se capturan en hora local de Colombia y se guardan como instantes UTC.
- El `staff` solo ve sus propios horarios y bloqueos en modo de solo lectura; no puede escribir ni ver los de otro miembro.
- Queda fuera: cálculo de huecos disponibles y reserva (Fase 8).

## 2. Decisiones de implementación

### Datos, zona horaria y RLS

- **Sin migraciones nuevas:** el esquema de la Fase 3 ya incluía:
  - `working_hours` con `dia_semana` (`CHECK 0..6`), `hora_inicio`/`hora_fin` `time`, `CHECK hora_inicio < hora_fin`, FK compuesta `(member_id, business_id) → members ON DELETE CASCADE`, trigger `working_hours_actualizado_en` y la restricción de exclusión `working_hours_sin_solapamiento_excl` sobre `(member_id, dia_semana, tsrange(hora_inicio, hora_fin, '[)'))` (SQLSTATE `23P01`).
  - `time_off` con `inicio`/`fin` `timestamptz`, `CHECK inicio < fin`, `motivo`, FK compuesta a `members ON DELETE CASCADE`, índices y trigger `time_off_actualizado_en`. No existe restricción de solapamiento para `time_off`; el plan/documento no la define y no se inventó.
- **Día de la semana:** `dia_semana` sigue la convención de PostgreSQL (`EXTRACT(DOW)`): 0 = domingo, 1 = lunes, …, 6 = sábado. La interfaz presenta los días de lunes a domingo (`src/features/horarios/dias.ts`).
- **Horas locales:** `working_hours.hora_inicio`/`hora_fin` se guardan como `time` local sin zona (`America/Bogota`, UTC-5 fijo) y se normalizan de `HH:MM:SS` a `HH:MM` con `horaLocalDesdeBd`.
- **Bloqueos en UTC:** la interfaz captura `YYYY-MM-DDTHH:mm` en hora de Colombia; `src/lib/fechas.ts` convierte explícitamente con `OFFSET_BOGOTA_MINUTOS = -300` a `Date` UTC y formatea de vuelta a hora de Colombia sin usar la zona del navegador ni librerías de fechas.
- **RLS y privilegios existentes (`0006`):** `authenticated` tiene `SELECT/INSERT/UPDATE/DELETE` en ambas tablas; el dueño lee y gestiona todas las filas de su negocio (`private.is_business_owner(business_id)`); el `staff` solo lee filas propias (`private.is_member_of_user(member_id)`) y sus escrituras fallan con `42501`. `anon` y `app_runtime` no tienen privilegios.
- **Propiedad del miembro:** las operaciones de escritura del repositorio comprueban que el `memberId` exista dentro del negocio derivado de la sesión antes de insertar; el `business_id` nunca se acepta del cliente.

### Servidor y acciones

- `src/features/horarios/schemas.ts`: Zod para día 0–6, horas `HH:MM` con `horaInicio < horaFin`, detección pura de solapamientos (`seSolapanTramos`, `hayTramosSolapados`, `esquemaSemanaTramos`, `esquemaTramosDia`), fechas locales válidas, rango de bloqueo (`fin > inicio`) y motivo opcional de hasta 120 caracteres (vacío se guarda como `null`).
- `src/features/horarios/repositorio.ts`: Drizzle sobre `working_hours` y `time_off` filtrando siempre por `businessId` y `memberId`; devuelve tramos normalizados a `HH:MM` y bloqueos como `Date` UTC.
- `src/features/horarios/queries.ts`: `obtenerResumenHorarios(miembroId)` usa `requerirContextoNegocio()` y `conUsuario` (RLS activa); el `staff` solo obtiene su propio resumen y el dueño el de cualquier miembro de su negocio; si el miembro no existe o no es visible devuelve `null` (la página responde `notFound()`).
- `src/features/horarios/actions.ts` (`"use server"`): `crearTramo`, `eliminarTramo`, `crearBloqueo` y `eliminarBloqueo` validan con Zod, exigen rol `owner` en servidor, ejecutan con `conUsuario`, traducen `23P01` a un mensaje de solapamiento, `42501` a permiso y `23514`/`22007` a rango inválido, y revalidan `/equipo/[memberId]/horarios`.
- Sin `SUPABASE_SERVICE_ROLE_KEY`, sin `service_role` y sin acceso directo de `anon`: todo el CRUD pasa por las políticas RLS del usuario autenticado.

### Interfaz

- `src/app/(dashboard)/equipo/[memberId]/horarios/page.tsx` es un Server Component con `<Suspense>` y `params: Promise<{ memberId: string }>`; valida el UUID con `esquemaMiembroId` y llama a `notFound()` si es inválido o inaccesible.
- `GestionHorarios` (`"use client"`): lista los siete días con sus tramos, permite agregar tramos en hojas inferiores (`Sheet`) y eliminar tramos y bloqueos con confirmación implícita por acción; muestra alertas inline (`Alert`) de éxito o error. No se agregaron `sonner`, `dialog`, `select` ni otras librerías; se reutilizan `sheet`, `alert`, `card`, `button`, `input` y `label`, con checkbox/inputs nativos.
- `TramoFormulario` y `BloqueoFormulario` usan React Hook Form + `zodResolver`; los bloqueos usan `input type="datetime-local"` y motivo opcional. Controles táctiles de al menos 44 px y diseño móvil-first sin scroll horizontal a 360 px.
- `GestionEquipo` y `VistaEquipoStaff` enlazan a `/equipo/[memberId]/horarios`; el `staff` ve la vista en solo lectura sin botones de alta ni eliminación.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/fechas.test.ts`: validación de horas y fechas locales (incluye bisiestos), conversión Bogotá ↔ UTC con cambios de día/mes/año, normalización `HH:MM:SS → HH:MM` y formateo de rangos.
- `tests/unit/horarios.test.ts`: días 0–6 y orden lunes–domingo; `horaInicio < horaFin`; formato de horas; detección de solapamientos (adyacentes permitidos, días distintos permitidos); listas semanales/por día; UUID de eliminación; bloqueos con rango válido, motivo normalizado y límite de 120 caracteres.

### Integración (`npm run test:db`)

- `tests/integration/horarios.test.ts`: el dueño crea varios tramos el mismo día y en días distintos, los lee normalizados y los elimina; el solapamiento se rechaza con `23P01`; checks de día/horas/rango rechazan con `23514`; los tramos quedan en `time` local y los bloqueos en `timestamptz` UTC; el `staff` solo lee filas propias y sus inserciones/eliminaciones fallan por RLS; el dueño de B no ve ni modifica filas de A (incluido `INSERT` directo rechazado con `42501`); `anon` no accede a las tablas.

### E2E (`npm run test:e2e`)

- `tests/e2e/horarios.spec.ts`: a 360×800 el dueño abre sus horarios desde `/equipo`, agrega dos tramos al lunes (`09:00–12:00` y `14:00–17:30`), intenta un tercero solapado y el servidor lo rechaza mostrando el aviso, agrega un bloqueo (`10/05/2030 09:00–11:30`, «Almuerzo»), verifica que se muestra en hora local, recarga y confirma persistencia, elimina el bloqueo y verifica que no reaparece; sin scroll horizontal.
- `tests/e2e/equipo.spec.ts` amplía el flujo de staff: abre sus horarios en solo lectura sin botones de alta/eliminación y sin scroll horizontal.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde.
- Las pruebas de integración y E2E limpian los datos creados en `turnoya-dev`.
- Pendientes heredados (no bloquean la Fase 8): `SUPABASE_SERVICE_ROLE_KEY`, plantilla de correo y `Redirect URLs` para invitación real; Google OAuth manual; configuración de correo/Auth para CI/staging; filtro de servicios inactivos en página/funciones públicas (Fases 9/10).
- Fase 8 y posteriores no iniciadas; requieren confirmación expresa.
