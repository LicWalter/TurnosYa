# Diseño Fase 11 - Agenda del negocio en tiempo real

> Cierre de la Fase 11 sobre `turnoya-dev` (PostgreSQL 17), 21 de diciembre de 2026. Las citas siguen bajo RLS estricta: la agenda lee con el rol `authenticated` del usuario y Realtime entrega únicamente los cambios que la RLS permite ver.

## 1. Alcance

- Agenda diaria y semanal del negocio en `/agenda` (hora local de Bogotá, semana de lunes a domingo), con navegación por día/semana, fecha anterior/siguiente y botón «Hoy».
- El dueño ve todas las citas de su negocio con nombre y teléfono del cliente; el `staff` ve solo las citas asignadas a su propio miembro y nunca recibe datos del cliente.
- Actualización de estado con UI optimista (`confirmada → atendida`, `confirmada → no_asistio`, `confirmada → cancelada`), reversión si falla el servidor y rechazo servidor de transiciones inválidas o citas cerradas.
- Al marcar como atendida se propone el precio del snapshot y se permite ajustar el precio final en pesos colombianos (guardado en centavos), conforme a la decisión #10 del plan.
- Suscripción Realtime autenticada a `public.appointments` filtrada por `business_id`, con invalidación de la caché de TanStack Query para mostrar reservas nuevas sin recargar.
- Primas de animación con `motion@15.0.3` que respetan `prefers-reduced-motion`.
- Migraciones `0016_agenda_realtime.sql` (publicación Realtime + trigger de transiciones) y `0017_appointments_replica_identity.sql` (`REPLICA IDENTITY FULL`), aplicadas a `turnoya-dev`.
- Queda fuera: reportes, recordatorios y notificaciones push.

## 2. Decisiones de implementación

### Migración 0016: publicación y trigger

- `public.appointments` se agrega a la publicación `supabase_realtime` de forma idempotente: se comprueba la existencia de la publicación y de la tabla en ella dentro de un bloque `DO`. Las tablas siguen sin exponerse a `anon`; Realtime solo evalúa la RLS del usuario autenticado.
- `private.validar_cambio_estado_cita()` es una función de trigger ordinaria (no `SECURITY DEFINER`), con `SET search_path = ''` y `EXECUTE` revocado de `PUBLIC`, `anon`, `authenticated` y `app_runtime`. El trigger `appointments_validar_cambio_estado` es `BEFORE UPDATE` por fila.
- Reglas del trigger, con `ERRCODE = '23514'`:
  - Si `NEW.estado` difiere de `OLD.estado`, el estado anterior debe ser `confirmada` y el nuevo debe estar entre `atendida`, `no_asistio` o `cancelada`. Cualquier otro cambio (por ejemplo, reabrir una cita cerrada o asignar `pendiente`) lanza `transicion_cita_invalida`.
  - Repetir el mismo estado es válido (permite corregir el precio final de una cita ya atendida).
  - Con `estado = 'atendida'`, si `precio_final_centavos` es nulo, el trigger lo completa con `precio_centavos` (precio del snapshot). En cualquier otro estado, un `precio_final_centavos` no nulo lanza `precio_final_solo_atendida`.
- La regla se aplica también a escrituras directas por SQL; la prueba existente de restricciones ahora espera `23514` al reabrir una cita cancelada (el trigger se evalúa antes que la restricción de exclusión `23P01`).

### Migración 0017: identidad de réplica

- Con la identidad de réplica por defecto, el registro anterior (`old`) de un `UPDATE` en el WAL solo contiene la clave primaria, insuficiente para evaluar las políticas RLS de Realtime que usan `business_id` o `member_id`. Sin esto, un usuario podía recibir eventos de cambios de otro negocio o de otro profesional aun con filtros manipulados.
- `ALTER TABLE public.appointments REPLICA IDENTITY FULL` envía la fila anterior completa para que Realtime aplique la RLS también en `UPDATE` y `DELETE`. El filtro `business_id=eq.<id>` del cliente es una optimización, nunca un sustituto de la RLS. No se agregaron políticas nuevas: las existentes ya restringen lectura/escritura del dueño y del staff.

### Dominio, fechas y Zod

- `src/features/agenda/types.ts`: estados `confirmada | cancelada | atendida | no_asistio`, vistas `dia | semana`, `CitaAgenda` (sin PII salvo para el dueño), `RespuestaAgenda` con rango local/UTC y días, y tipos de entrada/resultado del cambio de estado.
- `src/features/agenda/estado.ts`: `esTransicionValida`, `esCitaCerrada`, etiquetas/clases de estado y `aplicarCambioOptimista` (propone el precio del snapshot o un ajuste explícito `precioFinalCop * 100`; al cerrar como cancelada o no asistió limpia el precio final).
- `src/features/agenda/schemas.ts`: `esquemaConsultaAgenda` (fecha local válida + vista) y `esquemaCambioEstadoCita` (UUID, estado de la lista, `precioFinalCop` entero 0..máximo, solo permitido para `atendida`).
- `src/features/agenda/fechas.ts`: `calcularRangoAgenda` (día local completo o semana lunes-domingo, rango semiabierto `[inicio, fin)` en UTC vía `src/lib/fechas.ts`), `inicioSemanaLocal`, formateo de fecha larga/día/rango semanal en `es-CO`, `agruparCitasPorDia` por día local de Bogotá y `horaLocalDeInstante`/`rangoHorarioCita`. Todo usa UTC-5 fijo centralizado, sin zona del navegador.

### Lectura, API y Server Action

- `src/features/agenda/repositorio.ts`: siempre recibe `db` abierta con el usuario autenticado y un `ContextoAgenda` derivado de la sesión.
  - El dueño consulta `appointments` con `INNER JOIN members` del mismo negocio y `LEFT JOIN customers` del mismo negocio para obtener nombre/teléfono del cliente.
  - El `staff` nunca consulta `customers`; filtra además por `member_id = miembroId` y devuelve `clienteNombre`/`clienteTelefono` nulos.
  - `cambiarEstadoCitaEnBd` bloquea la fila con `FOR UPDATE`, valida `esTransicionValida`, calcula el precio final (ajuste explícito, conserva el existente si repite `atendida`, o toma el snapshot) y devuelve la cita actualizada o `no_encontrada`/`transicion_invalida`.
- `src/features/agenda/queries.ts`: `consultarAgenda(usuarioId, contexto, fecha, vista)` valida el rango y ejecuta la lectura dentro de `conUsuario`.
- `GET /api/agenda/citas?fecha=&vista=`: valida Zod (`400`), exige sesión (`401`), exige negocio (`403`) y responde con `Cache-Control: no-store`.
- Server Action `cambiarEstadoCita(entrada)`: valida Zod, llama `requerirContextoNegocio`, ejecuta dentro de `conUsuario`, mapea `42501` a `sin_permiso` y `23514` a `transicion_invalida`, revalida `/agenda` y devuelve errores tipados en español sin exponer detalles internos.
- `src/app/(dashboard)/agenda/page.tsx` es un componente de servidor dentro de `Suspense`: lee `fecha`/`vista` de los parámetros (por defecto, hoy en Bogotá y vista diaria), carga la agenda inicial y la pasa a `AgendaPanel`. Conserva `data-testid="nombre-negocio"` y `data-testid="slug-negocio"` en el encabezado.

### Cliente: TanStack Query, Realtime y UI optimista

- `src/features/agenda/hooks/useAgenda.ts`:
  - `useAgenda` usa `useQuery` con clave `["agenda", fecha, vista]`, `initialData` de la carga del servidor y `staleTime` de 30 s; el cambio de fecha/vista consulta `/api/agenda/citas`.
  - `useRealtimeAgenda` obtiene la sesión del cliente de navegador, llama `supabase.realtime.setAuth(access_token)`, se suscribe a `postgres_changes` (`event: "*"`, `public.appointments`, filtro `business_id=eq.<negocioId>`) e invalida `["agenda"]` al recibir eventos y al quedar `SUBSCRIBED`. Expone `conectando | en_vivo | error`; limpia el canal al desmontar.
  - `useCambiarEstadoCita` aplica el cambio de forma optimista sobre todas las consultas `["agenda"]` guardando las instantáneas previas; en error las restaura y reinvalida; en éxito reemplaza con la cita devuelta por el servidor y reinvalida.
- `src/features/agenda/components/AgendaPanel.tsx`: controles de vista Día/Semana, anterior/siguiente/Hoy, indicador de Realtime, grupos por día, tarjetas (`TarjetaCita`), hoja inferior de detalle (`DetalleCita` con `BottomSheet`), avisos con `Alert` y bloqueo global de acciones mientras hay una mutación pendiente. El detalle se identifica por el `id` de la cita para que una transición desde otra pestaña actualice el contenido abierto.
- Acciones disponibles según estado: `confirmada` permite marcar atendida (con ajuste opcional de precio), no asistió o cancelar; una cita cerrada solo muestra su estado y el precio final si fue atendida. El personal solo ve sus citas y no puede modificar las ajenas ni por UI ni por servidor.

### Movimiento y accesibilidad

- `src/components/motion/usePreferenciaMovimiento.ts` lee `prefers-reduced-motion: reduce` con `useSyncExternalStore` (servidor: `"inicial"`; cliente: `"reducida"` o `"completa"`), sin `setState` en efectos ni errores de hidratación.
- `FadeIn`, `StaggerList`/`StaggerItem` y `BottomSheet` son los patrones reutilizables. Con `reduce`, `FadeIn`/`StaggerItem` no ejecutan animación y marcan `data-motion="reducida"`; el HTML del servidor ya es visible sin JavaScript. `globals.css` añade un bloque `@media (prefers-reduced-motion: reduce)` que reduce duración de animaciones/transiciones y desactiva `scroll-behavior` suave.
- La agenda se diseñó mobile-first a 360 px sin scroll horizontal; las acciones se presentan en hoja inferior y los objetivos táctiles cumplen el tamaño mínimo.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/agenda.test.ts` (15 pruebas): transiciones válidas e inválidas, cita cerrada, estado desconocido, vista previa optimista (precio snapshot, ajuste explícito, limpieza al cancelar/no asistir), rangos diario/semanal y cruces de mes/año en UTC-5, validación de fechas, formateo semanal, agrupación y horas locales, y esquemas Zod.

### Integración (`npm run test:db`)

- `tests/integration/agenda.test.ts` (13 pruebas):
  - La migración 0016 deja `appointments` en la publicación `supabase_realtime`; el trigger rechaza con `23514` transiciones inválidas, precios finales fuera de `atendida` y reapertura de citas cerradas, y completa el precio del snapshot al atender.
  - El dueño A ve todas las citas de su negocio en día y semana con datos del cliente; los límites del día local de Bogotá respetan UTC-5.
  - El staff A solo ve sus propias citas, nunca datos del cliente, y la RLS sigue limitando aunque el contexto se manipule; el dueño B no ve ni modifica citas del negocio A.
  - Transiciones: atender propone el snapshot, se puede ajustar el precio en COP y corregirlo repitiendo `atendida`; el staff atiende sus citas pero no las de otro profesional ni del dueño; el dueño puede cambiar las de cualquier profesional; transiciones desde citas cerradas se rechazan y no alteran la base.
  - Realtime con clientes Supabase autenticados reales: dueño A y staff A reciben el evento de la cita propia; el staff A no recibe cambios de otro profesional; el dueño B no recibe eventos ni con el filtro del negocio A ni sin filtro.
- `tests/integration/constraints.test.ts`: la expectativa de reabrir una cita cancelada se actualizó a `23514` por el trigger de transiciones.

### E2E (`npm run test:e2e`)

- `tests/e2e/agenda.spec.ts` (3 pruebas, 360×800):
  1. El dueño abre `/agenda?fecha=…&vista=dia` en un contexto; una reserva pública completada en otro navegador aparece en la agenda sin recargar (`realtime-estado` en `en_vivo`, cero navegaciones). Al pulsar «Marcar atendida» con la respuesta del servidor retenida, la UI cambia de inmediato de forma optimista y, al liberar y recargar, el estado `atendida` y el precio final persistieron. Sin scroll horizontal.
  2. Si el servidor falla (petición de Server Action abortada), la UI revierte al estado previo y muestra la alerta. En una segunda pestaña sin Realtime se cierra la cita como `no_asistio`; la primera intenta `atendida` sobre datos obsoletos y el servidor la rechaza, la UI se revierte al estado real (`no_asistio`) y la base conserva ese estado tras recargar.
  3. El staff ve solo su cita, nunca la del dueño ni el nombre/teléfono de clientes en la página o en la API; con `prefers-reduced-motion: reduce` el encabezado y las tarjetas quedan marcados `data-motion="reducida"` y no hay animaciones en ejecución; el staff puede marcar atendida su propia cita y el cambio persiste.
- `tests/e2e/soporte.ts`: añade `crearMiembroStaffE2E` e `insertarCitaE2E` para sembrar profesionales y citas controladas en la base de desarrollo y los limpia al finalizar.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (99 pruebas en 12 archivos), `npm run test:db` (103 pruebas en 10 archivos), `npm run test:e2e` (9 pruebas), `npm run build` y `npm run format:check` en verde.
- Migraciones `0016_agenda_realtime.sql` y `0017_appointments_replica_identity.sql` aplicadas a `turnoya-dev` con `npm run db:migrate`.
- Pendientes heredados (no bloquean la Fase 12): invitación real con `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth manual, correo/Auth para CI/staging.
- Fase 12 y posteriores no iniciadas al cerrar esta fase.
