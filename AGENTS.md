# AGENTS.md — Reglas del proyecto TurnoYa

SaaS de turnos y recordatorios para negocios pequeños de servicios. Mercado inicial: **Colombia**. Este archivo aplica a todo el repositorio. Leer también `PLAN-IMPLEMENTACION.md` y el documento «Plan de desarrollo TurnoYa».

## 1. Estado y principio general

- El proyecto se construye por fases según `PLAN-IMPLEMENTACION.md`; no adelantar fases ni instalar dependencias de fases futuras.
- El documento `.docx` es la fuente de producto y no se modifica.
- Ante ambigüedad: no inventar librerías, versiones, APIs ni reglas de negocio. Si algo no está definido, detenerse y dejarlo documentado.
- Las versiones se fijan en `package.json` y el lockfile. No usar `@latest` después del scaffold inicial ni actualizar versiones sin pedirlo.

## 2. Stack

- **Framework:** Next.js (App Router) + TypeScript, `src/`.
- **UI:** Tailwind CSS + shadcn/ui; mobile-first desde 360 px.
- **Animación:** `motion` (Motion / Framer Motion), respetando `prefers-reduced-motion`.
- **Estado de servidor:** TanStack Query. **Estado local:** Zustand solo si es imprescindible.
- **Formularios:** React Hook Form + Zod (esquemas compartidos donde aplique).
- **Datos:** Supabase Postgres + Drizzle ORM + `postgres`. Migraciones únicamente en `supabase/migrations/`.
- **Auth, Realtime, Storage:** Supabase.
- **Correo:** Resend. **WhatsApp:** WhatsApp Cloud API (Meta).
- **Tareas programadas:** Supabase `pg_cron` + `pg_net` llamando a la ruta protegida de la app.
- **PWA:** service worker propio (`public/sw.js`), sin Serwist. **Push:** `web-push@4.0.0`. **Observabilidad:** `@sentry/nextjs@11.29.0` y `posthog-js@1.467.7`.
- **Calidad:** Vitest, Playwright, ESLint, Prettier.
- **Prohibido agregar sin aprobación:** librerías de fechas, gráficos, Redis, SDK de pagos, paquetes de Serwist o cualquier otra no listada. Si se necesita, proponerla con justificación y esperar decisión.

## 3. Reglas del MVP

- País: Colombia. Moneda `COP`. Teléfonos normalizados a E.164 con `+57`. Zona horaria `America/Bogota` (UTC-5). El esquema conserva `zona_horaria` y `moneda` por negocio, pero el MVP solo acepta esos valores.
- La cita nace **confirmada**. El estado `pendiente` no se usa. Estados válidos: `confirmada`, `cancelada`, `atendida`, `no_asistio`.
- El correo del cliente es opcional. En plan Gratis los recordatorios son solo por correo y solo si el cliente lo dejó.
- «Cualquiera» se resuelve asignando siempre un `member_id` concreto.
- Límites de plan: Gratis 1 profesional, 30 citas/mes, correo; Básico 2 profesionales, citas ilimitadas, WhatsApp; Pro hasta 8 profesionales, reportes completos, marca personalizada. Profesional = miembro activo con `es_atendible = true`. Los límites se validan siempre en servidor con `obtenerDerechos(businessId)`; nunca confiar en el cliente.
- Planes y pasarela: Wompi es la única pasarela (decisión del 22 de diciembre de 2026). Stripe no se implementa en el MVP.

## 4. Arquitectura y datos

- Monolito modular. Lógica de negocio en `src/features/<modulo>/` (`actions.ts`, `queries.ts`, `schemas.ts`, `components/`, `hooks/`). Componentes reutilizables en `src/components/`; configuración en `src/config/`; utilidades e integraciones en `src/lib/`.
- Rutas: públicas `/[slug]` y `/[slug]/reservar`; auth `/login`, `/registro`; onboarding `/onboarding`; panel `/agenda`, `/clientes`, `/servicios`, `/equipo`, `/reportes`, `/ajustes`; API bajo `/api/`. Los slugs reservados viven en una sola lista y se validan al crear o cambiar el slug.
- **Nada de lógica de negocio en componentes cliente.** Las páginas protegidas verifican sesión y permiso en servidor; el middleware/proxy solo refresca sesión y redirige lo básico.
- **Multi-tenancy:** toda tabla de negocio tiene `business_id` (excepto `businesses`, que es la raíz) y RLS activa. No crear tablas de negocio sin `business_id`, políticas RLS y pruebas de aislamiento. `webhook_events` es global.
- **RLS estricta:** las consultas de la app se ejecutan dentro de los helpers de `src/lib/db/tenant.ts` con el rol de runtime sin `BYPASSRLS` y los claims del usuario. Está prohibido usar el rol de migración, el rol `postgres` o `service_role` para consultas normales del panel o de la página pública.
- **RLS de dominio (Fase 3):** el dueño gestiona su negocio; el `staff` solo ve y actualiza sus propias asignaciones, horarios, bloqueos y citas mediante `private.is_member_of_user(uuid)` (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` solo `authenticated`). Clientes, recordatorios y tokens quedan solo para el dueño. `webhook_events` es global, con RLS activa sin políticas ni privilegios para los roles de la app. Detalle en `docs/FASE-3-DISEÑO.md`.
- **Sesión y onboarding (Fase 4):** `src/proxy.ts` es el proxy de Next.js 16 (equivalente a middleware) y solo refresca la sesión y redirige lo básico; cada página y Server Action protegida valida con `getUser()` y `requerirContextoNegocio`. El alta inicial usa la RPC `public.crear_negocio_inicial(text, text)` (migraciones `0007` y `0008`, con advisory lock por usuario) dentro de `conUsuario`; nunca se envía `business_id` ni rol desde el cliente. Los slugs reservados viven solo en `src/config/slugs.ts` y se validan con `esquemaNegocio` antes de la RPC. Detalle en `docs/FASE-4-DISEÑO.md`.
- **Servicios (Fase 5):** el dueño crea, edita y activa/desactiva servicios en `src/features/servicios/*` con Zod, `requerirContextoNegocio` y `conUsuario`; el `staff` solo lee el catálogo y la RLS ya restringe las escrituras al dueño. Los servicios no se borran, se desactivan. La UI captura precio entero en COP y lo guarda en `precio_centavos` (`* 100`), sin floats. Los avisos usan `Alert` inline; no se agregó `sonner` ni otra librería. Detalle en `docs/FASE-5-DISEÑO.md`.
- **Equipo e invitaciones (Fase 6):** el dueño gestiona miembros en `src/features/equipo/*` (nombre, `activo`, `es_atendible` y servicios asignados) e invita por correo; el dueño no se desactiva a sí mismo y los miembros aceptados no se borran, se desactivan. `staff` solo ve su perfil en `/equipo` (solo lectura). Profesional = miembro con `user_id`, `estado_invitacion = 'aceptada'`, `activo` y `es_atendible`: solo esos ocupan el límite del plan (`src/features/suscripcion/derechos.ts` y `private.limite_profesionales_plan(text)`: Gratis 1, Básico 2, Pro 8), revalidado en servidor bajo el advisory lock `equipo:<business_id>`. Las invitaciones son filas de `members` con `correo` normalizado, `user_id NULL`, `activo = false`, `estado_invitacion = 'pendiente'`; se aceptan con las RPC `public.listar_invitaciones_pendientes()` y `public.aceptar_invitacion(uuid)` (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` solo `authenticated`). Cada cuenta puede tener una sola membresía activa (`ya_tiene_negocio`). `SUPABASE_SERVICE_ROLE_KEY` solo se usa en `src/lib/supabase/admin.ts` (servidor) para `inviteUserByEmail`; `INVITACIONES_MODO_PRUEBA=true` registra la invitación sin llamar a Auth ni enviar correos reales. `/auth/confirm` valida `token_hash`/`code` y `/aceptar-invitacion` acepta además el enlace con tokens en el fragmento. Detalle en `docs/FASE-6-DISEÑO.md`.
- **Horarios y bloqueos (Fase 7):** el dueño configura tramos semanales por profesional y bloqueos en `/equipo/[memberId]/horarios` con `src/features/horarios/*`, Zod, `requerirContextoNegocio` y `conUsuario`; el `staff` solo lee sus propios horarios y bloqueos (sin escritura). `working_hours` guarda día 0–6 (`EXTRACT(DOW)`: 0 domingo…6 sábado) y horas locales `time` (`America/Bogota`, UTC-5) con la exclusión `working_hours_sin_solapamiento_excl` (`23P01`); `time_off` guarda `inicio`/`fin` como instantes UTC `timestamptz` y no tiene restricción de solapamiento porque el plan no la define. La conversión explícita UTC-5 vive en `src/lib/fechas.ts` (sin librerías de fechas ni zona del navegador). No se requirieron migraciones nuevas. Detalle en `docs/FASE-7-DISEÑO.md`.
- **Disponibilidad (Fase 8):** `src/features/reservas/disponibilidad.ts` es un motor puro que combina horarios, bloqueos, citas no canceladas, duración, paso, antelación y límite de días; los rangos son semiabiertos `[inicio, fin)` y «cualquiera» elige siempre un profesional concreto por menor carga del día y desempate por `id`. `src/features/reservas/queries.ts` reúne los datos bajo `requerirContextoNegocio` + `conUsuario` y el `staff` solo consulta su propia membresía. Las fechas locales y la conversión UTC-5 se centralizan en `src/lib/fechas.ts`; el reloj se inyecta en pruebas. Sin migraciones ni dependencias nuevas. Detalle en `docs/FASE-8-DISEÑO.md`.
- **Página pública (Fase 9):** `src/app/(publico)/[slug]/page.tsx` y `/[slug]/reservar/page.tsx` exponen lectura pública y wizard (servicio → profesional → día → hora → resumen) sin crear aún la cita; componentes en `src/features/reservas/components/ReservaWizard.tsx` y hook `useDisponibilidad` con `@tanstack/react-query@5.108.9`. La API `/api/publico/[slug]` y `/api/publico/[slug]/disponibilidad` usa `conAnonimo` y solo las RPC `SECURITY DEFINER` `public.negocio_publico(text)` y `public.disponibilidad_publica(text, uuid, uuid, date, date)` (`search_path = ''`, `EXECUTE` solo `anon`); las tablas siguen cerradas a `anon` (migraciones `0012` y `0013` otorgan `USAGE` del esquema `public` a `anon`). El slug se valida con la lista única `src/config/slugs.ts`; las respuestas no incluyen PII de clientes. Detalle en `docs/FASE-9-DISEÑO.md`.
- **Reserva pública y confirmación (Fase 10):** `POST /api/publico/[slug]/reservas` valida con Zod y llama por `conAnonimo` a la RPC transaccional `public.crear_reserva_publica(...)` (migración `0015_reserva_publica.sql`), que aplica consentimiento, teléfono `+57`, horario/bloqueos, cupo Gratis 30 citas no canceladas del mes local de Bogotá, idempotencia por `idempotency_key`, advisory lock por negocio, asignación concreta de «cualquiera» por carga y captura de `23P01` sobre `appointments_sin_solapamiento_excl`. El límite de intentos es 10 por ventana fija de 15 minutos por negocio + clave SHA-256(slug+IP) de 64 hex (tabla `rate_limits` de `0014_rate_limits.sql`, RLS de solo lectura del dueño); el intento 11 devuelve `429` con `Retry-After`. La confirmación `/[slug]/confirmacion/[token]` y el `.ics` (`/api/citas/[token]/calendario`, generado con código propio en `src/features/reservas/calendario.ts`) usan el token aleatorio de 64 hex cuyo SHA-256 vive en `appointment_tokens`; solo `anon` ejecuta `crear_reserva_publica` y `cita_publica_por_token` (`SECURITY DEFINER`, `search_path = ''`) y ninguna respuesta expone PII del cliente. El wizard usa React Hook Form + Zod, consentimiento obligatorio e idempotencia en reintentos. Detalle en `docs/FASE-10-DISEÑO.md`.
- **Agenda en tiempo real (Fase 11):** `/agenda` (servidor + `src/features/agenda/components/AgendaPanel.tsx`) muestra vista día/semana en hora local de Bogotá con navegación de fechas; el dueño ve todas las citas de su negocio con contacto del cliente y el `staff` solo las asignadas a su miembro y nunca consulta `customers`. La lectura usa `conUsuario` (`src/features/agenda/{repositorio,queries}.ts`) y `GET /api/agenda/citas?fecha=&vista=`; el cambio de estado pasa por la Server Action `cambiarEstadoCita` (Zod, `requerirContextoNegocio`, `FOR UPDATE`, `esTransicionValida`) con actualización optimista y reversión en `useCambiarEstadoCita`. Reglas: `confirmada → atendida | no_asistio | cancelada`, cita cerrada inmutable; al atender se propone el precio del snapshot y se puede ajustar `precio_final_centavos` en COP (solo en `atendida`). El trigger `appointments_validar_cambio_estado` (`0016_agenda_realtime.sql`, función `private.validar_cambio_estado_cita()`, `23514`) repite la regla en la base y `0017_appointments_replica_identity.sql` fija `REPLICA IDENTITY FULL` para que Realtime aplique la RLS sobre la fila anterior; `appointments` está en `supabase_realtime` y `useRealtimeAgenda` se suscribe autenticado con filtro `business_id`. Animaciones con `motion@15.0.3` en `src/components/motion/` y `usePreferenciaMovimiento` (`useSyncExternalStore`) respetan `prefers-reduced-motion` (`data-motion="reducida"` y override en `globals.css`). Detalle en `docs/FASE-11-DISEÑO.md`.
- **Clientes e historial (Fase 12):** el dueño lista y busca clientes en `/clientes` (GET `q` por nombre o teléfono) y ve detalle, consentimientos, notas privadas e historial en `/clientes/[id]` con `src/features/clientes/*`; solo el dueño accede (el `staff` redirige a `/agenda` en servidor y `guardarNotasCliente` devuelve `sin_permiso`; un id inválido o ajeno responde `404`). La búsqueda pura (`construirCriterioBusquedaClientes`) escapa comodines `LIKE`, normaliza teléfonos completos a `+57` E.164 y busca dígitos parciales desde 3; las notas se validan con Zod (máx. 2000, vacío → `null`) y se guardan con `FOR UPDATE` bajo `conUsuario` y RLS del dueño. El historial usa el snapshot de la cita, ordena por `inicio DESC`, muestra precio final solo en `atendida` y horas locales de Bogotá. `crear_reserva_publica` ya crea o reutiliza el cliente por `(business_id, telefono)`; no hubo migraciones nuevas. `Textarea` se agregó en `src/components/ui/textarea.tsx`. Detalle en `docs/FASE-12-DISEÑO.md`.
- **Recordatorios por correo y pg_cron (Fase 13):** migración `0018_recordatorios.sql` aplicada a `turnoya-dev`: `public.crear_reserva_publica` (misma firma, `EXECUTE` solo `anon`) crea en una cita nueva y solo si el cliente tiene correo `confirmacion` al instante de reservar, `24h` en `inicio - 24 h` si faltan ≥24 h y `2h` en `inicio - 2 h` si faltan ≥2 h; sin correo no crea filas y la idempotencia no duplica. El trigger `appointments_cancelar_recordatorios` (`private.cancelar_recordatorios_al_cerrar_cita()`, `SECURITY DEFINER`) anula pendientes (`programado`/`procesando`/`fallido` → `cancelado`) cuando la cita deja de estar `confirmada`. La cola se procesa con el rol interno `recordatorios_worker` (`NOLOGIN NOINHERIT NOBYPASSRLS`, `SET TRUE` desde `app_runtime`, sin privilegios de tabla; `conRecordatorios` en `src/lib/db/tenant.ts`), que solo ejecuta `public.reclamar_recordatorios` (`FOR UPDATE SKIP LOCKED`, cierra `procesando` estancado sin reenviar) y `public.marcar_recordatorio_{enviado,fallido,omitido}` (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` revocado de `PUBLIC`, `anon`, `authenticated` y `app_runtime`). `src/features/recordatorios/{schemas,programar,canales,procesar}.ts` validan con Zod, planifican con reloj inyectable, arman correos en español con hora de Bogotá y aplican máximo 4 intentos con esperas de 5/15/60 min; los fallos no bloquean el lote. `src/lib/email.ts` usa Resend por `fetch` sin SDK; `CORREOS_MODO_PRUEBA=true` no hace red y en modo real faltante devuelve `correo_no_configurado`; los errores son códigos sin PII. `POST /api/cron/recordatorios` (solo `POST`, `Cache-Control: no-store`; sin exportar `runtime`/`dynamic` por `cacheComponents`) exige `Authorization: Bearer <CRON_SECRET>` con comparación de tiempo constante (`401` sin secreto/incorrecto, `503` sin configurar) y responde solo contadores. `private.disparar_recordatorios()` lee `turnoya_app_url` y `turnoya_cron_secret` de Supabase Vault y llama por `net.http_post` a la ruta; el job idempotente `turnoya-recordatorios` corre cada 5 minutos (`*/5 * * * *`). Los secretos no están en migraciones; el envío real en staging queda pendiente de credenciales y URL pública. Detalle en `docs/FASE-13-DISEÑO.md`.
- **WhatsApp y webhook (Fase 14):** migración `0019_whatsapp.sql`. En Básico/Pro con `autoriza_whatsapp` la reserva programa solo WhatsApp; en los demás casos, correo si existe. El correo de respaldo se crea con `public.programar_correo_respaldo` únicamente cuando WhatsApp se omite o falla de forma definitiva. `src/lib/whatsapp.ts` usa `fetch` sin SDK (`WHATSAPP_ENABLED`, `WHATSAPP_MODO_PRUEBA`). `/api/webhooks/whatsapp` verifica `X-Hub-Signature-256` sobre el cuerpo crudo y llama con `conWebhooks` (rol `webhooks_worker`, sin privilegios de tabla) a `public.procesar_evento_whatsapp`, idempotente por `message.id`: «Confirmar» solo registra `respuesta_cliente`/`respondido_en` y «Cancelar» libera el horario. No se guardan teléfonos ni tokens en claro. Plantillas en `docs/PLANTILLAS-WHATSAPP.md`; detalle en `docs/FASE-14-DISEÑO.md`.
- **Gestión por enlace (Fase 15):** migración `0020_gestion_cita.sql`. `/[slug]/cita/[token]` y `POST /api/publico/[slug]/gestion` usan solo `cita_gestion_por_token`, `cancelar_cita_publica` y `reprogramar_cita_publica` (`EXECUTE` solo `anon`). El límite de intentos usa el ámbito `gestion` de `construirClaveLimite`. Los avisos llevan un token nuevo registrado con `registrar_token_gestion`, que reemplaza a `registrar_token_whatsapp`. `notifications` guarda los avisos al dueño (visibles en `/agenda`) y es la cola de correo que procesa `src/features/notificaciones/procesar.ts` desde el mismo cron. Detalle en `docs/FASE-15-DISEÑO.md`.
- **Planes (Fase 18):** migración `0021_plan_efectivo.sql`. Los límites dependen del plan efectivo, no de `subscriptions.plan`: `calcularPlanEfectivo` (`src/features/suscripcion/derechos.ts`) y `private.plan_efectivo` aplican la misma regla y se cambian juntas (hay prueba de paridad). `/ajustes` y `/ajustes/plan` son solo del dueño; el color de marca exige Pro al guardar y al publicarse. Al bajar de plan no se borra ni desactiva nada. Detalle en `docs/FASE-18-DISEÑO.md`.
- **Reportes (Fase 20):** `/reportes` exige dueño y `reportesCompletos` en servidor (`src/features/reportes/queries.ts`). `agregarReporte` es pura: solo suman las `atendida` con precio final y la inasistencia excluye canceladas. Gráficos propios en `src/components/charts/`, sin librería. Detalle en `docs/FASE-20-DISEÑO.md`.
- **Marketing y guía (Fase 21):** landing y `/precios` en `src/app/(marketing)/`; precios previstos en `src/config/precios.ts` (no son tarifa definitiva). La guía de `/agenda` (`src/features/activacion/`) se calcula en cada carga y no guarda estado. Detalle en `docs/FASE-21-DISEÑO.md`.
- **Datos personales y borrado (Fase 22):** migración `0022_datos_personales.sql`. `consents` registra autorizaciones con versión; `VERSION_POLITICA` (`src/config/legal.ts`) y `private.version_politica()` se cambian juntas. `anonimizar_cliente` conserva las citas. Un negocio con `eliminar_despues_de` queda cerrado y el panel redirige a `/cuenta`; `private.purgar_negocios_eliminados()` borra a los 30 días. Una tabla nueva con `business_id` debe añadirse a esa purga o borrarse en cascada. Detalle en `docs/FASE-22-DISEÑO.md`.
- **Pagos con Wompi (Fase 19):** migración `0023_pagos.sql`, adaptador `src/lib/pagos.ts` y `src/features/suscripcion/pagos/`, por HTTP y sin SDK. Las RPC de cobro solo las ejecuta `pagos_worker` (`conPagos`); nunca se conceden a `authenticated`. `subscription_payments` se escribe antes de llamar a Wompi y los reintentos reutilizan la referencia. El webhook `/api/webhooks/pagos` es solo un aviso: el estado se consulta en la API. Renovaciones, gracia y vencimientos corren en el cron de recordatorios. `PAGOS_ENABLED`, `PAGOS_MODO_PRUEBA` y `WOMPI_*` en `.env.example`. Detalle en `docs/FASE-19-DISEÑO.md`.
- **PWA y agenda sin conexión (Fase 16):** `public/sw.js` guarda solo `/offline` y sus archivos estáticos; nunca añadir páginas del panel, RSC ni API. La agenda de hoy vive en `localStorage` por usuario (`src/lib/offline/agendaCache.ts`). Todo cierre de sesión usa `FormularioCerrarSesion`, que la borra. Se prueba con `npm run build` y `npm run test:pwa`. Detalle en `docs/FASE-16-DISEÑO.md`.
- **Push del dueño (Fase 17):** migración `0024_push.sql`, adaptador `src/lib/push.ts` y cola en `src/features/notificaciones/push.ts`, procesada por el cron con `conRecordatorios`. Las tablas `push_*` solo se usan por RPC. No quitar `esEndpointPushValido` (evita que el servidor llame a direcciones arbitrarias) ni poner datos del cliente en el aviso. `limpiarDispositivo` anula la suscripción al cerrar sesión. Variables `VAPID_*` y `PUSH_MODO_PRUEBA`. Detalle en `docs/FASE-17-DISEÑO.md`.
- **Observabilidad (Fase 23):** Sentry y PostHog no se cargan sin `NEXT_PUBLIC_SENTRY_DSN` y `POSTHOG_KEY`. Un `catch` que oculte un fallo interno del servidor debe llamar a `registrarFallo(codigo, error)`. Todo evento pasa por `limpiarEvento` o `filtrarEvento`, que son listas cerradas: no añadir campos con datos personales. PostHog solo funciona en el panel y si el dueño aceptó. Detalle en `docs/FASE-23-DISEÑO.md`.
- **Helpers de runtime:** `conUsuario` y `conAnonimo` usan `sql.begin()`, `set_config` parametrizado y `SET LOCAL ROLE`; `conRecordatorios` usa `SET LOCAL ROLE recordatorios_worker` sin claims y solo para la cola del cron. No los reemplaces por filtros de aplicación. Con `postgres@4.3.0`, `tx` no expone `options` y Drizzle lo necesita: `dbDeTransaccion` adjunta `sql.options` al cliente de la transacción. No retires ese ajuste sin actualizar `postgres` y volver a pasar `npm run test:db`.
- `SUPABASE_SERVICE_ROLE_KEY` solo puede usarse en código de servidor para administración de Auth (invitaciones) o tareas expresamente justificadas; nunca en componentes cliente ni para saltarse RLS en CRUD.
- Las tablas no se exponen a `anon`. Las lecturas y escrituras públicas (negocio público, disponibilidad, crear/cancelar/reprogramar cita) se hacen con funciones SQL `SECURITY DEFINER` con `search_path` fijado, permisos mínimos y `EXECUTE` otorgado solo al rol necesario.
- Las funciones públicas son transaccionales: validan negocio, servicio, profesional, horario, cupo del plan, consentimiento y limite de intentos; asignan profesional; insertan/actualizan y devuelven solo lo necesario. No deben filtrar PII ni IDs internos innecesarios.
- **Nunca** confiar en un `business_id`, `member_id`, precio o rol enviado por el cliente. Derivarlos de la sesión y de la base de datos.
- **Concurrencia:** la protección contra dobles reservas es la restricción de exclusión de Postgres sobre `(member_id, tstzrange(inicio, fin))` para citas no canceladas. Capturar la violación y responder conflicto o probar el siguiente profesional elegible. No reemplazar esto por una comprobación previa en aplicación.
- **Fechas:** `timestamptz` en UTC para citas y bloqueos; `time` + día de semana para horarios. Convertir en `src/lib/fechas.ts`; no usar la zona del navegador ni `new Date()` sin control en reglas de negocio. Inyectar reloj en pruebas.
- **Dinero:** enteros en unidad mínima de la moneda (`*_centavos`); nunca floats. El snapshot de servicio/precio/duración de la cita no se modifica si luego cambia el servicio.
- **Borrado:** servicios y miembros se desactivan; no se borran si tienen historial. Clientes solo se eliminan/anonymizan según la política de datos.
- **Migraciones:** generar con Drizzle Kit en `supabase/migrations/`; cambios de RLS, funciones, extensiones, restricciones de exclusión y `pg_cron` van en migraciones SQL personalizadas. Nunca editar una migración ya aplicada; crear otra. No usar `db:push` contra bases compartidas.
- **Webhooks:** verificar firma, guardar el evento en `webhook_events` y hacer el procesamiento idempotente. Responder rápido según requiera el proveedor.
- **Recordatorios:** procesar con bloqueo atómico (`FOR UPDATE SKIP LOCKED`), unicidad por cita/tipo/canal y reintentos con backoff (máx. 4 intentos; 5/15/60 min). No enviar dos veces el mismo mensaje. Cancelar pendientes al cancelar la cita. La cola usa solo `conRecordatorios` y funciones `SECURITY DEFINER` acotadas (`recordatorios_worker` no tiene privilegios de tabla).
- **Integraciones:** adaptadores en `src/lib/` con modo de prueba; en tests y desarrollo normal no se envían correos, WhatsApp ni push reales. Las banderas (`WHATSAPP_ENABLED`, etc.) se leen en servidor.
- **Realtime:** suscripciones solo en el panel autenticado y con RLS. La disponibilidad pública se actualiza por refetch; no publicar citas ni PII en canales anónimos.
- **PWA:** no cachear páginas privadas, RSC autenticado ni respuestas de API en cachés compartidas. La copia offline de agenda se guarda por usuario y se borra al cerrar sesión.

## 5. Convenciones de código

- Idioma del producto y de los textos: español (`es-CO`). Nombres de dominio, tipos, funciones y componentes en español; palabras reservadas de Next.js/React en inglés (`page.tsx`, `layout.tsx`, `use...`).
- Tablas en inglés y plural según el documento (`businesses`, `members`, `services`, `appointments`, `reminders`, `subscriptions`); columnas en `snake_case` español (`business_id`, `creado_en`, `precio_final_centavos`). En TypeScript, `camelCase` para variables/funciones y `PascalCase` para tipos/componentes.
- Rutas y archivos en `kebab-case`; componentes en `PascalCase.tsx`.
- Importaciones con alias `@/`. Evitar imports relativos que suban varios niveles.
- Server Actions y Route Handlers: validar entrada con Zod, comprobar sesión/rol/negocio, devolver errores tipados y no filtrar mensajes internos. No usar `any`.
- Componentes de servidor por defecto; `"use client"` solo donde haga falta. Mantener los componentes de servidor libres de secretos.
- UI móvil: objetivos táctiles ≥44 px, `inputmode` correcto (`tel`, `email`, `numeric`), etiquetas visibles, foco visible, contraste AA, hojas inferiores para acciones en móvil, navegación inferior en el panel (Agenda, Clientes, Servicios, Más) y sidebar desde `lg`. Cero scroll horizontal a 360 px.
- Animaciones solo con `motion` y patrones reutilizables; siempre respetar `prefers-reduced-motion`. Evitar animar propiedades de layout costosas en listas largas.
- Copias de UI claras y sin jerga técnica; mensajes de error que digan qué hacer.
- No dejar `console.log` con datos personales. No registrar tokens, secretos, teléfonos completos ni correos en logs.

## 6. Pruebas

- `tests/unit/`: funciones puras (fechas, disponibilidad, agregaciones, validaciones, reglas de plan). Sin red ni base de datos.
- `tests/integration/`: base de datos real de desarrollo, RLS, restricciones, RPC, cola de recordatorios, webhooks simulados. Usar `npm run test:db`.
- `tests/e2e/`: Playwright, viewport móvil por defecto (360×800). Flujos críticos: registro/onboarding, reserva pública, agenda, cancelación/reprogramación. Usar `npm run test:e2e`.
- Cada tabla nueva o política RLS nueva requiere prueba de aislamiento entre dos negocios. Cada cambio en reservas requiere prueba de concurrencia. Cada regla de negocio requiere al menos una prueba unitaria o de integración.
- Base de datos de pruebas: nunca usar producción. Los tests de integración pueden limpiar datos solo en la base de desarrollo identificada explícitamente.
- E2E con Auth: como la confirmación de correo está activa y el SMTP integrado de Supabase limita envíos, `tests/e2e/soporte.ts` siembra usuarios de Auth por SQL en la base de DESARROLLO usando `MIGRATION_DATABASE_URL`, confirma correos por SQL cuando el caso lo pide y limpia solo lo creado por la prueba. No usar correos reales; la prueba de envío real de confirmación queda pendiente de definir la configuración de staging/CI.
- No usar servicios externos reales en tests: adaptadores falsos para Resend, WhatsApp, pagos y push.

## 7. Comandos

Gestor de paquetes único: **npm** (no mezclar con pnpm/yarn). Los scripts se crean en la Fase 1 y se amplían en Fase 2; si un script no existe todavía, no fingir que funciona.

| Comando | Cuándo usarlo | Requisitos |
|---|---|---|
| `npm run dev` | Desarrollo local | La página base de Fase 1 funciona sin credenciales. Los módulos de datos requerirán `.env.local` y la base migrada. |
| `npm run build` | Antes de cerrar una fase o PR | Variables necesarias para build |
| `npm run start` | Probar build de producción (PWA, Lighthouse) | `npm run build` previo |
| `npm run lint` | Siempre antes de cerrar | — |
| `npm run typecheck` | Siempre antes de cerrar | — |
| `npm run test` | Pruebas unitarias (rápidas, sin red) | — |
| `npm run test:watch` | Desarrollo de unitarias | — |
| `npm run test:db` | Cambios de esquema, RLS, RPC, recordatorios | Base de desarrollo y variables de test |
| `npm run test:e2e` | Cambios de flujos o antes de PR importante | Base migrada, Playwright y app arrancable |
| `npm run test:pwa` | Cambios en service worker, `/offline` o cierre de sesión | `npm run build` previo y base migrada |
| `npm run format` / `npm run format:check` | Formatear / verificar formato | — |
| `npm run db:generate` | Generar migración tras cambiar el esquema Drizzle | Variables de migración |
| `npm run db:migrate` | Aplicar migraciones pendientes a una base de desarrollo | `MIGRATION_DATABASE_URL` |
| `npm run db:studio` | Inspeccionar datos en desarrollo | Variables de base de datos |

- Cierre mínimo de una fase: `npm run lint`, `npm run typecheck`, `npm run test` y `npm run build`; añadir `npm run test:db` si tocó base de datos y `npm run test:e2e` si tocó un flujo de usuario.
- Las pruebas E2E deben poder ejecutarse contra un servidor local levantado por Playwright y datos de prueba sembrados; no dependen de producción.

## 8. Entorno y secretos

- Variables públicas solo con prefijo `NEXT_PUBLIC_` y sin secretos. El resto vive en `.env.local` (no versionado) y en Vercel/Supabase.
- `.env.example` se mantiene actualizado con nombres y valores de ejemplo vacíos. Nombres base: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (runtime restringido), `MIGRATION_DATABASE_URL`, `APP_URL`, `GOOGLE_AUTH_ENABLED` (bandera de servidor; `true` solo con Google OAuth configurado), `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `CORREOS_MODO_PRUEBA` (`true` solo en pruebas/desarrollo para simular envíos sin red), secretos de Supabase Vault `turnoya_app_url` y `turnoya_cron_secret` (no viven en `.env` ni en migraciones; `turnoya_cron_secret` coincide con `CRON_SECRET`), `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ENABLED`, credenciales de la pasarela elegida, claves VAPID y claves de Sentry/PostHog. Los nombres exactos se confirman en cada fase.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` no es un secreto, pero tampoco autoriza escrituras: la seguridad está en RLS y RPC.
- No commitear `.env*` reales, tokens, contraseñas, URLs con credenciales ni archivos de build.

## 9. Flujo de trabajo

1. Leer la fase correspondiente en `PLAN-IMPLEMENTACION.md` y confirmar que sus dependencias están hechas.
2. Implementar solo el alcance de la fase, con sus archivos, migraciones y pruebas.
3. Ejecutar las verificaciones de la fase y corregir hasta que pasen.
4. Actualizar `AGENTS.md` o el plan solo si cambian comandos, convenciones o decisiones; registrar decisiones nuevas.
5. Commits pequeños con mensaje tipo Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`); no incluir secretos.
6. Si se encuentra un bloqueo de arquitectura (RLS, `pg_cron`, versión incompatible de Serwist, pasarela), detenerse y reportarlo antes de rodearlo con una solución no prevista.

## 10. Prohibiciones rápidas

- No usar `service_role` ni el rol de migración en runtime normal.
- No consultar tablas directamente desde el cliente con la clave anónima.
- No crear tablas sin RLS, `business_id` y pruebas.
- No confiar en precios, cupos, roles o `business_id` enviados por el usuario.
- No enviar mensajes reales desde tests o desarrollo.
- No cachear datos privados en el service worker.
- No instalar librerías no aprobadas ni fijar versiones inventadas.
- No modificar el documento `.docx` ni reescribir migraciones ya aplicadas.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
