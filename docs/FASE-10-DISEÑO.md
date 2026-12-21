# Diseño Fase 10 - Reserva transaccional, límite de intentos y confirmación

> Cierre de la Fase 10 sobre `turnoya-dev` (PostgreSQL 17), 21 de diciembre de 2026. Las tablas siguen cerradas a `anon`: la escritura pública entra por RPC `SECURITY DEFINER` con `search_path = ''` y permisos mínimos.

## 1. Alcance

- RPC transaccional `public.crear_reserva_publica(...)` que valida negocio, servicio, profesional, horario, cupo del plan, consentimiento y límite de intentos; asigna profesional concreto para «cualquiera»; inserta cliente y cita; emite token de confirmación; y devuelve un resultado de dominio sin lanzar excepciones por errores esperados.
- Tabla `public.rate_limits` para contadores por negocio y clave anonimizada en ventanas fijas.
- RPC pública `public.cita_publica_por_token(p_slug, p_token)` para leer la cita confirmada sin PII de clientes.
- Endpoint `POST /api/publico/[slug]/reservas` con validación Zod, hash de IP, respuestas `201`/`200`/`4xx`/`429` y cabecera `Retry-After`.
- Formulario de datos del cliente y autorización de tratamiento de datos en el wizard, reintento con la misma clave de idempotencia y redirección a la confirmación.
- Página `/[slug]/confirmacion/[token]` y descarga `.ics` en `/api/citas/[token]/calendario` con token aleatorio opaco.
- Migraciones `0014_rate_limits.sql` (Drizzle) y `0015_reserva_publica.sql` (SQL personalizada), aplicadas a `turnoya-dev`.
- Queda fuera: envío real de correo/WhatsApp, agenda del panel y cancelar/reprogramar desde enlace.

## 2. Decisiones de implementación

### Esquema y permisos

- `public.rate_limits` tiene `business_id` (FK a `businesses`), `clave`, `ventana_inicio`, `contador`, `creado_en`, `actualizado_en`, unicidad `(business_id, clave, ventana_inicio)` y checks de clave no vacía y contador no negativo. RLS activa, sin privilegios para `anon`, `app_runtime` ni `PUBLIC`; `authenticated` solo tiene `SELECT` con política `rate_limits_select_owner` (solo el dueño lee sus contadores). Las escrituras las hacen funciones privilegiadas.
- Las tablas de negocio conservan sus privilegios cerrados para `anon`; el permiso de esquema `public` para `anon` ya existía desde la Fase 9.

### `crear_reserva_publica`

- Firma con 11 parámetros: `slug`, `servicioId`, `miembroId` (nulo = «cualquiera»), `inicio`, nombre/teléfono/correo del cliente, `autorizaDatos`, `autorizaWhatsapp`, `idempotencia` y `clave_limite`.
- `clave_limite` debe ser un hash SHA-256 hexadecimal de 64 caracteres; la IP nunca se guarda en claro. El servidor la construye con `construirClaveLimite(slug, ip)` (`src/features/reservas/rate-limit.ts`) usando `createHash("sha256")` sobre `slug|ip` normalizado.
- Orden de validaciones y operaciones:
  1. Negocio por slug normalizado; si no existe, `negocio_no_encontrado`.
  2. Validación de idempotencia (8–128 caracteres) y formato de `clave_limite`; si falla, `datos_invalidos` sin consumir intento.
  3. Límite de intentos: 10 intentos por ventana fija de 15 minutos por negocio + clave, con upsert atómico en `rate_limits`. El intento 11 devuelve `demasiados_intentos` con `reintentarEnSegundos`. El consumo ocurre antes de las validaciones de cliente para que los intentos inválidos también cuenten, y la RPC no lanza excepciones en errores esperados para que el incremento no se revierta.
  4. Consentimiento obligatorio (`consentimiento_requerido`), nombre 1–120 caracteres, teléfono con patrón `^\+57[0-9]{10}$` (`telefono_invalido`) y correo opcional válido (`datos_invalidos`).
  5. Servicio activo del negocio (`servicio_no_disponible`).
  6. Horario local de Bogotá: minuto exacto, antelación mínima, rango de días, pertenencia a un tramo semanal del profesional y alineación con `slot_interval_min`; también bloqueos. Si no cumple, `horario_no_disponible` salvo conflicto de exclusión, que devuelve `conflicto_horario`.
  7. Advisory lock transaccional por negocio (`pg_advisory_xact_lock` con hash de `reservas:<business_id>`) para serializar cupo, idempotencia y asignación.
  8. Idempotencia: si ya existe una cita del negocio con la misma `idempotency_key`, devuelve la misma cita con `repetida: true` y emite un token de confirmación nuevo. El endpoint responde `200` en ese caso y `201` en creación nueva.
  9. Cupo del plan: `private.limite_citas_mes_plan(text)` devuelve 30 para `gratis` y `NULL` (ilimitado) para `basico`/`pro`; sin fila en `subscriptions` se asume `gratis`. Cuenta citas del negocio con `estado <> 'cancelada'` y `creado_en` dentro del mes calendario local de Bogotá; al alcanzar el límite devuelve `cupo_plan`. Una cita cancelada libera cupo.
  10. Si se pidió profesional concreto, valida que sea del negocio, activo, atendible y tenga el servicio asignado; si no, `profesional_no_disponible`.
  11. Candidatos para «cualquiera»: miembros activos y atendibles con el servicio asignado, ordenados por menor carga de minutos del día local (citas no canceladas) y desempate por `id`; el bucle prueba cada candidato hasta insertar o agotar.
  12. Inserción de cliente con `ON CONFLICT (business_id, telefono)`: actualiza nombre, conserva correo existente si el nuevo es nulo, y acumula consentimientos con `OR`. Inserción de cita con estado inicial `confirmada`, origen `publico`, snapshot de servicio/duración/precio y `idempotency_key`.
  13. La protección contra dobles reservas es la restricción de exclusión `appointments_sin_solapamiento_excl` sobre `(member_id, tstzrange(inicio, fin))` para citas no canceladas. La RPC captura `exclusion_violation` (`23P01`) por candidato y continúa con el siguiente elegible; si ninguno pudo, devuelve `conflicto_horario` (o `horario_no_disponible`/`profesional_no_disponible` según el caso). No se hace comprobación previa de solapamiento.
  14. Token de confirmación: `private.emitir_token_confirmacion` genera dos UUID sin guiones (32 bytes en hex, 64 caracteres), guarda solo SHA-256 en `appointment_tokens` con propósito `confirmacion`, y devuelve el texto plano una única vez. Expira en `greatest(ahora + 90 días, inicio + 7 días)`. La cita se inserta y el token se emite en la misma transacción.
- La RPC devuelve JSONB con códigos de dominio: `negocio_no_encontrado`, `datos_invalidos`, `consentimiento_requerido`, `telefono_invalido`, `servicio_no_disponible`, `profesional_no_disponible`, `horario_no_disponible`, `conflicto_horario`, `cupo_plan`, `plan_no_disponible`, `demasiados_intentos`. El mapeo a HTTP y mensajes en español vive en `ERRORES_RESERVA` (`src/features/reservas/reserva.ts`).
- Permisos: `REVOKE ALL` de `PUBLIC`, `anon`, `authenticated`, `app_runtime`; `GRANT EXECUTE` solo a `anon`. Las funciones `private.*` (`limite_citas_mes_plan`, `consumir_limite_intentos`, `emitir_token_confirmacion`) no son ejecutables por roles de la app.

### Lectura por token y `.ics`

- `public.cita_publica_por_token(p_slug, p_token)` es `SECURITY DEFINER`, `STABLE`, `search_path = ''`, `EXECUTE` solo `anon`. Normaliza el token a minúsculas, busca por `token_hash = sha256(token)`, valida propósito `confirmacion`, no revocado y no expirado. Con `p_slug` no nulo exige que el token pertenezca a ese negocio; con `p_slug = NULL` sirve para el `.ics` porque el token es único globalmente.
- La respuesta solo incluye negocio (nombre y slug), servicio (nombre, duración, precio), profesional, inicio, fin y estado; nunca nombre, teléfono, correo ni identificadores internos del cliente.
- `src/features/reservas/calendario.ts` genera el `.ics` con código propio (sin dependencias): RFC 5545 con `BEGIN:VCALENDAR`/`VEVENT`, `DTSTART`/`DTEND` en UTC, `STATUS:CONFIRMED`, resumen con servicio y negocio, y sin incluir el token ni PII del cliente. `nombreArchivoIcs(slug)` produce `cita-<slug>.ics` saneado. El endpoint responde `Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: attachment`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer` y `X-Content-Type-Options: nosniff`; token inválido o cita inexistente devuelve `404`.

### API y wizard

- `POST /api/publico/[slug]/reservas` valida slug con `esSlugPublicoValido`, parsea JSON y valida con `esquemaCrearReserva` (Zod). Los errores de formato responden `400` con código `solicitud_invalida`. Calcula IP desde cabeceras (`obtenerIpCliente`), construye la clave hash y llama a `crearReservaPublica` con `conAnonimo`. `Cache-Control: no-store` en todas las respuestas; `429` incluye `Retry-After`.
- `src/features/reservas/schemas.ts` centraliza `esquemaCrearReserva`, `normalizarTokenConfirmacion` (64 hex en minúsculas) y los esquemas de cliente; `src/lib/telefono.ts` normaliza teléfonos colombianos a `+57` + 10 dígitos.
- `ReservaWizard.tsx` añade el paso de resumen con React Hook Form + Zod: nombre, teléfono (`inputMode="tel"`), correo opcional (`inputMode="email"`), checkbox obligatorio de autorización de datos y checkbox opcional de WhatsApp. La clave de idempotencia se genera una vez por intento en estado (no en `ref`) y se reutiliza en reintentos; los errores de red o de validación muestran `Alert` con acciones de reintento. Al confirmar redirige a `/[slug]/confirmacion/[token]`.
- La página de confirmación (`src/app/(publico)/[slug]/confirmacion/[token]/page.tsx`) es servidor, valida el token y muestra servicio, profesional, fecha/hora en Bogotá, duración, precio, estado, enlace `.ics`, enlace para reservar otra cita y volver al negocio; token inválido devuelve `404`. Exporta `instant = false`.
- La disponibilidad pública y la reserva comparten las mismas reglas de horario, bloqueos, antelación y rango; el paso «Cualquiera» resuelve un `member_id` concreto y el resumen muestra el profesional asignado.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/reservas.test.ts`: normalización de teléfonos colombianos, validaciones Zod de la solicitud de reserva, construcción de la clave de límite (SHA-256, 64 hex, independiente de espacios), normalización del token y generación/estructura del `.ics` sin datos personales ni token.

### Integración (`npm run test:db`)

- `tests/integration/reservas.test.ts`:
  - Crea una cita confirmada con snapshot, cliente normalizado y token aleatorio; el token no se guarda en claro.
  - Rechaza datos inválidos de cliente, consentimiento, servicio, profesional y claves inválidas sin agotar el límite.
  - Dos o más clientes concurrentes sobre el mismo horario y profesional: exactamente uno confirma y el resto recibe `conflicto_horario`.
  - Con «cualquiera», los intentos concurrentes se reparten entre profesionales elegibles (asignación concreta y carga balanceada) o fallan si ya no hay cupo.
  - Reintento con la misma idempotencia devuelve la misma cita con `repetida: true` y un token nuevo.
  - El intento 11 desde la misma IP/slug en la ventana responde `demasiados_intentos`; la API HTTP devuelve `429` con `Retry-After`.
  - En plan Gratis la cita 31 del mes local de Bogotá se rechaza con `cupo_plan`; las canceladas y las del mes anterior no cuentan; cancelar libera cupo.
  - La confirmación por token respeta slug, expiración y revocación; no devuelve PII ni identificadores internos; el `.ics` se genera correctamente.
  - Permisos: `anon` solo puede ejecutar `crear_reserva_publica` y `cita_publica_por_token`; las tablas y funciones `private.*` siguen cerradas.
- `tests/integration/rls.test.ts`: cubre la tabla `rate_limits` (RLS activa, sin privilegios de escritura para la app, solo el dueño lee sus contadores).
- `tests/integration/publico.test.ts` y `tests/e2e/soporte.ts`: limpieza de `rate_limits` entre pruebas.

### E2E (`npm run test:e2e`)

- `tests/e2e/publico.spec.ts`: a 360×800, sin sesión, recorre servicio → profesional («Cualquiera») → día → hora → resumen; comprueba que la autorización de datos es obligatoria, que no hay scroll horizontal, que la reserva redirige a `/[slug]/confirmacion/[token]` con token de 64 hex, que la confirmación muestra los datos de la cita sin PII del cliente, que el `.ics` responde con cabeceras y contenido correctos sin token ni PII, que un token inválido devuelve `404` y que la disponibilidad pública sigue sin filtrar datos de clientes.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (84 pruebas en 11 archivos), `npm run test:db` (90 pruebas en 9 archivos), `npm run test:e2e` (6 pruebas), `npm run build` y `npm run format:check` en verde.
- Migraciones `0014_rate_limits.sql` y `0015_reserva_publica.sql` aplicadas a `turnoya-dev`.
- Pendientes heredados (no bloquean la Fase 11): invitación real con `SUPABASE_SERVICE_ROLE_KEY`, Google OAuth manual, correo/Auth para CI/staging.
- Fase 11 y posteriores no iniciadas al cerrar esta fase.
