# Diseño Fase 8 - Motor de disponibilidad

> Cierre de la Fase 8 sobre `turnoya-dev` (PostgreSQL 17), 20 de diciembre de 2026. Sin migraciones nuevas ni dependencias: el motor es código puro y la lectura usa el esquema de la Fase 3.

## 1. Alcance

- Función pura que calcula huecos reservables a partir de horarios semanales, bloqueos, citas no canceladas, duración del servicio, paso de la agenda, antelación mínima y límite de días.
- Capa de lectura interna que reúne esos datos bajo la sesión y RLS del negocio.
- Selección determinista de «cualquiera»: siempre devuelve un profesional concreto.
- Queda fuera: UI, endpoint público y persistencia de reservas (Fases 9 y 10).

## 2. Decisiones de implementación

### Fechas y zona horaria

- `src/lib/fechas.ts` amplía la conversión explícita UTC-5 con `esFechaLocalValida`, `fechaLocalBogota`, `diaSemanaBogota`, `sumarDiasFechaLocal`, `diferenciaDiasFechaLocal`, `horaLocalAMinutos`, `minutosAHoraLocal` y `fechaLocalHoraBogotaAUtc`. No se usa la zona del navegador ni librerías de fechas.
- Los rangos se expresan en fechas locales `YYYY-MM-DD`; los huecos de salida son instantes UTC (`Date`).
- El día de la semana sigue `EXTRACT(DOW)`: 0 domingo … 6 sábado, igual que `working_hours`.
- El rango máximo incluye hoy y hasta `maxAdvanceDays` días de calendario después de hoy. Un día fuera de ese rango devuelve `[]`.

### Motor puro (`src/features/reservas/disponibilidad.ts`)

- Entradas: `ProfesionalDisponibilidad` (estado, servicios asignados, tramos, bloqueos y citas), `ServicioReservable` (id y duración) y opciones (`ahora`, paso, antelación y máximo de días).
- Un profesional es elegible solo si está activo, es atendible y tiene el servicio asignado. El motor vuelve a comprobarlo aunque la lectura ya filtre.
- Los huecos se generan desde el inicio de cada tramo en pasos de `slotIntervalMin`; el primero se ajusta a `ahora + antelación mínima` sin salir de la grilla del tramo.
- Un hueco se descarta si el servicio no cabe antes del fin del tramo o si se cruza con un bloqueo o una cita. Los rangos son semiabiertos `[inicio, fin)`: una cita adyacente no bloquea.
- Se admiten varios tramos por día y se evitan duplicados si dos tramos se tocaran.
- `calcularHuecosProfesionalEnRango` devuelve solo días con huecos y recorta el rango al máximo permitido.
- «Cualquiera» agrupa por hora de inicio: elige al profesional con menor carga del día (minutos ocupados por sus citas dentro del día local) y, en empate, el `id` lexicográficamente menor. Nunca devuelve dos huecos a la misma hora.
- `calcularDisponibilidad` es el punto de entrada: con `miembroId` calcula ese profesional; sin él aplica «cualquiera».

### Capa de lectura (`src/features/reservas/queries.ts`)

- `obtenerDisponibilidadInterna` exige `requerirContextoNegocio` y consulta con `conUsuario` (rol `authenticated`, claims y RLS).
- Deriva el negocio de la sesión; el `business_id` nunca llega del cliente. El `staff` solo puede consultar su propia membresía.
- Lee el servicio activo del negocio, la configuración de agenda (`slot_interval_min`, `min_advance_min`, `max_advance_days`), los miembros activos y atendibles con el servicio asignado, sus tramos, bloqueos y citas no canceladas que se cruzan con el rango.
- El reloj se inyecta como parámetro (`ahora`), con `new Date()` solo como valor por defecto en la frontera de la aplicación.

### Validación (`src/features/reservas/schemas.ts`)

- Zod valida UUIDs, fechas locales, rango `desde <= hasta`, máximo de 60 días, duración positiva y opciones del motor. Los esquemas se usan en la lectura interna y se reutilizarán en la ruta pública de la Fase 9.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/fechas.test.ts`: fechas locales, día de la semana en Bogotá, suma y diferencia de días (incluido bisiesto y cambio de año), minutos ↔ `HH:MM` e instantes UTC desde fecha y hora local.
- `tests/unit/disponibilidad.test.ts`: primer y último hueco; paso de 15; duraciones 30/45/60; servicio que no cabe; dos tramos; bloqueo total/parcial; cita adyacente/solapada; hora actual y antelación; límite de 60 días y fechas pasadas; servicio no asignado; profesional inactivo o no atendible; rango recortado; carga del día; «cualquiera» por menor carga y desempate por id; ausencia de horas duplicadas; selección de un miembro concreto.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` y `npm run format:check` en verde.
- Sin migraciones nuevas: no se modificó el esquema ni RLS.
- Pendientes heredados (no bloquean la Fase 9): invitación real con `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth manual, correo/Auth para CI/staging y filtro de servicios inactivos en la futura página pública.
- Fase 9 y posteriores no iniciadas.
