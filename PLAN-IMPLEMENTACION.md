# Plan de implementación: TurnoYa

Documento derivado de **«Plan de desarrollo: TurnoYa» v1.0 (diciembre de 2026)** y del estado real de la carpeta del proyecto. Es un plan previo a la programación: no se instalaron dependencias ni se modificó código.

## 1. Estado inicial antes de la Fase 0

### Lo que ya existe

- Un único archivo en la carpeta: `Plan de desarrollo TurnoYa, SaaS de turnos para negocios de servicios.docx`.
- El documento define: visión, usuarios, flujos, stack, arquitectura, estructura de carpetas, modelo de datos, diseño mobile-first, animaciones, recordatorios, planes, seguridad, hoja de ruta, costos, comandos iniciales, riesgos y siguientes pasos.
- Entorno local disponible: Node `v26.13.1`, npm `11.20.0`, pnpm `12.21.0` y git `2.54.0`.
- **No existe** repositorio git, `package.json`, código, pruebas, configuración ni variables de entorno.

### Lo que falta

- Repositorio, scaffold de Next.js y configuración de calidad.
- Proyecto de Supabase (desarrollo y producción), esquema Drizzle, migraciones, restricciones, RLS y pruebas de aislamiento.
- Autenticación, onboarding del negocio, panel y todos los módulos de producto.
- Motor de disponibilidad, página pública, creación transaccional de reservas, agenda en tiempo real, clientes, recordatorios, WhatsApp, cancelación/reprogramación, PWA, push, planes, pagos y reportes.
- Landing, cumplimiento legal, observabilidad, CI, despliegue y beta.
- Herramientas locales no instaladas: `supabase` CLI, `psql`, Docker y `vercel` CLI.

## 2. Decisiones confirmadas

| Tema | Decisión | Consecuencia |
|---|---|---|
| Cobertura del MVP | Solo Colombia | Moneda COP, teléfonos `+57`, zona `America/Bogota`. El esquema conserva `zona_horaria` y `moneda` por negocio para ampliar después. |
| Confirmación de la cita | Confirmada automáticamente | La reserva ocupa el horario de inmediato. El botón «Confirmar» del recordatorio solo registra la respuesta; «Cancelar» libera el horario. |
| Correo del cliente | Opcional en la reserva | En plan Gratis solo hay recordatorio por correo si el cliente lo dejó. No se garantiza recordatorio a quien no aporte correo. |
| Aislamiento entre negocios | RLS estricta | Drizzle usa un rol restringido y RLS activo en cada transacción; las escrituras públicas pasan por funciones controladas. |
| Recordatorios cada 5 minutos | Supabase `pg_cron` | `pg_cron` + `pg_net` llaman a la ruta protegida de la app. No se usa Vercel Cron como programador principal. |

## 3. Contradicciones, riesgos y decisiones previas

### 3.1 Contradicciones del documento y resolución

1. **Plan Gratis con recordatorios por correo vs. reserva solo con nombre y teléfono.** Resuelto: correo opcional; sin correo no hay recordatorio por correo en Gratis.
2. **Confirmación por WhatsApp al reservar vs. estado `pendiente` y botón «Confirmar».** Resuelto: la cita nace `confirmada`. El estado `pendiente` no se usa en el MVP y «Confirmar» solo registra la respuesta del cliente. No hay retención temporal de horarios.
3. **«Todas las tablas llevan `business_id`» vs. modelo propuesto.** `member_services`, `working_hours`, `time_off`, `reminders` y `subscriptions` no lo incluían. Resuelto: todas las tablas de negocio llevan `business_id`, con claves foráneas compuestas para impedir referencias cruzadas entre negocios. Única excepción global: `webhook_events`.
4. **«Guardar en UTC y convertir solo al mostrar» vs. horarios semanales.** Los horarios de atención son horas locales repetitivas; los bloqueos y citas son instantes. Resuelto: `working_hours` usa día y hora local; `time_off` y `appointments` usan `timestamptz`; la conversión ocurre al calcular disponibilidad, no solo al renderizar. En el MVP se acepta únicamente `America/Bogota` (UTC-5, sin horario de verano).
5. **Drizzle con `DATABASE_URL` vs. RLS como garantía principal.** Una conexión con rol privilegiado ignora RLS. Resuelto: rol de migración separado y rol de runtime sin `BYPASSRLS`; cada operación fija rol y claims dentro de la transacción. Las funciones públicas `SECURITY DEFINER` solo pueden ejecutarse; las tablas no se exponen a `anon`. Validar en Fase 2 que funcione con el pooler de Supabase; si no funciona, se corrige antes de seguir.
6. **«Cualquiera» vs. restricción de exclusión por profesional.** Una exclusión con `member_id` nulo no bloquea el cruce. Resuelto: `appointments.member_id` es obligatorio; «cualquiera» se resuelve asignando un profesional concreto y disponible dentro de la misma transacción.
7. **Ruta `/[slug]` en la raíz vs. rutas del panel, auth y marketing.** Resuelto: se mantiene `/[slug]` con una lista única de slugs reservados (`login`, `registro`, `onboarding`, `agenda`, `clientes`, `servicios`, `equipo`, `reportes`, `ajustes`, `precios`, `api`, `auth`, etc.) y pruebas de colisión. Las rutas estáticas tienen prioridad sobre el segmento dinámico.
8. **Dos carpetas de migraciones y `policies.sql` suelto.** Resuelto: una sola fuente, `supabase/migrations/`, gestionada con Drizzle Kit (incluidas migraciones SQL personalizadas para RLS, restricciones, funciones y `pg_cron`). Se eliminan `src/lib/db/migrations` y `supabase/policies.sql` como fuentes separadas.
9. **Límite de «profesionales» sin definición.** ¿El dueño cuenta? Resuelto: se cuentan miembros activos con `es_atendible = true`; el dueño puede ser atendible y entonces cuenta. Un dueño solo administrativo no consume cupo.
10. **Precios y reportes.** `precio_final` no existe hasta atender y los precios de servicios pueden cambiar. Resuelto: la cita guarda snapshot de nombre, duración y precio; al marcar «atendida» se propone ese precio y se permite ajustar `precio_final`. Ingresos = suma de `precio_final` de citas atendidas en el periodo; inasistencia = `no_asistio / (atendidas + no_asistio)`; canceladas fuera del denominador.
11. **Tres opciones de programación y planes gratuitos.** El documento pide cron cada 5 minutos y sugiere planes gratuitos. Resuelto: `pg_cron`; no se asume que el cron gratuito de Vercel permita esa frecuencia. Verificar en Fase 0/13 que el plan de Supabase contratado permita `pg_cron` y `pg_net` y cómo guardar el secreto.
12. **Pasarelas de pago sin elegir.** Resuelto: decidir una sola antes de la Fase 19 (Wompi o Mercado Pago para Colombia); Stripe queda fuera del MVP. No programar cobros hasta verificar suscripción recurrente, moneda COP, prueba, webhooks y tarifas vigentes.
13. **Variables de entorno incompletas.** Faltan, como mínimo, secretos de firma de webhooks, token de verificación, URL pública y credenciales de push. Se ampliará `.env.example` en cada fase; los secretos reales nunca se versionan.
14. **Realtime y disponibilidad pública.** Un cliente anónimo no puede leer `appointments` sin filtrar datos personales. Resuelto: la página pública refresca disponibilidad por consulta/RPC y reintenta si hay conflicto; Realtime con RLS se usa solo en el panel autenticado.
15. **Permisos del rol `staff`.** El documento solo dice «ve su propia agenda y marca citas como atendidas». Resuelto: `staff` solo accede a su agenda y a sus propias citas; no ve clientes, reportes, equipo, configuración ni agenda de otros. El dueño ve todo su negocio.

### 3.2 Riesgos y decisiones abiertas

- **RLS estricta con Drizzle y pooler:** es la decisión técnica de mayor riesgo. La Fase 2 debe demostrar aislamiento real con el rol de runtime antes de construir producto. Si el pooler o los permisos de Supabase lo impiden, hay que resolverlo o volver a decidir; no simularlo con filtros en aplicación.
- **`pg_cron`/`pg_net`, secretos y planes de Supabase:** verificar disponibilidad, límites y exposición del `CRON_SECRET` antes de Fase 13. Si no es viable en el plan disponible, la alternativa es Inngest u otro programador, con decisión explícita.
- **Versiones sin fijar:** el documento usa `@latest`. No se asume Tailwind v3, `tailwind.config.ts`, `middleware.ts` ni ninguna versión concreta: la Fase 1 fija versiones en `package.json` y lockfile y ajusta nombres de archivo a lo que genere el scaffold.
- **Dependencias no listadas en el documento:** no se instalarán sin aprobación. Casos concretos: librería de zonas horarias con horario de verano (no necesaria para Colombia), librería de gráficos (se usarán SVG/CSS), Redis (el límite de intentos se hará en Postgres), SDK de Resend (se puede usar `fetch`), librería Web Push (necesaria en Fase 17), paquetes de Serwist para Next.js (Fase 16) y Sentry/PostHog (Fase 23).
- **WhatsApp depende de Meta:** verificación de cuenta, número y aprobación de plantillas pueden tardar. El producto debe funcionar sin WhatsApp activo; se usa bandera de configuración y Resend como respaldo cuando haya correo.
- **PWA y privacidad:** no se cachearán páginas privadas ni respuestas de API en cachés compartidas del service worker. La agenda offline se guardará por usuario y se borrará al cerrar sesión. Push en iOS exige PWA instalada; no prometer paridad total.
- **Costo de mensajes y pasarela:** verificar tarifas vigentes antes de fijar precios; no están validadas en este plan.
- **Cumplimiento legal:** se requiere autorización de datos, política de privacidad, opción de eliminación y gestión de consentimiento para WhatsApp. No es solo texto: afecta formulario, base de datos y borrado.
- **Valores iniciales propuestos, configurables:** paso de 15 minutos, antelación mínima de 30 minutos, máximo 60 días hacia adelante, sin buffers entre citas, jornadas sin cruzar medianoche, cupo Gratis de 30 citas no canceladas creadas por mes calendario local (reprogramar no crea cupo nuevo; cancelar libera cupo). Se definirán en `src/config/reservas.ts` y `src/config/planes.ts`; cambiarlos no cambia la arquitectura.

## 4. Arquitectura acordada

- **Monolito modular Next.js (App Router).** Server Components para lectura; Server Actions y Route Handlers para escritura; lógica de dominio en `src/features/*`.
- **URLs:** `/[slug]` y `/[slug]/reservar` públicas; `/login`, `/registro`, `/onboarding`; panel en `/agenda`, `/clientes`, `/servicios`, `/equipo`, `/reportes`, `/ajustes`; rutas API en `/api/*`. La landing y `/precios` viven en el grupo `(marketing)`.
- **Datos:** Supabase Postgres + Drizzle. Migraciones en `supabase/migrations/`. Runtime con `app_runtime` sin `BYPASSRLS`; migraciones con rol propietario. Helpers de servidor: `conUsuario` (rol `authenticated` + claims del usuario) y `conAnonimo` (rol `anon`). Toda tabla de negocio tiene RLS; `anon` no tiene permisos sobre tablas, solo `EXECUTE` sobre funciones públicas concretas. Las funciones `SECURITY DEFINER` fijan `search_path`, revocan permisos a `PUBLIC` y otorgan solo lo necesario.
- **Escrituras públicas:** reservar, consultar disponibilidad, cancelar y reprogramar se hacen mediante funciones SQL transaccionales. Así la validación de cupo, la exclusión de solapamientos, el cupo del plan y el registro de tokens ocurren en una sola transacción.
- **Autenticación:** Supabase Auth con correo/contraseña y Google. La sesión se refresca en el servidor. `service_role` solo se usa en servidor para invitar personal; nunca en cliente.
- **Estados de cita:** `confirmada → atendida`, `confirmada → no_asistio`, `confirmada → cancelada`. Una cita cerrada no cambia de estado. Reprogramar actualiza inicio/fin de la misma cita y recalcula recordatorios.
- **Recordatorios:** tabla `reminders` como cola persistente con estados (`programado`, `procesando`, `enviado`, `fallido`, `omitido`, `cancelado`), unicidad por cita/tipo/canal, bloqueo con `FOR UPDATE SKIP LOCKED` y reintentos. Incluye confirmación, recordatorio 24 h y 2 h. Regla: el recordatorio de 24 h solo se programa si faltan al menos 24 h; el de 2 h, si faltan al menos 2 h; al cancelar se cancelan los pendientes.
- **Canales:** si el plan incluye WhatsApp y hay teléfono, se intenta WhatsApp; si falla tras los reintentos y hay correo, se crea correo de respaldo. Plan Gratis: solo correo si el cliente lo dio. Adaptadores con modo de prueba para no enviar mensajes reales en tests.
- **Zona horaria y dinero:** MVP solo `America/Bogota`; fechas en UTC (`timestamptz`/ISO) y horas locales para horarios. Dinero en enteros de la unidad mínima de la moneda (`precio_centavos`, `precio_final_centavos`, `moneda = COP`), nunca en flotantes.
- **Estado de servidor y formularios:** TanStack Query para agenda/disponibilidad interactiva; React Hook Form + Zod; URL/estado local para el wizard; Zustand solo si aparece una necesidad real. Animaciones con Motion respetando `prefers-reduced-motion`.
- **Planes:** `src/config/planes.ts` define límites; `subscriptions` es la única fuente del plan y estado; `obtenerDerechos(businessId)` centraliza la decisión. No se duplica el estado de suscripción en `businesses`.
- **Tablas y campos añadidos al modelo del documento:** `businesses.moneda`, `slot_interval_min`, `min_advance_min`, `max_advance_days`, `whatsapp_habilitado`, `creado_en`; `members.es_atendible`, `activo`, `estado_invitacion`; `appointments` con `business_id`, snapshot de servicio/precio, `idempotency_key`, `creado_en`, `actualizado_en`; `customers` con teléfono normalizado E.164, correo opcional y marcas de consentimiento; `reminders` con intentos, próximo intento, error y unicidad; `appointment_tokens` (hash del token, propósito, expiración, revocación); `webhook_events` (idempotencia); `rate_limits`; `push_subscriptions` y cola de notificaciones push (Fase 17).

## 5. Fases de implementación

Cada fase está pensada para completarse y verificarse en una sesión de trabajo. Las dependencias de npm se instalan solo en la fase que las usa. Ninguna fase se considera terminada si falla su verificación.

### Fase 0 — Prerrequisitos externos y entorno

- **Objetivo:** dejar listas las cuentas y decisiones de infraestructura antes de escribir código.
- **Archivos:** ninguno en el repositorio; como máximo un `.env.local` local no versionado.
- **Dependencias a instalar:** ninguna todavía. Crear proyecto de Supabase de desarrollo, cuenta de Vercel (puede ser después), proyecto de Google Cloud para OAuth si se usa Google, y definir si la base local será un proyecto Supabase en la nube o Supabase local (requiere instalar Docker y Supabase CLI). Verificar que el plan de Supabase permita `pg_cron` y `pg_net`.
- **Cómo verificar:** conexión exitosa a la base de desarrollo con un cliente o script mínimo; URL de callback de Auth definida; confirmar que hay dos URLs/roles de base de datos disponibles (migración y runtime) y que los secretos están fuera del repositorio.
- **Qué queda fuera:** todo el código, migraciones, scaffold y cobros.

#### Seguimiento de la Fase 0 · 19 de diciembre de 2026

- [x] Se eligió Supabase en la nube para desarrollo. `turnoya-dev` en `us-east-1` está activo, plan Free, costo cotizado de USD 0 al mes.
- [x] El MCP conectó a PostgreSQL 17.12. El esquema `public` estaba vacío y el asesor de seguridad no reportó alertas.
- [x] Por autorización expresa se habilitaron `pg_cron` 1.6.4, `pg_net` 0.20.4 y `btree_gist` 1.7 mediante la migración remota `habilitar_extensiones_turnoya`. `pgcrypto` 1.3 ya estaba instalada. Se verificaron las cuatro y no hay tareas programadas.
- [x] Se configuró en este proyecto de Codex el MCP limitado a desarrollo y solo lectura, con el conector de cuenta deshabilitado en la configuración local.
- [x] Tras la Fase 1 se guardaron únicamente las dos variables públicas en `.env.local`. Git ignora el archivo y `.env.example` conserva todos los valores vacíos.
- [ ] Verificar el acceso efectivo en una nueva sesión tras autorizar el MCP restringido.
- [x] Configurar en privado los secretos del servidor y la conexión de migración. Preparar la contraseña de `app_runtime` en un gestor y completar la conexión de runtime cuando exista el rol. (En Fase 2 quedaron configuradas `MIGRATION_DATABASE_URL` y `DATABASE_URL` en `.env.local`; el resto de secretos se configura en sus fases.)
- [ ] Configurar la redirección de Auth para `/auth/callback` y Google OAuth si se utiliza. Quedan por decidir la base de pruebas separada y la configuración posterior de Vercel.
- [x] En Fase 2, conciliar el historial de la migración remota con `supabase/migrations/` antes de aplicar cambios. Probar con el pooler que el rol restringido respeta RLS y que el rol y los claims no se filtran entre transacciones. (La migración remota de extensiones quedó reflejada en `0000_extensiones_turnoya.sql` con `IF NOT EXISTS`; se aplicó y reprobó desde cero con el pooler.)

### Fase 1 — Scaffold, calidad y estructura base

- **Objetivo:** proyecto Next.js ejecutable con TypeScript, Tailwind, shadcn/ui, lint, formato, typecheck, pruebas unitarias y scripts npm; `AGENTS.md` en la raíz.
- **Archivos a crear/modificar:** `package.json`, lockfile, `next.config.*`, `tsconfig.json`, configuración de ESLint y Prettier, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/lib/utils.ts`, `components.json`, `vitest.config.ts`, `tests/unit/smoke.test.ts`, `.env.example`, `.gitignore`, `AGENTS.md`, `README.md`; carpetas base `src/features`, `src/components`, `src/config`, `src/lib`, `src/types`, `tests/unit`.
- **Dependencias a instalar:** las del scaffold (`create-next-app@latest` con TypeScript, Tailwind, App Router y `--src-dir`), `shadcn@latest init`, `prettier` y `vitest` como desarrollo. El resto del stack se instala en su fase. Fijar las versiones resueltas en `package.json` y lockfile; no asumir nombres de configuración de versiones anteriores.
- **Cómo verificar:** `npm run lint`, `npm run typecheck`, `npm run test` y `npm run build` pasan; `npm run dev` muestra la página base a 360 px sin desbordamiento; `AGENTS.md` coincide con los scripts reales.
- **Qué queda fuera:** base de datos, autenticación, componentes de producto, Serwist, Sentry y PostHog.

#### Verificación de la Fase 1 · 19 de diciembre de 2026

- [x] Repositorio local, Next.js con App Router, TypeScript, Tailwind, shadcn/ui, Prettier y Vitest. Las versiones directas coinciden con el lockfile.
- [x] Pasaron `lint`, `typecheck`, `test`, `format:check` y `build`. Chrome mostró la página en español a 360 × 800 sin desbordamiento horizontal.
- [ ] Revisar en una actualización autorizada la compatibilidad de los plugins de React, accesibilidad e importaciones de Next.js con ESLint 10. Se fijó ESLint 9.39.5 por compatibilidad y npm advierte que esa rama terminó su soporte.

### Fase 2 — Base de datos, RLS estricta y tenancy

- **Objetivo:** pipeline de migraciones y acceso a datos con aislamiento demostrado por la base de datos.
- **Archivos a crear/modificar:** `drizzle.config.ts`, `src/lib/db/schema.ts`, `src/lib/db/index.ts`, `src/lib/db/tenant.ts` (helpers de transacción con rol y claims), migraciones iniciales en `supabase/migrations/` (tablas `businesses`, `members`, `subscriptions`, extensiones, roles/grants, funciones auxiliares y políticas RLS), `tests/integration/tenant.test.ts`, `vitest.integration.config.mts`, `.env.example`, `docs/FASE-2-DISEÑO.md`.
- **Dependencias a instalar:** `drizzle-orm`, `postgres` y `drizzle-kit` (desarrollo).
- **Cómo verificar:** aplicar migraciones desde una base vacía; `npm run test:db` demuestra que el usuario A no puede leer ni modificar el negocio/miembros de B, que `anon` no lee tablas directamente, que el rol de runtime no tiene `BYPASSRLS` y que `SET LOCAL ROLE` + claims funciona con la conexión usada. Prueba de que las migraciones se pueden reaplicar desde cero.
- **Qué queda fuera:** tablas de dominio, Auth UI, funciones públicas de reserva y cualquier pantalla.

#### Verificación de la Fase 2 · 19 de diciembre de 2026

- [x] Dependencias fijadas: `drizzle-orm@0.45.4`, `postgres@4.3.0` y `drizzle-kit@0.31.11` (desarrollo).
- [x] `drizzle.config.ts` usa `supabase/migrations/` como única salida y carga `.env.local` con `process.loadEnvFile` sin sobrescribir variables del entorno.
- [x] Migraciones `0000_extensiones_turnoya` a `0004_rls_politicas`: extensiones, tablas `businesses`/`members`/`subscriptions`, rol `app_runtime` (`LOGIN NOINHERIT NOBYPASSRLS`), privilegios mínimos para `authenticated`, revocaciones para `anon`/`PUBLIC`/`app_runtime`, privilegios por defecto neutralizados, esquema `private` con helpers `SECURITY DEFINER`, triggers y 6 políticas RLS.
- [x] `app_runtime` se conecta por el transaction pooler (puerto 6543) con `prepare: false`, `max: 1` y `ssl: require`; `conUsuario`/`conAnonimo` fijan claims parametrizados y `SET LOCAL ROLE` dentro de `sql.begin()`. Con `postgres@4.3.0`, la transacción no expone `options` y Drizzle lo requiere; el helper adjunta `sql.options` antes de construir la sesión Drizzle (documentado en `src/lib/db/tenant.ts`).
- [x] `npm run test:db` pasa 15/15 pruebas: A no lee ni modifica B, los `INSERT`/`UPDATE` cruzados fallan por `WITH CHECK` (`42501`), `staff` solo ve su fila activa y no escribe, `anon` no tiene privilegios, `app_runtime` no tiene privilegios directos ni `BYPASSRLS`, y dos transacciones seguidas no heredan claims ni rol.
- [x] Prueba desde cero ejecutada con autorización expresa: `DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA private CASCADE; DROP SCHEMA drizzle CASCADE;`, luego `npm run db:migrate` (5/5) y `npm run test:db` (15/15). No se tocaron `auth`, `storage`, `extensions` ni el rol `app_runtime`; las extensiones ya existentes se omitieron con `IF NOT EXISTS`.
- [x] Cierre: `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm run format:check` y `npm run test:db` en verde. Sin secretos en Git; `.env.local` permanece ignorado y `.env.example` solo contiene nombres y comentarios.
- [ ] Al cerrar la Fase 2, la Fase 3 y posteriores no estaban iniciadas; la Fase 3 se ejecutó después con confirmación expresa.

### Fase 3 — Modelo de dominio, restricciones e índices

- **Objetivo:** esquema completo del negocio con integridad, exclusiones y RLS en todas las tablas.
- **Archivos a crear/modificar:** `src/lib/db/schema.ts`, migraciones nuevas en `supabase/migrations/` con `btree_gist`, restricción de exclusión, claves foráneas compuestas, checks, índices y políticas RLS, `tests/integration/constraints.test.ts`, `tests/integration/rls.test.ts`, `src/config/reservas.ts` y `src/config/planes.ts` (valores iniciales y tipos).
- **Dependencias a instalar:** ninguna adicional.
- **Cómo verificar:** `npm run db:migrate` y `npm run test:db`: dos citas del mismo profesional con rangos solapados fallan; citas adyacentes `[inicio, fin)` se permiten; distinto profesional o cita cancelada se permiten; no se puede referenciar un servicio/cliente/miembro de otro negocio; teléfono duplicado en el mismo negocio falla; cada tabla de negocio tiene RLS activa y probada; `EXPLAIN` de disponibilidad usa `appointments(member_id, inicio)`.
- **Qué queda fuera:** lógica de disponibilidad, funciones RPC de reserva, UI.

#### Verificación de la Fase 3 · 19 de diciembre de 2026

- [x] `src/lib/db/schema.ts` ampliado a 12 tablas: 9 nuevas (`services`, `member_services`, `working_hours`, `time_off`, `customers`, `appointments`, `reminders`, `appointment_tokens` y la global `webhook_events`), con checks, unicidad, índices y FKs compuestas `(id, business_id)` que impiden referencias cruzadas entre negocios.
- [x] `supabase/migrations/0005_dominio_negocio.sql` (generada por Drizzle Kit) crea las tablas, FKs compuestas, checks, índices (incluido `appointments_member_id_inicio_idx`) y tres checks nuevos en `businesses`.
- [x] `supabase/migrations/0006_reglas_dominio.sql` (SQL personalizada) añade: exclusión `appointments_sin_solapamiento_excl` sobre `(member_id, tstzrange(inicio, fin, '[)')) WHERE estado <> 'cancelada'`; exclusión de tramos solapados en `working_hours` por profesional y día; helper `private.is_member_of_user(uuid)` `SECURITY DEFINER` con `search_path = ''` y `EXECUTE` solo para `authenticated`; triggers de `actualizado_en`; revocaciones totales a `PUBLIC`, `anon`, `authenticated` y `app_runtime`; privilegios mínimos para `authenticated`; RLS activa en las 9 tablas nuevas (sin políticas en `webhook_events`) y 26 políticas solo para `authenticated`.
- [x] `src/config/reservas.ts` (Colombia: `America/Bogota`, `COP`, prefijo `+57`, paso 15 min, antelación mínima 30 min, máximo 60 días, buffer 0) y `src/config/planes.ts` (Gratis/Básico/Pro con los límites acordados; sin precios hasta la pasarela).
- [x] Migraciones `0000`–`0004` no editadas. `0005` y `0006` se mostraron y aplicaron con `npm run db:migrate` tras aprobación explícita.
- [x] `npm run test:db` pasa 41/41: 15 de `tenant.test.ts`, 14 de `constraints.test.ts` y 12 de `rls.test.ts`. Cubren: cita nace `confirmada` y `pendiente` se rechaza; snapshot inmutable; solapamientos del mismo profesional (`23P01`), adyacentes/otro profesional/cancelada permitidos y reprogramación por `UPDATE`; solapamientos de `working_hours`; FKs compuestas entre negocios (`23503`); teléfono duplicado en el mismo negocio (`23505`) y formato E.164; unicidad de recordatorios y tokens; idempotencia de webhooks; RLS activa e inventario exacto de políticas/privilegios; aislamiento de lectura y escritura owner/staff frente a otro negocio; `EXPLAIN` con volumen representativo usando `appointments_member_id_inicio_idx`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (4/4), `npm run build` y `npm run format:check` en verde. Diseño y decisiones en `docs/FASE-3-DISEÑO.md`; `AGENTS.md` registra el helper de staff.
- [ ] Al cerrar la Fase 3, la Fase 4 y posteriores no estaban iniciadas; la Fase 4 se ejecutó después con confirmación expresa.

### Fase 4 — Autenticación, onboarding y shell del panel

- **Objetivo:** un dueño puede registrarse, iniciar sesión, crear su negocio y entrar a un panel protegido con navegación móvil.
- **Archivos a crear/modificar:** `src/lib/supabase/client.ts`, `server.ts`, `middleware.ts` (o el archivo equivalente que use la versión instalada de Next.js), `src/app/auth/callback/route.ts`, `src/app/(auth)/login/page.tsx`, `registro/page.tsx`, `src/app/onboarding/page.tsx`, `src/features/auth/*`, `src/features/negocio/*`, `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/agenda/page.tsx` y placeholders de las demás secciones, `src/components/layout/{BottomNav,Sidebar,Header}.tsx`, `src/lib/validaciones.ts`, pruebas unitarias y E2E de registro/onboarding.
- **Dependencias a instalar:** `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `react-hook-form`, `@hookform/resolvers`, componentes shadcn necesarios y `@playwright/test` (desarrollo) con Chromium. RPC/transacción para crear negocio + miembro dueño.
- **Cómo verificar:** unitarias de slug y validaciones; `npm run test:e2e` registra un dueño, crea negocio, recarga y sigue autenticado, cierra sesión y no entra al panel; un usuario sin negocio es redirigido a onboarding; el negocio creado solo es visible para su dueño; Google OAuth se prueba manualmente en desarrollo si está configurado.
- **Qué queda fuera:** CRUD de servicios, equipo, horarios, reservas y recuperación de contraseña más allá del flujo estándar de Supabase.

#### Verificación de la Fase 4 · 19 de diciembre de 2026

- [x] Dependencias instaladas con versión exacta y `--save-exact`: `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `react-hook-form`, `@hookform/resolvers`, `@playwright/test` (desarrollo) y componentes shadcn `alert`, `card`, `input`, `label` y `sheet`; Chromium instalado para Playwright.
- [x] Clientes de Supabase: `src/lib/supabase/{config,client,server}.ts`; `src/proxy.ts` (equivalente a middleware en Next.js 16) refresca la sesión y redirige lo básico; cada página y acción protegida valida sesión y membresía en servidor con `getUser()` y `conUsuario` (sin `service_role`).
- [x] Rutas y acciones: `/login`, `/registro`, `/auth/callback`, `/onboarding`, layout protegido `(dashboard)`, `/agenda` y placeholders de `clientes`, `servicios`, `equipo`, `reportes` y `ajustes`; `src/features/auth/*` y `src/features/negocio/*` con React Hook Form + Zod y errores tipados.
- [x] `src/config/slugs.ts` (lista única de slugs reservados y normalización), `src/lib/validaciones.ts` (esquemas de registro, inicio de sesión, negocio y `rutaInternaSegura`) y `src/lib/db/errores.ts` (`leerErrorBd` prioriza el error real de Postgres sobre el envoltorio de Drizzle).
- [x] Migración `0007_crear_negocio_inicial.sql`: RPC `SECURITY DEFINER` con `search_path = ''` y `EXECUTE` solo para `authenticated`; crea negocio + miembro dueño + suscripción Gratis en una transacción, con validaciones de nombre/slug y errores `P0001`/`22023`/`28000`. Migración `0008_bloqueo_alta_negocio.sql`: advisory lock por usuario para serializar altas concurrentes sin cambiar firma ni privilegios. `members.estado_invitacion` del dueño queda en su valor por defecto pendiente para la Fase 6.
- [x] `GOOGLE_AUTH_ENABLED` es bandera de servidor en `.env.example`; el botón de Google solo se muestra con `true`. Google OAuth no está habilitado en `turnoya-dev`, así que la prueba manual queda pendiente hasta configurarlo.
- [x] `tests/unit/validaciones.test.ts` y `tests/unit/errores.test.ts`: `npm run test` pasa 15/15 en 4 archivos.
- [x] `tests/integration/onboarding.test.ts`: `npm run test:db` pasa 52/52 en 4 archivos, incluidos 11 casos nuevos de alta atómica, aislamiento dueño A/B, rechazo de segundo negocio, rollback por slug duplicado, privilegios, entradas inválidas y prueba de concurrencia con dos conexiones de runtime.
- [x] `playwright.config.ts`, `tests/e2e/soporte.ts` y `tests/e2e/autenticacion-onboarding.spec.ts`: `npm run test:e2e` pasa 2/2 a 360×800 (onboarding, recarga con sesión, navegación móvil sin scroll horizontal, cierre de sesión y bloqueo del panel; usuario sin negocio redirigido a onboarding). Los usuarios E2E se siembran por SQL en la base de desarrollo con `MIGRATION_DATABASE_URL` porque la confirmación de correo y el límite del SMTP integrado de Supabase impiden depender del registro con correo real; el envío real de confirmación queda pendiente de definir configuración para CI/staging.
- [x] `npm run lint`, `npm run typecheck`, `npm run build`, `npm run format:check`, `npm run test`, `npm run test:db` y `npm run test:e2e` en verde. Diseño y decisiones en `docs/FASE-4-DISEÑO.md`.
- [ ] Al cerrar la Fase 4, la Fase 5 y posteriores no estaban iniciadas; la Fase 5 se ejecutó después con confirmación expresa.

### Fase 5 — Servicios

- **Objetivo:** el dueño crea, edita, activa/desactiva y lista servicios con duración y precio.
- **Archivos a crear/modificar:** `src/features/servicios/{actions.ts,queries.ts,schemas.ts}`, componentes en `src/features/servicios/components/`, `src/app/(dashboard)/servicios/page.tsx`, pruebas unitarias, de integración y E2E.
- **Dependencias a instalar:** componentes shadcn que falten (formulario, diálogo/hoja, interruptor, notificaciones). No instalar librerías nuevas de terceros.
- **Cómo verificar:** unitarias de Zod (precio entero no negativo, duración válida); E2E crea, edita y desactiva un servicio a 360 px; un negocio B no lee ni modifica el servicio de A; servicio inactivo no aparece para reservar (se comprueba cuando exista la página pública).
- **Qué queda fuera:** asignación de servicios a profesionales, horarios y disponibilidad.

#### Verificación de la Fase 5 · 19 de diciembre de 2026

- [x] Componente shadcn `switch` agregado en `src/components/ui/switch.tsx`; se reutilizaron `sheet`, `alert`, `card`, `button`, `input` y `label`. No se instalaron librerías nuevas de terceros ni `sonner`; el formulario sigue el patrón React Hook Form + Zod existente y los avisos usan `Alert` inline.
- [x] `src/features/servicios/{schemas,precio,types,repositorio,queries,actions}.ts` y componentes `GestionServicios`/`ServicioFormulario`; `/servicios` reemplaza el placeholder con lista, creación, edición y activación/desactivación desde hoja inferior móvil. El `staff` ve el catálogo en solo lectura.
- [x] Server Actions con Zod, `requerirContextoNegocio` y `conUsuario` (RLS activa y `business_id` derivado de la sesión); el dueño es el único que escribe y los servicios se desactivan sin borrarse. Precio en interfaz como entero COP convertido a `precio_centavos`. Errores tipados y `revalidatePath("/servicios")`.
- [x] `tests/unit/servicios.test.ts`: `npm run test` pasa 23/23 en 5 archivos; incluye validaciones Zod de nombre, duración, precio, UUID y estado, conversión COP/centavos y formato.
- [x] `tests/integration/servicios.test.ts`: `npm run test:db` pasa 56/56 en 5 archivos; 4 casos nuevos cubren CRUD del dueño, aislamiento B (lectura y escritura), `staff` solo lectura con inserción rechazada `42501` y `anon` sin acceso.
- [x] `tests/e2e/servicios.spec.ts`: `npm run test:e2e` pasa 3/3 en 3 archivos; a 360×800 crea, valida, edita, desactiva, recarga con persistencia y verifica cero scroll horizontal. `tests/e2e/soporte.ts` limpia tablas dependientes antes de borrar negocios.
- [x] `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde. Diseño y decisiones en `docs/FASE-5-DISEÑO.md`.
- [ ] El filtro de servicios inactivos para reservar se comprobará cuando exista la página/funciones públicas (Fases 9/10); en el panel los inactivos siguen listados para poder reactivarlos.
- [ ] Fase 7 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 6 — Equipo, invitaciones y roles

- **Objetivo:** el dueño gestiona miembros, marca quién es atendible, asigna servicios e invita personal; se aplican permisos y límite de profesionales.
- **Archivos a crear/modificar:** `src/lib/supabase/admin.ts` (solo servidor), `src/features/equipo/*`, `src/features/suscripcion/derechos.ts` (primera versión de límites), `src/app/(dashboard)/equipo/page.tsx`, `src/app/(auth)/aceptar-invitacion/page.tsx` o manejo en callback, migración si falta algún campo, pruebas unitarias/integración/E2E.
- **Dependencias a instalar:** ninguna nueva; las invitaciones usan Supabase Auth Admin y el correo integrado de Supabase. Configurar plantillas y URL de redirección.
- **Cómo verificar:** unitarias de límite de profesionales (Gratis 1, Básico 2, Pro 8; solo activos y atendibles); integración de que `staff` no puede leer clientes, reportes, configuración ni agenda ajena; E2E o prueba manual de invitar un correo de prueba, aceptar y entrar como staff; no se puede superar el límite aunque se llame la acción directamente.
- **Qué queda fuera:** horarios, bloqueos, disponibilidad y notificaciones push.

#### Verificación de la Fase 6 · 19 de diciembre de 2026

- [x] Esquema y RLS: migraciones `0009` (Drizzle: `members.correo`, `estado_invitacion`, checks de coherencia de invitaciones y unicidad por negocio), `0010` y `0011` (SQL: `private.limite_profesionales_plan`, `public.listar_invitaciones_pendientes`, `public.aceptar_invitacion` con locks ordenados usuario → negocio, `crear_negocio_inicial` con correo del dueño, `DELETE` solo de invitaciones pendientes por el dueño). Aplicadas a `turnoya-dev`.
- [x] `src/features/suscripcion/derechos.ts` (límites Gratis 1, Básico 2, Pro 8; profesional = miembro con `user_id`, aceptado, activo y atendible), `src/features/equipo/{schemas,types,repositorio,queries,actions}.ts` y componentes de gestión, aceptación y vista de solo lectura del `staff`.
- [x] `src/lib/supabase/admin.ts` (solo servidor) usa `SUPABASE_SERVICE_ROLE_KEY` únicamente para invitar en Auth; `INVITACIONES_MODO_PRUEBA=true` evita llamadas a Auth y correos reales en tests/desarrollo. `/auth/confirm` valida `token_hash`/`code` y `/aceptar-invitacion` acepta también enlaces con tokens en el fragmento.
- [x] `tests/unit/equipo.test.ts`: `npm run test` pasa 32/32 en 6 archivos; cubre límites por plan, cálculo de profesionales activos y validaciones Zod de invitación, actualización, cancelación y aceptación.
- [x] `tests/integration/equipo.test.ts`: `npm run test:db` pasa 68/68 en 6 archivos; cubre límites (también al llamar al repositorio directamente), aislamiento de `staff` y entre negocios, RLS, RPC de invitaciones, aceptación concurrente, privilegios `SECURITY DEFINER` y restricciones de `members`.
- [x] `tests/e2e/equipo.spec.ts`: `npm run test:e2e` pasa 4/4 en 4 archivos; a 360×800 la dueña libera el cupo Gratis, invita, la invitada acepta y entra como staff en solo lectura, y luego ve el servicio asignado.
- [x] `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde. Diseño y decisiones en `docs/FASE-6-DISEÑO.md`.
- [ ] Configurar `SUPABASE_SERVICE_ROLE_KEY`, la plantilla de correo de invitación y las `Redirect URLs` en Supabase para probar el envío real con Auth Admin (no se enviaron correos reales en la fase).
- [ ] El filtro de servicios inactivos para reservar sigue pendiente para las Fases 9/10; los pendientes de Google OAuth y correo/Auth para CI/staging continúan vigentes.

### Fase 7 — Horarios de atención y bloqueos

- **Objetivo:** configurar horarios semanales por profesional (varios tramos por día) y bloqueos o descansos (`time_off`).
- **Archivos a crear/modificar:** `src/features/horarios/{actions.ts,queries.ts,schemas.ts}`, componentes, `src/app/(dashboard)/equipo/[memberId]/horarios/page.tsx`, migraciones solo si faltan restricciones, pruebas unitarias/integración/E2E.
- **Dependencias a instalar:** componentes shadcn faltantes; ninguna librería de fechas.
- **Cómo verificar:** unitarias de validación (hora inicio < fin, sin tramos solapados, día 0-6); E2E configura dos tramos en un día, agrega un bloqueo y lo elimina; solapamientos rechazados en servidor; un profesional no puede editar horarios ajenos; horas se guardan como hora local y los bloqueos como instantes UTC.
- **Qué queda fuera:** cálculo de huecos disponibles y reserva.

#### Verificación de la Fase 7 · 20 de diciembre de 2026

- [x] Sin migraciones nuevas: `working_hours` y `time_off` ya tenían en `0005`/`0006` los checks (`dia_semana` 0–6, `hora_inicio < hora_fin`, `inicio < fin`), FK compuestas a `members ON DELETE CASCADE`, la exclusión `working_hours_sin_solapamiento_excl` (`23P01`) y RLS (dueño lee/gestiona todo su negocio; `staff` solo lee filas propias; escrituras del `staff`, `anon` y `app_runtime` sin acceso).
- [x] `src/features/horarios/{schemas,types,dias,repositorio,queries,actions}.ts`: validación Zod de días 0–6, horas `HH:MM` (`horaInicio < horaFin`), solapamientos y bloqueos (`fin > inicio`, motivo hasta 120 caracteres); CRUD con Drizzle bajo RLS, `requerirContextoNegocio` y `conUsuario`; solo el dueño escribe; `23P01` se traduce a aviso de solapamiento. `src/lib/fechas.ts` convierte explícitamente con UTC-5 fijo (`America/Bogota`) sin librerías de fechas ni zona del navegador: `working_hours` en `time` local y `time_off` en `timestamptz` UTC.
- [x] Página `src/app/(dashboard)/equipo/[memberId]/horarios/page.tsx` con `<Suspense>` y `params: Promise`, componentes `GestionHorarios`, `TramoFormulario` y `BloqueoFormulario` con React Hook Form + Zod, hojas inferiores `Sheet` y avisos `Alert`; enlaces desde `GestionEquipo` y `VistaEquipoStaff` (staff en solo lectura). Sin librerías nuevas ni componentes shadcn adicionales.
- [x] `tests/unit/fechas.test.ts` y `tests/unit/horarios.test.ts`: `npm run test` en verde; cubren validaciones de horas/fechas, conversión local ↔ UTC, días 0–6, rango de tramos, solapamientos (adyacentes y días distintos permitidos), motivo y UUID.
- [x] `tests/integration/horarios.test.ts`: `npm run test:db` en verde; cubren varios tramos por día, solapamiento rechazado con `23P01`, checks `23514`, persistencia local de horas y UTC de bloqueos, lectura/escritura del `staff` restringida por RLS, aislamiento entre negocios y `anon` sin acceso.
- [x] `tests/e2e/horarios.spec.ts` (y ampliación de `tests/e2e/equipo.spec.ts`): `npm run test:e2e` en verde a 360×800; el dueño agrega dos tramos al lunes, el servidor rechaza un tercero solapado, agrega un bloqueo, verifica hora local, persiste tras recargar y lo elimina; el `staff` ve sus horarios en solo lectura sin scroll horizontal.
- [x] `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde. Diseño y decisiones en `docs/FASE-7-DISEÑO.md`.
- [ ] `time_off` no tiene restricción de solapamiento porque el plan/documento no la define; no se inventó. Pendientes heredados (invitación real con `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth manual, correo/Auth para CI/staging y filtro de servicios inactivos en Fases 9/10) continúan vigentes.
- [ ] Fase 8 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 8 — Motor de disponibilidad

- **Objetivo:** función pura y probada que calcula huecos reservables; capa de lectura que reúne los datos necesarios.
- **Archivos a crear/modificar:** `src/lib/fechas.ts`, `src/config/reservas.ts`, `src/features/reservas/disponibilidad.ts`, `src/features/reservas/schemas.ts`, `src/features/reservas/queries.ts` (lectura interna), `tests/unit/fechas.test.ts`, `tests/unit/disponibilidad.test.ts`.
- **Dependencias a instalar:** ninguna. Para Colombia se usa conversión explícita UTC-5 sin librería; si más adelante se admite una zona con horario de verano, se evalúa una librería o implementación específica.
- **Cómo verificar:** `npm run test` con casos: primer y último hueco del día, servicio que no cabe, paso de 15 min, duración 30/45/60, dos tramos el mismo día, bloqueo total/parcial, cita adyacente, cita solapada, hora actual + antelación mínima, límite de 60 días, servicio no asignado a un profesional, profesional inactivo o no atendible, selección «cualquiera» con orden determinista por carga del día y desempate por id; fechas cerca de medianoche y cambio de mes en Bogotá.
- **Qué queda fuera:** UI, endpoint público y persistencia de reservas.

#### Verificación de la Fase 8 · 20 de diciembre de 2026

- [x] `src/lib/fechas.ts` amplía la conversión explícita UTC-5 con fechas locales, día de la semana, suma/diferencia de días, minutos ↔ `HH:MM` y construcción de instantes UTC; sin librerías de fechas ni zona del navegador.
- [x] `src/features/reservas/disponibilidad.ts`: motor puro con elegibilidad por estado, servicio asignado, tramos, bloqueos, citas no canceladas, paso, antelación, límite de 60 días y rangos semiabiertos; «cualquiera» elige por menor carga del día y desempata por id, sin duplicar horas.
- [x] `src/features/reservas/schemas.ts` valida UUIDs, fechas, rango y máximo de 60 días; `src/features/reservas/queries.ts` reúne los datos bajo `requerirContextoNegocio` + `conUsuario`, deriva el negocio de la sesión y restringe al `staff` a su propia membresía.
- [x] `tests/unit/fechas.test.ts` y `tests/unit/disponibilidad.test.ts` cubren todos los casos indicados; `npm run test` en verde.
- [x] `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` y `npm run format:check` en verde. Sin migraciones ni dependencias nuevas. Diseño en `docs/FASE-8-DISEÑO.md`.
- [ ] Fase 9 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 9 — Página pública de reservas: lectura y wizard

- **Objetivo:** página pública por slug y wizard móvil por pasos que muestra servicios, profesional o «cualquiera», días y horas disponibles, sin crear aún la cita.
- **Archivos a crear/modificar:** `src/app/(publico)/[slug]/page.tsx`, `src/app/(publico)/[slug]/reservar/page.tsx`, `src/features/reservas/components/*` (wizard y pasos), `src/features/reservas/hooks/useDisponibilidad.ts`, `src/components/providers/QueryProvider.tsx`, `src/app/api/publico/[slug]/disponibilidad/route.ts` o RPC equivalente, migración de función pública de lectura, pruebas unitarias/E2E.
- **Dependencias a instalar:** `@tanstack/react-query`; componentes shadcn faltantes. No instalar Zustand: el estado del wizard vive en URL/estado local.
- **Cómo verificar:** E2E a 360×800 recorre servicio → profesional → día → hora → resumen sin iniciar sesión; respuestas de disponibilidad no contienen nombres, teléfonos ni IDs de clientes; un slug reservado o inexistente devuelve 404; `anon` no puede consultar tablas directamente; la disponibilidad coincide con el motor para un conjunto de datos fijo.
- **Qué queda fuera:** confirmar reserva, límite de intentos, calendario y notificaciones.

#### Verificación de la Fase 9 · 20 de diciembre de 2026

- [x] `src/app/(publico)/[slug]/page.tsx` muestra el negocio y sus servicios activos; `src/app/(publico)/[slug]/reservar/page.tsx` y `src/features/reservas/components/ReservaWizard.tsx` implementan el wizard móvil servicio → profesional → día → hora → resumen sin crear la cita.
- [x] `src/features/reservas/hooks/useDisponibilidad.ts`, `src/components/providers/QueryProvider.tsx` (con `@tanstack/react-query@5.108.9` fijado exacto) y `src/app/api/publico/[slug]/disponibilidad/route.ts` + `/api/publico/[slug]/route.ts` conectan la lectura pública con el motor.
- [x] Migraciones `0012_publico_lectura.sql` (`negocio_publico`, `disponibilidad_publica` `SECURITY DEFINER` con `search_path` fijo y `EXECUTE` solo `anon`) y `0013_publico_permisos.sql` (`USAGE` del esquema para `anon`); las tablas siguen cerradas a `anon`.
- [x] E2E a 360×800 recorre servicio → profesional → día → hora → resumen sin iniciar sesión; la respuesta de disponibilidad no contiene nombres, teléfonos ni IDs de clientes; slugs reservados o inexistentes devuelven 404; `anon` no consulta tablas; la disponibilidad coincide con el motor en `tests/integration/publico.test.ts`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:db`, `npm run test:e2e`, `npm run build` y `npm run format:check` en verde. Diseño en `docs/FASE-9-DISEÑO.md`.
- [ ] Fase 10 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 10 — Reserva transaccional, límite de intentos y confirmación

- **Objetivo:** crear la cita de forma atómica y segura, con cupo de plan, protección contra dobles reservas y confirmación en pantalla.
- **Archivos a crear/modificar:** migraciones con `crear_reserva_publica` y la función pública de disponibilidad (si no se hizo en Fase 9), tablas de `rate_limits` y campos de idempotencia si faltan, `src/app/api/publico/...` o Server Action que invoca la RPC, `src/features/reservas/{reserva.ts,rate-limit.ts,calendario.ts}`, `src/app/(publico)/[slug]/confirmacion/[token]/page.tsx`, `src/app/api/citas/[token]/calendario/route.ts`, pruebas de integración de concurrencia/cupo/límite, E2E del flujo completo hasta confirmación.
- **Dependencias a instalar:** ninguna; el archivo `.ics` se genera con código propio.
- **Cómo verificar:** `npm run test:db` con dos o más intentos concurrentes sobre el mismo horario y profesional: exactamente uno confirma y el resto recibe conflicto; con «cualquiera», los intentos se reparten entre profesionales elegibles o fallan si ya no hay cupo; reintento con la misma clave de idempotencia devuelve la misma cita; límite de intentos por IP/slug responde 429; en Gratis la cita 31 del mes se rechaza y una cancelada no cuenta; la página de confirmación y el `.ics` funcionan con token aleatorio; no se filtra PII; E2E móvil completo pasa.
- **Qué queda fuera:** envío real de correo/WhatsApp, agenda del panel, cancelar/reprogramar desde enlace.

#### Verificación de la Fase 10 - 21 de diciembre de 2026

- [x] Migraciones `0014_rate_limits.sql` (tabla `rate_limits` con RLS y solo lectura del dueño) y `0015_reserva_publica.sql` (`crear_reserva_publica`, `cita_publica_por_token` y funciones `private.*`, todas `SECURITY DEFINER` con `search_path = ''` y `EXECUTE` mínimo para `anon`), aplicadas a `turnoya-dev`.
- [x] `public.crear_reserva_publica` valida negocio, servicio activo, profesional elegible, horario local de Bogotá, bloqueos, consentimiento y teléfono/correo; aplica cupo del plan (Gratis 30 citas no canceladas del mes local), idempotencia por clave, advisory lock por negocio y asignación «cualquiera» por carga del día; captura `23P01` de la exclusión `appointments_sin_solapamiento_excl` y prueba el siguiente profesional; emite token de confirmación aleatorio guardando solo su SHA-256.
- [x] Límite de intentos por IP/slug (10 por ventana fija de 15 minutos, clave SHA-256 de 64 hex) responde `demasiados_intentos` y HTTP `429` con `Retry-After`; los intentos inválidos también cuentan.
- [x] `POST /api/publico/[slug]/reservas` con Zod y `conAnonimo`; `src/features/reservas/{reserva.ts,rate-limit.ts,calendario.ts}`, `src/lib/telefono.ts`, wizard con React Hook Form + Zod, autorización de datos obligatoria, idempotencia en reintentos y redirección a `/[slug]/confirmacion/[token]`.
- [x] Página de confirmación sin PII del cliente y descarga `.ics` (RFC 5545, generada sin dependencias) en `/api/citas/[token]/calendario` con cabeceras seguras y `404` para token inválido o revocado.
- [x] `tests/integration/reservas.test.ts` (11 pruebas): concurrencia sobre un mismo horario con un único ganador, reparto de «cualquiera», cupo 31/canceladas/mes local, idempotencia, 429, token/confirmación/`.ics` y permisos; `tests/unit/reservas.test.ts` (11 pruebas); `tests/integration/rls.test.ts` cubre `rate_limits`; `tests/e2e/publico.spec.ts` recorre el flujo completo a 360 px hasta confirmación y `.ics`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (84/84), `npm run test:db` (90/90), `npm run test:e2e` (6/6), `npm run build` y `npm run format:check` en verde. Diseño en `docs/FASE-10-DISEÑO.md`.
- [ ] Fase 11 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 11 - Agenda del negocio en tiempo real

- **Objetivo:** el dueño ve la agenda diaria/semanal y actualiza estados; el staff ve solo su agenda; una reserva nueva aparece sin recargar.
- **Archivos a crear/modificar:** `src/app/(dashboard)/agenda/page.tsx`, `src/features/agenda/{actions.ts,queries.ts,schemas.ts}`, componentes de agenda y detalle, `src/components/motion/{FadeIn,StaggerList,BottomSheet}.tsx` según uso real, migración que agrega `appointments` a la publicación `supabase_realtime` y políticas necesarias, pruebas de integración de transiciones y E2E con dos contextos.
- **Dependencias a instalar:** `motion`; componentes shadcn faltantes. `@tanstack/react-query` ya está instalado.
- **Cómo verificar:** E2E: negocio A recibe reserva pública y la agenda abierta en otro navegador la muestra sin recargar; marcar atendida actualiza de inmediato (optimista) y persiste; si falla el servidor, la UI revierte; transiciones inválidas se rechazan en servidor; staff solo ve sus citas y no puede cambiar las de otro; `prefers-reduced-motion` desactiva animaciones; sin fugas por Realtime.
- **Qué queda fuera:** reportes, recordatorios y notificaciones push.

#### Verificación de la Fase 11 - 21 de diciembre de 2026

- [x] Migraciones `0016_agenda_realtime.sql` (agrega `public.appointments` a `supabase_realtime` de forma idempotente y crea el trigger `appointments_validar_cambio_estado` con `private.validar_cambio_estado_cita()`) y `0017_appointments_replica_identity.sql` (`REPLICA IDENTITY FULL` para que Realtime aplique la RLS también sobre la fila anterior en `UPDATE`/`DELETE`), aplicadas a `turnoya-dev`.
- [x] `src/features/agenda/{types.ts,estado.ts,fechas.ts,schemas.ts,repositorio.ts,queries.ts,actions.ts}`: dominio de estados y transiciones, rangos diarios/semanales en hora local de Bogotá, validación Zod y lectura/escritura con `conUsuario` y RLS. El dueño ve todas las citas de su negocio con contacto del cliente; el `staff` solo las propias y nunca datos de clientes; el dueño de otro negocio no ve ni cambia citas ajenas.
- [x] `cambiarEstadoCita` (Server Action) y `GET /api/agenda/citas` validan sesión/negocio y entrada; el servidor bloquea la fila (`FOR UPDATE`), rechaza transiciones inválidas o citas cerradas (`transicion_invalida`) y el trigger de BD las rechaza además con `23514`. Al atender se propone el precio del snapshot y se permite ajustar `precio_final_centavos` en COP (decisión #10); fuera de `atendida` no hay precio final.
- [x] `/agenda` (servidor + `AgendaPanel` cliente) con vista día/semana, navegación de fechas y Hoja inferior de detalle; `useAgenda` (TanStack Query), `useRealtimeAgenda` (canal autenticado con `setAuth`, filtro `business_id` e invalidación por evento) y `useCambiarEstadoCita` (actualización optimista con reversión de instantáneas si falla el servidor).
- [x] `motion@15.0.3` con `FadeIn`, `StaggerList`/`StaggerItem`, `BottomSheet` y `usePreferenciaMovimiento` (`useSyncExternalStore` sobre `matchMedia`); `@media (prefers-reduced-motion: reduce)` en `globals.css`. La UI se verifica a 360 px sin scroll horizontal.
- [x] `tests/unit/agenda.test.ts` (15 pruebas), `tests/integration/agenda.test.ts` (13 pruebas, incluida publicación Realtime, trigger, reglas de precio, aislamiento owner/staff/otro negocio y Realtime con RLS) y `tests/e2e/agenda.spec.ts` (3 pruebas: reserva pública visible sin recargar, optimismo y persistencia; fallo del servidor con reversión y transición inválida rechazada; staff aislado sin PII y `prefers-reduced-motion`); `tests/integration/constraints.test.ts` actualizado a `23514`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (99/99), `npm run test:db` (103/103), `npm run test:e2e` (9/9), `npm run build` y `npm run format:check` en verde. Diseño en `docs/FASE-11-DISEÑO.md`.
- [ ] Fase 12 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 12 — Clientes e historial

- **Objetivo:** el dueño consulta clientes, busca por nombre/teléfono y ve su historial de citas y notas.
- **Archivos a crear/modificar:** `src/app/(dashboard)/clientes/page.tsx`, `src/app/(dashboard)/clientes/[id]/page.tsx`, `src/features/clientes/{queries.ts,actions.ts,schemas.ts}`, componentes, pruebas unitarias/integración/E2E.
- **Dependencias a instalar:** componentes shadcn faltantes; ninguna nueva de terceros.
- **Cómo verificar:** una reserva crea o reutiliza el cliente por teléfono normalizado; búsqueda y detalle muestran historial correcto; el dueño puede editar notas; otro negocio y un `staff` no acceden; las pruebas de RLS siguen pasando.
- **Qué queda fuera:** exportaciones, campañas, etiquetas y marketing.

#### Verificación de la Fase 12 — 21 de diciembre de 2026

- [x] Sin migraciones nuevas: el esquema y la RLS de `customers` ya existían (solo el dueño lee y actualiza; sin `DELETE`; el `staff` no tiene acceso), y `public.crear_reserva_publica` ya creaba o reutilizaba el cliente por `(business_id, telefono)` normalizado con consentimientos acumulados.
- [x] `src/features/clientes/{types.ts,schemas.ts,busqueda.ts,formato.ts,repositorio.ts,queries.ts,actions.ts}`: Zod para búsqueda (máx. 80), notas (máx. 2000, vacío → `null`) e id UUID; criterio puro de búsqueda por nombre o teléfono con escape de comodines `LIKE`, normalización E.164 y búsqueda parcial desde 3 dígitos; consultas con `conUsuario` (RLS activa) y `business_id` derivado de la sesión; historial con snapshot, profesional y precio final solo en `atendida`; `guardarNotasCliente` valida rol dueño en servidor (`sin_permiso`/`no_encontrado`/`validacion`/`error_interno`), bloquea con `FOR UPDATE` y revalida `/clientes` y `/clientes/[id]`.
- [x] `/clientes` (listado, búsqueda GET por nombre/teléfono, estados vacío/sin resultados) y `/clientes/[id]` (contacto, consentimientos, notas privadas con React Hook Form + Zod y `Textarea` shadcn nuevo, historial en hora local de Bogotá); el `staff` redirige a `/agenda` en servidor y un id inválido o de otro negocio responde `404`. Mobile-first a 360 px sin scroll horizontal.
- [x] `tests/unit/clientes.test.ts` (10 pruebas), `tests/integration/clientes.test.ts` (3 pruebas: upsert por teléfono, búsqueda/aislamiento y historial/notas con RLS) y `tests/e2e/clientes.spec.ts` (2 pruebas: reserva pública → búsqueda → detalle → notas persistentes; staff y otro negocio bloqueados). Las pruebas de RLS existentes siguen pasando.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (109/109), `npm run test:db` (106/106), `npm run test:e2e` (11/11), `npm run build` y `npm run format:check` en verde. Diseño en `docs/FASE-12-DISEÑO.md`.
- [ ] Fase 13 y posteriores no iniciadas; requieren confirmación expresa.

### Fase 13 — Recordatorios por correo y pg_cron

- **Objetivo:** programar y enviar confirmación, recordatorio de 24 h y de 2 h por correo; procesar la cola cada 5 minutos con `pg_cron`.
- **Archivos a crear/modificar:** `src/app/api/cron/recordatorios/route.ts`, `src/lib/email.ts` (adaptador Resend con modo de prueba), `src/features/recordatorios/{programar.ts,procesar.ts,canales.ts,schemas.ts}`, migración que actualiza las RPC de reserva/cancelación para crear o anular recordatorios y agenda el job de `pg_cron`/`pg_net`, pruebas unitarias con reloj falso y de integración de la cola, `.env.example` (`RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`, `CRON_SECRET` y secreto del cron).
- **Dependencias a instalar:** ninguna de npm si se usa `fetch` contra la API de Resend; si se prefiere su SDK, es una dependencia nueva a aprobar. En Supabase: habilitar `pg_cron` y `pg_net`.
- **Cómo verificar:** unitarias de reglas (24 h solo si faltan ≥24 h; 2 h solo si faltan ≥2 h; sin correo no se crea envío; cancelada no genera envíos); invocar la ruta sin secreto devuelve 401; dos ejecuciones simultáneas no duplican envíos; fallo simulado reintenta según política y no bloquea la cola; el job aparece en Supabase y llama a la ruta; correo real de prueba recibido en staging; en Gratis sin correo no se envía nada.
- **Qué queda fuera:** WhatsApp, enlaces de gestión y push.

#### Verificación de la Fase 13 - 21 de diciembre de 2026

- [x] Migración `0018_recordatorios.sql` (journal `idx: 18`) aplicada a `turnoya-dev` sin editar migraciones previas: guardas de `pg_cron`/`pg_net`/`supabase_vault`; rol interno `recordatorios_worker` (`NOLOGIN NOINHERIT NOBYPASSRLS`, `SET TRUE` desde `app_runtime`, `USAGE` solo en `public`, sin privilegios de tabla); trigger `appointments_cancelar_recordatorios` con `private.cancelar_recordatorios_al_cerrar_cita()` (`SECURITY DEFINER`, `search_path = ''`); funciones de cola `public.reclamar_recordatorios`, `public.marcar_recordatorio_enviado`, `public.marcar_recordatorio_fallido` y `public.marcar_recordatorio_omitido` (`EXECUTE` solo `recordatorios_worker`, `FOR UPDATE SKIP LOCKED`, cierre de `procesando` estancado); `private.disparar_recordatorios()` leyendo `turnoya_app_url` y `turnoya_cron_secret` de Vault y llamando por `net.http_post` a `/api/cron/recordatorios`; job idempotente `turnoya-recordatorios` (`*/5 * * * *`).
- [x] `public.crear_reserva_publica` reemplazada conservando firma y permisos (`EXECUTE` solo `anon`): en una cita nueva con correo del cliente inserta `confirmacion` en el instante de la reserva, `24h` en `inicio - 24 h` solo si faltan ≥24 h y `2h` en `inicio - 2 h` solo si faltan ≥2 h; sin correo no crea filas y la repetición idempotente no duplica. El trigger anula pendientes cuando la cita deja de estar `confirmada`.
- [x] `src/lib/email.ts` (Resend por `fetch`, sin dependencias npm nuevas; modo prueba sin red con `CORREOS_MODO_PRUEBA=true`; códigos de error sin PII), `src/lib/db/tenant.ts` (`conRecordatorios`), `src/features/recordatorios/{schemas,programar,canales,procesar}.ts` (Zod, planificación pura con reloj, textos en español con hora de Bogotá, política de reintentos 5/15/60 min y máximo 4 intentos, fallos aislados) y `src/app/api/cron/recordatorios/route.ts` (`POST`, `401` sin secreto o incorrecto con comparación de tiempo constante, `503` sin `CRON_SECRET`, `200` con contadores sin PII).
- [x] `.env.example` documenta `CORREOS_MODO_PRUEBA` y Vault; `playwright.config.ts` fija `CORREOS_MODO_PRUEBA=true` y `CRON_SECRET` de prueba.
- [x] `tests/unit/recordatorios.test.ts` (11 pruebas) y `tests/unit/email.test.ts` (7 pruebas): reglas de 24 h/2 h con reloj falso, sin correo, textos, reintentos/backoff, adaptador Resend y `401`/`503` de la ruta. `tests/integration/recordatorios.test.ts` (11 pruebas): programación e idempotencia, Gratis sin correo, umbrales, cancelación anula pendientes, envío único con `enviado_en`, backoff 5/15/60 y fallo no bloqueante, fallo no reintentable, concurrencia con `SKIP LOCKED` y dos procesamientos simultáneos sin duplicados, ruta `401`/`200` sin PII, job en `cron.job` y privilegios de roles.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (127/127 en 15 archivos), `npm run test:db` (117/117 en 12 archivos), `npm run test:e2e` (11/11), `npm run build` y `npm run format:check` en verde. Diseño en `docs/FASE-13-DISEÑO.md`.
- [ ] Pendiente bloqueado por entorno: envío real de correo en staging y verificación de la llamada HTTP efectiva de `pg_cron`/`pg_net` a la ruta; requieren `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` pública de staging y los secretos `turnoya_app_url`/`turnoya_cron_secret` en Vault. En desarrollo todo se verificó en modo prueba o con adaptador falso, sin correos reales.

### Fase 14 — WhatsApp Cloud API y webhook

- **Objetivo:** enviar confirmación y recordatorios por WhatsApp en planes pagos, procesar botones Confirmar/Cancelar y usar correo como respaldo.
- **Archivos a crear/modificar:** `src/lib/whatsapp.ts`, `src/app/api/webhooks/whatsapp/route.ts`, `src/features/recordatorios/whatsapp.ts`, migraciones para `webhook_events` y estados necesarios, plantillas/parametrización documentada fuera del código, pruebas con fixtures de webhooks y firmas, `.env.example` (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ENABLED` y afines).
- **Dependencias a instalar:** ninguna de npm; se usa `fetch` contra la API de Meta.
- **Cómo verificar:** unitarias de firma `X-Hub-Signature-256` (válida, inválida, ausente) y de mapeo de botones; GET de verificación del webhook; replay del mismo evento no duplica efectos; «Confirmar» registra respuesta sin retroceder estado; «Cancelar» libera el horario y anula el recordatorio de 2 h; fallo de WhatsApp con correo disponible genera correo de respaldo; con `WHATSAPP_ENABLED=false` todo sigue funcionando por correo; prueba real en staging solo si Meta ya aprobó número y plantillas.
- **Qué queda fuera:** envío masivo, marketing, respuestas libres fuera de botones y gestión de conversaciones.

#### Verificación de la Fase 14 - 22 de diciembre de 2026

- [x] Migración `0019_whatsapp.sql` aplicada a `turnoya-dev`, ensayada antes en una transacción revertida. Se corrigieron tres expresiones regulares truncadas, el nombre de la columna `event_id` y el cambio de tipo de retorno de `reclamar_recordatorios`; la cita se bloquea con `FOR UPDATE` al procesar un botón.
- [x] `tests/unit/whatsapp.test.ts` (13) y `tests/integration/whatsapp.test.ts` (15): firma, botones, plantilla, adaptador, canal por plan, reintentos y respaldo, `WHATSAPP_ENABLED=false`, repetición de eventos, cancelación que libera el horario, aislamiento entre negocios y privilegios.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (144/144), `npm run build`, `npm run format:check` y `npm run test:e2e` (11/11) en verde.
- [x] `npm run test:db`: 130/132 en la corrida completa. Los dos fallos (un corte de conexión en `publico.test.ts` y un evento de Realtime que no llegó a tiempo en `agenda.test.ts`) no se repitieron al ejecutar esas suites por separado (4/4 y 13/13).
- [ ] Pendiente externo: envío real, sujeto a la aprobación del número y las plantillas por Meta. Diseño en `docs/FASE-14-DISEÑO.md`.

### Fase 15 — Cancelar y reprogramar desde enlace tokenizado

- **Objetivo:** el cliente gestiona su cita sin cuenta mediante un enlace opaco recibido por correo o WhatsApp.
- **Archivos a crear/modificar:** `src/app/(publico)/[slug]/cita/[token]/page.tsx`, `src/features/reservas/gestion.ts`, RPC `cancelar_cita_publica` y `reprogramar_cita_publica` en migraciones, plantillas de mensajes con enlace, notificación al dueño por correo y evento en la app, pruebas de integración/E2E.
- **Dependencias a instalar:** ninguna.
- **Cómo verificar:** E2E con enlace de modo prueba: cancelar libera el horario, anula recordatorios y avisa al dueño; reprogramar ocupa el nuevo horario, libera el anterior y recalcula recordatorios; no se puede reprogramar al pasado, a un hueco ocupado ni a un profesional no habilitado; conflicto concurrente se rechaza sin dejar datos a medias; token inválido, revocado o vencido no permite acciones; una cita atendida no se cancela; no se puede usar el token de un negocio en otro.
- **Qué queda fuera:** lista de espera, sincronización con Google Calendar y reprogramación automática por el negocio.

#### Verificación de la Fase 15 - 22 de diciembre de 2026

- [x] Migración `0020_gestion_cita.sql` aplicada a `turnoya-dev`, ensayada antes en una transacción revertida.
- [x] `tests/unit/gestion.test.ts` (5) y `tests/integration/gestion.test.ts` (10): cancelar, reprogramar, recálculo de avisos, destinos inválidos, dos citas que compiten por un hueco, tokens inválidos o de otro negocio, límite de intentos, correo al dueño y RLS. `tests/e2e/gestion-cita.spec.ts`: enlace, cambio de hora, cancelación y avisos en la agenda.
- [x] `npm run lint`, `npm run typecheck` y `npm run test` (149/149) en verde. Integración y E2E pasan por completo entre la corrida general y la repetición de lo que agotó el tiempo.
- [x] Se ampliaron los tiempos límite de integración (90 s) y E2E (30 s por espera): la base remota tardaba 350-390 ms por consulta y varias pruebas correctas no cabían en los límites anteriores. No se cambió ninguna aserción existente.
- [ ] Pendiente externo: envío real de los correos, igual que en la Fase 13. Diseño en `docs/FASE-15-DISEÑO.md`.

### Fase 16 — PWA instalable y agenda sin conexión

- **Objetivo:** instalar la app en el celular, cargar el shell con mala conexión y consultar la agenda del día ya cargada.
- **Archivos a crear/modificar:** `public/manifest.webmanifest`, iconos en `public/icons/`, configuración de Serwist y service worker (`src/app/sw.ts` o equivalente según versión), `next.config.*`, página offline, `src/lib/offline/agendaCache.ts`, integración en agenda y cierre de sesión, pruebas manuales/E2E de offline.
- **Dependencias a instalar:** paquetes oficiales de Serwist para Next.js (verificar nombres exactos y compatibilidad con la versión de Next.js y el modo de build instalado; no están listados en el documento y no se fija versión aquí).
- **Cómo verificar:** build de producción con service worker activo; Lighthouse móvil reconoce la app como instalable; con red desactivada tras una visita, el shell carga y el dueño ve la agenda de hoy en modo solo lectura con indicador offline; al cerrar sesión se borra la caché de agenda; un segundo usuario en el mismo dispositivo no ve datos del primero; no se cachean páginas privadas ni respuestas de API en caché compartida.
- **Qué queda fuera:** push, sincronización en segundo plano y edición offline.

#### Compatibilidad de Serwist - 22 de diciembre de 2026

- Probado `@serwist/turbopack@9.6.0` en una copia aparte; no se instaló en el proyecto. Compila y responde con `next start`, pero con `cacheComponents` la ruta del service worker queda dinámica y su paquete de despliegue no incluye `sw.ts` ni `esbuild`, así que fallaría en Vercel.
- Decisión del usuario: service worker propio, sin dependencias.

#### Verificación de la Fase 16 - 22 de diciembre de 2026

- `test:pwa` 2/2 sobre el build de producción: Chrome la considera instalable, la agenda de hoy se lee sin red, cerrar sesión borra la copia, una segunda cuenta no ve datos de la primera y la caché solo contiene `/offline` y archivos estáticos.
- Unitarias 185/185; E2E de agenda, autenticación, datos personales y equipo 7/7; lint, tipos y build correctos.
- Lighthouse ya no evalúa la instalación; se usó `Page.getInstallabilityErrors` de Chrome. Falta probar en teléfonos reales.

### Fase 17 — Notificaciones push del dueño

- **Objetivo:** el dueño recibe push por nueva reserva, cancelación y reprogramación, si dio permiso.
- **Archivos a crear/modificar:** manejadores push en el service worker, `src/app/api/push/suscribir/route.ts` (o Server Action), `src/features/notificaciones/*`, `src/lib/push.ts`, migración de `push_subscriptions` y cola de salida push, procesamiento en cron, integración con eventos de cita, pruebas con adaptador simulado, `.env.example` (claves VAPID).
- **Dependencias a instalar:** librería Web Push compatible con el service worker; **no está definida en el documento**, hay que elegirla y verificar compatibilidad antes de instalar. No inventar nombre ni versión. En Supabase, `pg_cron` ya está operativo.
- **Cómo verificar:** permiso solicitado solo tras acción explícita del dueño; suscripción válida recibe push de prueba; reserva/cancelación/reprogramación generan un solo push por evento; suscripción caducada (404/410) se elimina; sin permiso no hay error; cola con reintentos; limitación documentada en iOS (requiere app instalada); pruebas no envían push real.
- **Qué queda fuera:** push para staff o clientes finales, mensajería dentro de la app y preferencias avanzadas por tipo.

#### Verificación de la Fase 17 - 22 de diciembre de 2026

- `0024_push.sql` ensayada con reversión y aplicada a `turnoya-dev`.
- Unitarias 189/189; integración completa 176/176, incluidas las 7 de push; `test:pwa` 3/3; E2E de acceso, reserva, gestión, plan y marketing 8/8; lint, tipos, formato y build correctos.
- El cifrado de `web-push` se comprobó descifrando un mensaje localmente. No se ha enviado ninguno real: faltan las claves VAPID y un teléfono.

### Fase 18 — Planes, límites y estado de suscripción

- **Objetivo:** una única lógica de derechos por plan, aplicada en servidor y visible en el panel.
- **Archivos a crear/modificar:** `src/config/planes.ts` (consolidado), `src/features/suscripcion/{derechos.ts,esquemas.ts,queries.ts,actions.ts}`, componentes de plan y uso, `src/app/(dashboard)/ajustes/plan/page.tsx`, ajustes en equipo, reservas, recordatorios y reportes para usar `obtenerDerechos`, migración si faltan campos de suscripción, pruebas unitarias/E2E.
- **Dependencias a instalar:** ninguna.
- **Cómo verificar:** unitarias con reloj falso para límites y estados (`prueba`, `activa`, `gracia`, `vencida`, `cancelada`), corte de mes en Bogotá, 30/31 citas, profesionales 1/2/8 y canales por plan; E2E: Gratis bloquea el profesional adicional y la cita 31 con mensaje claro; llamar acciones directamente también falla; cambiar plan en base de datos cambia los derechos sin reiniciar la app; reportes y marca personalizada quedan restringidos a Pro.
- **Qué queda fuera:** checkout, cobros, webhooks de pago y facturación electrónica.

#### Verificación de la Fase 18 - 22 de diciembre de 2026

- [x] Migración `0021_plan_efectivo.sql` aplicada a `turnoya-dev`, ensayada antes en una transacción revertida.
- [x] `tests/unit/suscripcion.test.ts` (estados con reloj fijo, corte de mes en Bogotá, 1/2/8 profesionales, canales y marca), `tests/integration/suscripcion.test.ts` (7: paridad SQL/TypeScript, cita 31, plan vencido, cambio de plan sin reiniciar, marca solo Pro) y `tests/e2e/suscripcion.spec.ts`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (160/160) y `npm run build` en verde. Integración: se repitieron las suites que usan las funciones recreadas; E2E: suscripción, público, equipo y gestión (4/4).
- [x] Las suites `gestion`, `recordatorios`, `whatsapp`, `reservas`, `clientes`, `equipo` y `constraints` comparten la cola global de recordatorios y no se pueden correr en paralelo entre sí. `npm run test:db` ya las corre en serie.
- [ ] La restricción de reportes a Pro se cierra en la Fase 20. Diseño en `docs/FASE-18-DISEÑO.md`.

### Fase 19 — Pasarela de pagos, prueba gratuita y webhook

- **Objetivo:** cobrar suscripciones recurrentes en COP con una pasarela elegida, gestionar prueba de 14 días, gracia de 5 días y estados.
- **Archivos a crear/modificar:** `src/lib/pagos.ts` (adaptador), `src/app/api/webhooks/pagos/route.ts`, `src/features/suscripcion/pagos/*`, páginas/acciones de checkout y cancelación, migración de campos de pasarela si faltan, pruebas con eventos simulados y prueba de extremo a extremo en modo sandbox.
- **Dependencias a instalar:** SDK oficial de la pasarela elegida solo si se decide usarlo; si la API es por HTTP, sin dependencia npm. **Antes de empezar:** elegir Wompi o Mercado Pago y verificar suscripción recurrente en COP, prueba gratuita, firma de webhook, cancelación y tarifas vigentes. Stripe y otros países quedan fuera.
- **Cómo verificar:** sandbox: iniciar prueba, pagar Básico/Pro, renovación, pago fallido → 5 días de gracia → degradación a Gratis, cancelación al final del periodo; webhook con firma inválida devuelve error; evento repetido no duplica cobro ni cambio de estado; estados de suscripción y límites reflejan el pago; ningún secreto de pasarela llega al cliente.
- **Qué queda fuera:** otros países/monedas, Stripe, facturación electrónica/DIAN, planes anuales y cupones.

#### Verificación de la Fase 19 - 22 de diciembre de 2026

- [x] Pasarela elegida: Wompi. Migración `0023_pagos.sql` ensayada con ROLLBACK y aplicada a `turnoya-dev`.
- [x] `tests/integration/pagos.test.ts` 12/12 con Wompi simulado: prueba, renovación, gracia, cancelación, cron simultáneo, respuesta perdida, eventos repetidos y aislamiento.
- [x] `tests/unit/pagos.test.ts` 9/9 y `tests/e2e/pagos.spec.ts` 1/1.
- [ ] Pendiente: repetir en el sandbox real de Wompi (requiere cuenta de comercio) y confirmar tarifas y precios. Diseño en `docs/FASE-19-DISEÑO.md`.

### Fase 20 — Reportes

- **Objetivo:** el dueño ve ingresos, clientes frecuentes e inasistencia por periodo, con gráficos ligeros y accesibles.
- **Archivos a crear/modificar:** `src/app/(dashboard)/reportes/page.tsx`, `src/features/reportes/{queries.ts,agregaciones.ts}`, `src/components/charts/*`, pruebas unitarias de agregación, integración de RLS y E2E.
- **Dependencias a instalar:** ninguna de gráficos: SVG/CSS y `motion` ya instalado; si se quisiera una librería de charts, es dependencia nueva a aprobar.
- **Cómo verificar:** dataset fijo con totales conocidos; unitarias de límites de día/mes/semana en Bogotá; canceladas no suman ingresos ni entran al denominador de inasistencia; solo citas `atendida` con `precio_final` suman; filtros de periodo; carga diferida del bloque de gráficos; staff y otro negocio no acceden; E2E de dueño con datos sembrados.
- **Qué queda fuera:** comisiones/nómina, exportación a Excel/PDF, contabilidad y pronósticos.

#### Verificación de la Fase 20 - 22 de diciembre de 2026

- [x] `tests/unit/reportes.test.ts` (8), `tests/integration/reportes.test.ts` (3: totales, corte de mes, staff, otro negocio y plan) y `tests/e2e/reportes.spec.ts`.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (168/168) y `npm run build` en verde. Sin migraciones ni dependencias nuevas. Diseño en `docs/FASE-20-DISEÑO.md`.

### Fase 21 — Landing, precios, onboarding guiado y pulido UX

- **Objetivo:** captación y activación: landing, precios, guía de configuración y calidad móvil/accesibilidad.
- **Archivos a crear/modificar:** `src/app/(marketing)/page.tsx`, `precios/page.tsx`, componentes de marketing, checklist de onboarding en el panel, estados vacíos y de error, `src/components/motion/PageTransition.tsx` si se usa, ajustes de accesibilidad y estilos, pruebas E2E y revisión Lighthouse.
- **Dependencias a instalar:** ninguna adicional; si se quiere automatizar accesibilidad con axe, es una dependencia nueva a aprobar y se prueba manualmente mientras tanto.
- **Cómo verificar:** Lighthouse móvil >90 en landing, `/[slug]` y `/[slug]/reservar` sobre build de producción; sin scroll horizontal a 360 px; botones y áreas táctiles ≥44 px; navegación por teclado y foco visible en los flujos principales; contraste correcto; `prefers-reduced-motion` respetado; una cuenta nueva ve checklist y puede completar configuración en menos de 10 minutos; E2E de humo de todos los enlaces.
- **Qué queda fuera:** blog, SEO avanzado, campañas pagadas, contenido legal definitivo (Fase 22) y traducciones.

#### Verificación de la Fase 21 - 22 de diciembre de 2026

- [x] Lighthouse móvil sobre build de producción local: 100 en rendimiento y accesibilidad en `/`, `/precios`, `/[slug]` y `/[slug]/reservar`.
- [x] `tests/unit/activacion.test.ts` y `tests/e2e/marketing.spec.ts` (enlaces, 44 px, sin desborde a 360 px, 404 y guía). Regresión E2E de agenda, acceso y marketing: 8/8.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (170/170) y `npm run build` en verde.
- [ ] Pendiente: medir con personas que la configuración toma menos de 10 minutos y repasar el teclado a mano. Diseño en `docs/FASE-21-DISEÑO.md`.

### Fase 22 — Cumplimiento legal y borrado de datos

- **Objetivo:** cumplir Ley 1581 de 2012 en los flujos reales: autorización, privacidad, eliminación y tratamiento de datos.
- **Archivos a crear/modificar:** páginas de política de privacidad y términos, textos de autorización y casillas en reserva/onboarding, registro de consentimiento (fecha, versión, origen), acciones para eliminar/anonymizar cliente y solicitar eliminación de cuenta/negocio, migración de campos de consentimiento si faltan, pruebas.
- **Dependencias a instalar:** ninguna; revisión legal humana recomendada (no es una dependencia npm).
- **Cómo verificar:** la reserva no se crea sin autorización de datos; el consentimiento queda registrado con versión y fecha; el dueño puede eliminar/anonymizar un cliente sin romper citas históricas ni reportes agregados; la eliminación de negocio/cuenta desactiva acceso y programa el borrado según política; enlaces de privacidad visibles en reserva, landing y panel; pruebas de RLS tras anonimización.
- **Qué queda fuera:** asesoría jurídica formal, contratos con encargados y transferencias internacionales más allá de documentar proveedores.

#### Verificación de la Fase 22 - 22 de diciembre de 2026

- [x] Migración `0022_datos_personales.sql` ensayada con ROLLBACK y aplicada a `turnoya-dev`.
- [x] `tests/integration/datos-personales.test.ts` 5/5. Regresión de integración: 157/157, repitiendo aparte una prueba corregida.
- [x] E2E de datos personales, acceso, equipo, horarios, servicios, landing, clientes, página pública y agenda: 15/15, repitiendo aparte dos pruebas corregidas.
- [x] `npm run lint`, `npm run typecheck`, `npm run test` (172/172) y `npm run build` en verde.
- [ ] Pendiente: revisión jurídica de los textos y datos del responsable en `src/config/legal.ts`. Diseño en `docs/FASE-22-DISEÑO.md`.

### Fase 23 — Observabilidad, CI, despliegue y beta

- **Objetivo:** operar con visibilidad, desplegar a producción y cerrar el MVP con pruebas de regresión.
- **Archivos a crear/modificar:** configuración de Sentry y PostHog con consentimiento y sin PII, `.github/workflows/ci.yml` (lint, typecheck, unitarias, build; integración/E2E según secretos disponibles), documentación de despliegue y variables en Vercel/Supabase, checklist de beta, correcciones de hallazgos, `README.md` y `AGENTS.md` actualizados.
- **Dependencias a instalar:** SDK oficial de Sentry para Next.js y SDK de PostHog para el cliente, con nombres exactos y versión según documentación vigente al instalar; cuenta y proyecto en ambos servicios.
- **Cómo verificar:** CI verde en un pull request; errores de servidor y cliente visibles en Sentry con PII scrubbed; eventos de producto solo con consentimiento; E2E completo contra staging (registro → configuración → reserva pública → agenda → recordatorio simulado → cancelación); smoke test en producción; backups de Supabase activos; alertas de fallos de cron/webhooks; checklist de beta con 5-10 negocios reales.
- **Qué queda fuera:** funcionalidades posteriores al lanzamiento (lista de espera, paquetes/bonos, reseñas, Google Calendar, anticipos, multi-sede).

#### Avance de la Fase 23 - 22 de diciembre de 2026

- Hecho: CI, guía de despliegue, Sentry y PostHog. Sentry se probó contra un receptor local con la base caída: llegaron los fallos de servidor y navegador y el latido del cron, sin datos personales.
- Unitarias 193/193, E2E completo 19/19, `test:pwa` 4/4, integración afectada 76/76 y build correcto.
- Falta: CI en GitHub, cuentas reales, producción, prueba en teléfonos y beta. La fase sigue abierta.

## 6. Orden y dependencias

- **Cadena crítica:** Fase 0 → 1 → 2 → 3 → 4 → 5/6/7 → 8 → 9 → 10 → 11 → 13 → 14 → 15.
- **Fases que pueden posponerse sin bloquear la cadena:** 12 (clientes) después de 10; 16 y 17 (PWA/push) después de 11; 18–19 (planes/pagos) antes de abrir cobros reales; 20 (reportes) y 21 (landing/pulido) antes de beta; 22–23 antes de producción.
- **Puertas de decisión:** si Fase 2 no logra RLS estricta con el rol de runtime, detenerse y resolverlo. Si `pg_cron`/`pg_net` no está disponible en el plan de Supabase, decidir sustituto antes de Fase 13. Si no hay pasarela elegida y verificada, no iniciar Fase 19. Si Serwist no es compatible con el build instalado, no iniciar Fase 16 hasta resolver compatibilidad.
- **Definición de terminado de cada fase:** código y migraciones versionados; pruebas indicadas pasando; sin secretos ni PII en logs; `npm run lint`, `npm run typecheck`, `npm run test` y `npm run build` verdes (más `test:db` o `test:e2e` cuando aplique); `AGENTS.md` actualizado si cambian comandos o convenciones.

## 7. Decisiones que quedan para su fase (no bloquean empezar)

1. Pasarela de pago colombiana (Wompi o Mercado Pago) y suscripción recurrente: antes de Fase 19.
2. Resuelto: `web-push@4.0.0`. Faltan las claves VAPID de producción.
3. Resuelto: Serwist se descartó y la Fase 16 usa un service worker propio.
4. SDK o HTTP directo para Resend: antes de Fase 13 (propuesta: HTTP directo).
5. Base de pruebas separada: en Fase 2 la prueba desde cero se ejecutó con autorización expresa sobre `turnoya-dev` reiniciando solo `public`, `private` y `drizzle`. Antes de CI/E2E se decidirá si se crea un proyecto o base de staging/pruebas separada.
