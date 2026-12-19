# Diseño Fase 4 - Autenticación, onboarding y shell del panel

> Cierre de la Fase 4 sobre `turnoya-dev` (PostgreSQL 17), 19 de diciembre de 2026. Las migraciones `0000`-`0006` no se editaron; se añadieron `0007_crear_negocio_inicial.sql` y `0008_bloqueo_alta_negocio.sql`, aplicadas con `npm run db:migrate`.

## 1. Alcance

- Clientes de Supabase para navegador y servidor con `@supabase/ssr`.
- Proxy de Next.js 16 (`src/proxy.ts`, equivalente a middleware) para refrescar la sesión y redirigir lo básico.
- Rutas `/login`, `/registro`, `/auth/callback`, `/onboarding` y shell protegido del panel (`/agenda` y placeholders de `clientes`, `servicios`, `equipo`, `reportes` y `ajustes`).
- Server Actions de registro, inicio de sesión, Google OAuth, cierre de sesión y creación inicial del negocio.
- RPC `public.crear_negocio_inicial(text, text)` para alta atómica de negocio + miembro dueño + suscripción Gratis.
- Pruebas unitarias (slug, validaciones, errores de base de datos), de integración (RPC, RLS y concurrencia) y E2E en viewport móvil 360×800.
- Fuera de la fase: CRUD de servicios, equipo, horarios, reservas, recuperación de contraseña más allá del flujo estándar de Supabase y Google OAuth real (no configurado en `turnoya-dev`).

## 2. Sesión y autorización

### Clientes de Supabase

- `src/lib/supabase/config.ts`: lee `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `APP_URL` (valor por defecto `http://localhost:3000` sin barra final).
- `src/lib/supabase/client.ts`: `createBrowserClient` para componentes de navegador; en esta fase solo se usa para Auth.
- `src/lib/supabase/server.ts`: `createServerClient` con cookies de `next/headers`. Si un Server Component intenta escribir cookies se ignora porque el proxy refresca la sesión antes de renderizar.
- No se agregó `service_role` ni cliente de administración en esta fase. Todas las lecturas de dominio pasan por `conUsuario` (rol `authenticated`, claims y RLS).

### Proxy de Next.js 16

- `src/proxy.ts` reemplaza a `middleware.ts` en la versión instalada de Next.js 16.
- Llama a `supabase.auth.getUser()` para refrescar la sesión.
- Sin usuario redirige `/onboarding`, `/agenda`, `/clientes`, `/servicios`, `/equipo`, `/reportes` y `/ajustes` a `/login?next=<ruta>`.
- Con usuario redirige `/login` y `/registro` a `/agenda`.
- No autoriza permisos ni consulta la membresía: eso ocurre en servidor en cada página protegida.

### Verificación en servidor

- `obtenerUsuarioActual` (`src/features/auth/queries.ts`) usa `getUser()` (no `getSession()`) y deriva el nombre de `user_metadata.nombre` con respaldo en la parte local del correo.
- `requerirUsuarioActual` redirige a `/login` sin sesión.
- `obtenerContextoNegocio` (`src/features/negocio/queries.ts`) consulta la membresía activa y el negocio mediante `conUsuario` y RLS; `requerirContextoNegocio` redirige a `/onboarding` si la cuenta no tiene negocio.
- `/onboarding` exige sesión y redirige a `/agenda` si el usuario ya tiene negocio. El layout de `(dashboard)` exige sesión y contexto de negocio.
- `src/app/auth/callback/route.ts` intercambia el código PKCE por una sesión y solo redirige a rutas internas sanitizadas con `rutaInternaSegura`.

### Mensajes de error y Google OAuth

- Las Server Actions validan con Zod (`esquemaRegistro`, `esquemaInicioSesion`, `esquemaNegocio`) y devuelven errores tipados por campo; no exponen mensajes internos de Auth.
- El registro devuelve un mensaje genérico cuando hay que confirmar correo para no revelar si el correo ya estaba registrado. El inicio de sesión distingue `email_not_confirmed` y responde `Demasiados intentos...` ante `429`/`over_request_rate_limit`.
- `GOOGLE_AUTH_ENABLED` es una bandera de servidor: el botón de Google solo se muestra con el valor `true`. En `turnoya-dev` el proveedor Google no está habilitado, por lo que la prueba manual queda pendiente hasta configurarlo.

## 3. Slugs y RPC de alta inicial

### Lista única de slugs

- `src/config/slugs.ts` contiene `SLUGS_RESERVADOS`, `normalizarSlug`, `esSlugReservado` y los límites 3-48.
- `normalizarSlug` quita tildes, pasa a minúsculas, colapsa caracteres no alfanuméricos en un solo guion, recorta extremos y limita a 48 caracteres.
- `src/lib/validaciones.ts` normaliza antes de validar y rechaza slugs reservados con el mensaje correspondiente. La RPC no duplica la lista porque la app no usa PostgREST.

### Migración 0007 (`crear_negocio_inicial`)

- Firma `public.crear_negocio_inicial(p_nombre text, p_slug text) RETURNS uuid`, `SECURITY DEFINER`, `search_path = ''`.
- Deriva el usuario de `auth.uid()`; sin claim lanza `28000` (`no_autenticado`).
- Valida nombre de 2 a 80 caracteres (`22023`, `nombre_invalido`) y slug con `^[a-z0-9]+(-[a-z0-9]+)*$` de 3 a 48 caracteres (`22023`, `slug_invalido`).
- Toma el nombre del miembro dueño de `raw_user_meta_data->>'nombre'`, con respaldo en la parte local del correo y luego `Dueño`.
- Si el usuario ya tiene una membresía activa lanza `P0001` (`ya_tiene_negocio`).
- Inserta `businesses` (violación única de slug -> `P0001`, `slug_en_uso`), `members` (`owner`, `es_atendible = true`, `activo = true`) y `subscriptions` (`gratis`, `prueba`) en la misma transacción.
- Privilegios: `EXECUTE` revocado a `PUBLIC`, `anon`, `authenticated` y `app_runtime`, y otorgado solo a `authenticated`. Al invocarse desde `conUsuario` corre con el rol efectivo `authenticated` y `auth.uid()` del claim.

### Migración 0008 (bloqueo de concurrencia)

- Dos llamadas concurrentes del mismo usuario podrían pasar ambas la comprobación de membresía activa antes de insertar. La migración `0008_bloqueo_alta_negocio.sql` reemplaza la función (sin cambiar firma ni privilegios) agregando `pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0))` al inicio.
- El bloqueo se libera al terminar la transacción; la segunda llamada espera, detecta la membresía recién creada y falla con `P0001` (`ya_tiene_negocio`).
- `members.estado_invitacion` del dueño conserva el valor por defecto `pendiente`; los valores definitivos y su uso se resolverán en la Fase 6.

## 4. Panel y navegación

- `src/app/(dashboard)/layout.tsx` envuelve el panel en `<Suspense>` por `cacheComponents` y verifica la sesión antes de renderizar.
- `Sidebar` se muestra desde `lg`; `Header` muestra nombre y slug del negocio; `BottomNav` fija en móvil las secciones Agenda, Clientes, Servicios y Más.
- «Más» abre una hoja inferior (`Sheet`) con Equipo, Reportes, Ajustes y Cerrar sesión (Server Action que cierra sesión y redirige a `/login`).
- `/agenda` muestra el negocio y el enlace `/slug` con datos de `data-testid`; las demás rutas son placeholders con `PlaceholderSeccion`. Los objetivos táctiles son de al menos 44 px y no hay scroll horizontal a 360 px.
- Los formularios usan React Hook Form + `zodResolver` y estado controlado con `useWatch`; las animaciones o transiciones propias de esta fase son de CSS/Tailwind.

## 5. Pruebas

### Unitarias (`npm run test`)

- 4 archivos, 15 pruebas: `validaciones.test.ts` (slugs, registro, inicio de sesión y rutas internas seguras), `errores.test.ts` (`leerErrorBd` prioriza el error real de Postgres sobre el envoltorio de Drizzle), `config.test.ts` y `smoke.test.ts`.
- `leerErrorBd` fue corregido para recorrer la cadena `cause` completa y preferir mensaje/código/restricción más profundos.

### Integración (`npm run test:db`)

- 4 archivos, 52 pruebas. `onboarding.test.ts` aporta 11 casos: alta atómica con defaults, aislamiento entre dueños A/B, rechazo de segundo negocio, rollback por slug duplicado, ocho entradas inválidas (`22023`), `anon` (`42501`), `app_runtime` directo (`42501`), sin claim (`28000`), privilegios de ejecución solo para `authenticated`, denegación de `INSERT` directo a `businesses` y concurrencia de dos altas del mismo usuario.
- La prueba de concurrencia abre dos conexiones de runtime, ejecuta la RPC en paralelo y comprueba que solo una confirma, la otra recibe `P0001 ya_tiene_negocio` y queda un único miembro y una única suscripción.

### E2E (`npm run test:e2e`)

- `playwright.config.ts` levanta `next dev` en el puerto 3000 con `APP_URL`, viewport 360×800, un worker y `reuseExistingServer` fuera de CI; carga `.env.local` con `process.loadEnvFile`.
- **Decisión de siembra:** `turnoya-dev` tiene `mailer_autoconfirm = false` y el SMTP integrado de Supabase limita los envíos; además `@example.com` es rechazado por Auth (`email_address_invalid`). Para no depender de correos reales ni agotar la cuota, los tests crean usuarios de Auth directamente en la base de DESARROLLO con `MIGRATION_DATABASE_URL` (`tests/e2e/soporte.ts`), replicando las filas de `auth.users` y `auth.identities` (tokens como cadena vacía y contraseña con `extensions.crypt`), y confirman el correo por SQL cuando el caso lo requiere. Al final se eliminan solo los usuarios y negocios creados por el test.
- Casos cubiertos: validación del formulario de registro, inicio de sesión rechazado mientras el correo no está confirmado, confirmación y acceso a `/onboarding`, propuesta de slug normalizado, creación del negocio, llegada a `/agenda`, recarga conservando sesión, navegación móvil sin scroll horizontal, cierre de sesión y bloqueo posterior del panel; usuario sin negocio redirigido a onboarding y sin acceso a datos del negocio ajeno.
- **No cubierto automáticamente:** envío real del correo de confirmación y enlace del callback desde el registro. Queda como decisión pendiente definir la configuración de Auth/SMTP para staging/CI (o un mecanismo de confirmación administrativo aprobado) antes de ampliar los E2E. La siembra SQL solo es válida contra la base de desarrollo.

## 6. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run build` y `npm run format:check` en verde.
- `npm run test`: 15/15. `npm run test:db`: 52/52. `npm run test:e2e`: 2/2.
- `turnoya-dev` quedó sin usuarios, negocios, miembros ni suscripciones residuales tras las pruebas.
- Dependencias nuevas con versión exacta y `--save-exact`: `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `react-hook-form`, `@hookform/resolvers` y `@playwright/test` (desarrollo). Chromium instalado para Playwright.

## 7. Decisiones pendientes registradas

1. `members.estado_invitacion` del dueño queda en `pendiente`: definir valores y flujo en la Fase 6.
2. Configuración de correo/Auth para E2E en CI o staging (o alternativa aprobada) antes de automatizar el registro completo con confirmación.
3. Google OAuth: habilitar proveedor en Supabase y credenciales para la prueba manual en desarrollo.
