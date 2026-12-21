# Diseño Fase 13 - Recordatorios por correo y pg_cron

> Cierre de la Fase 13 sobre `turnoya-dev` (PostgreSQL 17), 21 de diciembre de 2026. La cola de recordatorios vive en `public.reminders` con RLS del dueño; el procesamiento automático usa un rol interno sin login ni privilegios sobre tablas y `pg_cron` + `pg_net` con secretos en Supabase Vault.

## 1. Alcance

- Programar en la reserva pública tres correos: confirmación inmediata, recordatorio de 24 h antes y recordatorio de 2 h antes.
- Reglas de programación: el aviso de 24 h solo se crea si faltan 24 h o más respecto al instante de la reserva y se programa para `inicio - 24 h`; el de 2 h solo si faltan 2 h o más y se programa para `inicio - 2 h`; la confirmación se programa para el instante de la reserva. Sin correo del cliente no se crea ninguna fila.
- Procesar la cola cada 5 minutos con `pg_cron` en Supabase mediante `pg_net`, llamando a `POST /api/cron/recordatorios` con `Authorization: Bearer <CRON_SECRET>`.
- Reintentos con backoff y bloqueo atómico (`FOR UPDATE SKIP LOCKED`), sin duplicar envíos; un fallo individual no bloquea el resto del lote.
- Cancelar los recordatorios pendientes cuando la cita deja de estar `confirmada` (cancelada, atendida o no asistió).
- Adaptador de Resend por `fetch` (sin SDK ni dependencias npm nuevas) con modo de prueba (`CORREOS_MODO_PRUEBA=true`) que no realiza llamadas de red.
- Queda fuera: WhatsApp, enlaces de gestión en el correo, push y envío real en pruebas/desarrollo.

## 2. Decisiones de implementación

### Migración `0018_recordatorios.sql`

- No se editó ninguna migración aplicada; `0018_recordatorios.sql` se agregó con su entrada `idx: 18` en `supabase/migrations/meta/_journal.json` y se aplicó a `turnoya-dev` con `npm run db:migrate`.
- Extensiones: guardas idempotentes `CREATE EXTENSION IF NOT EXISTS` para `pg_cron`, `pg_net` y `supabase_vault` (ya habilitadas en Supabase).
- Rol interno `recordatorios_worker`: `NOLOGIN NOINHERIT NOBYPASSRLS`, otorgado a `app_runtime` con `INHERIT FALSE, SET TRUE`. Solo tiene `USAGE` sobre el esquema `public`; no tiene privilegios de tabla. `src/lib/db/tenant.ts` agrega `conRecordatorios`, que abre una transacción con `SET LOCAL ROLE recordatorios_worker`, sin claims de usuario. No se usa el rol de migración ni `service_role` en runtime.
- Trigger `appointments_cancelar_recordatorios` (`AFTER UPDATE OF estado` en `public.appointments`): ejecuta `private.cancelar_recordatorios_al_cerrar_cita()` (`SECURITY DEFINER`, `search_path = ''`) y pasa a `cancelado` (con `proximo_intento = NULL`) las filas en `programado`, `procesando` o `fallido` cuando la cita sale de `confirmada`. Es `SECURITY DEFINER` porque el `staff` puede cerrar sus citas y `reminders` está restringida al dueño.
- Cola mediante funciones `SECURITY DEFINER` con `search_path = ''`, `EXECUTE` revocado de `PUBLIC`, `anon`, `authenticated` y `app_runtime`, y concedido solo a `recordatorios_worker`:
  - `public.reclamar_recordatorios(p_ahora, p_limite DEFAULT 20)`: cancela pendientes de citas no confirmadas, cierra como `fallido` filas `procesando` estancadas más de 15 minutos sin reenviarlas, y reclama hasta `p_limite` (máx. 100) filas `programado` de canal `correo`, vencidas por `programado_para` y `proximo_intento`, de citas `confirmada`, con `FOR UPDATE SKIP LOCKED`. Las marca `procesando` y suma `intentos`; devuelve solo los datos necesarios para armar el correo (incluido el correo del cliente y el nombre del profesional).
  - `public.marcar_recordatorio_enviado(p_id, p_ahora)`: pasa de `procesando` a `enviado`, fija `enviado_en` y limpia `proximo_intento`/`ultimo_error`.
  - `public.marcar_recordatorio_fallido(p_id, p_error, p_proximo_intento)`: vuelve a `programado` con `proximo_intento` o queda en `fallido` si `p_proximo_intento` es `NULL`; recorta `ultimo_error` a 200 caracteres.
  - `public.marcar_recordatorio_omitido(p_id, p_motivo)`: pasa de `procesando` a `omitido` (por ejemplo, correo inválido).
- `private.disparar_recordatorios()` (`SECURITY DEFINER`, `search_path = ''`, sin `EXECUTE` para los roles de la app): lee los secretos `turnoya_app_url` y `turnoya_cron_secret` de `vault.decrypted_secrets`; si falta alguno devuelve `NULL` sin llamar a `pg_net`; si están, hace `net.http_post` a `<APP_URL>/api/cron/recordatorios` con `Authorization: Bearer <secreto>`, `Content-Type: application/json` y timeout de 15 s.
- Job idempotente `turnoya-recordatorios` en `cron.job`: `cron.schedule('turnoya-recordatorios', '*/5 * * * *', 'SELECT private.disparar_recordatorios();')`. Antes hace `cron.unschedule` si existe. Los secretos no viven en migraciones; se configuran en Vault.
- `public.crear_reserva_publica` se reemplaza conservando firma, lógica y permisos (`EXECUTE` solo `anon`). Solo cuando inserta una cita nueva (no en la repetición idempotente) y si el cliente tiene correo en `customers.correo`, inserta en `public.reminders` con `canal = 'correo'`, `estado = 'programado'`, `intentos = 0`:
  - `confirmacion` en `v_ahora`;
  - `24h` en `v_inicio - 24 h` si `v_inicio >= v_ahora + 24 h`;
  - `2h` en `v_inicio - 2 h` si `v_inicio >= v_ahora + 2 h`.
    El cliente existente conserva su correo si la nueva reserva no lo envía, y la restricción única `(appointment_id, tipo, canal)` evita duplicados.

### Reglas y procesamiento en TypeScript

- `src/features/recordatorios/programar.ts`: `planificarRecordatorios({ inicio, ahora, correo })` replica en puro las reglas de programación con reloj inyectable; sin correo devuelve lista vacía y usa comparaciones `>= 24 h` y `>= 2 h`.
- `src/features/recordatorios/schemas.ts`: Zod para tipos (`confirmacion`, `24h`, `2h`), canales (`correo`, `whatsapp`), estados y filas devueltas por la cola (`esquemaRecordatorioReclamado`), más `esCorreoValido` (máx. 254 y formato básico) y límites de lote.
- `src/features/recordatorios/canales.ts`: arma asunto y texto en español para cada tipo; la fecha/hora se formatea en hora local de Colombia con `formatearFechaHoraBogota` de `src/lib/fechas.ts`; no incluye enlaces ni datos internos. Si el correo falta o es inválido devuelve `null`.
- `src/features/recordatorios/procesar.ts`:
  - reclama un lote con `conRecordatorios` (máx. 20 por defecto, configurable en 1..100);
  - procesa cada fila de forma aislada: envía con el adaptador de correo, marca `enviado` o calcula el reintento;
  - política de reintentos: máximo 4 intentos totales; fallos reintentables esperan 5, 15 y 60 minutos después de los intentos 1, 2 y 3; el intento 4 o un fallo no reintentable dejan la fila en `fallido` con `proximo_intento = NULL`;
  - un correo inválido se marca `omitido`; una excepción del adaptador se trata como `error_red` reintentable; los errores de una fila no interrumpen el lote;
  - `calcularReintento` es una función pura con `ahora` inyectable para pruebas con reloj falso;
  - el resumen devuelve solo contadores (`reclamados`, `enviados`, `reintentos`, `fallidos`, `omitidos`, `errores`), sin PII.
- `src/lib/email.ts`: adaptador Resend por `fetch` a `https://api.resend.com/emails` con Bearer y timeout de 10 s.
  - `CORREOS_MODO_PRUEBA=true` devuelve éxito simulado sin llamar a `fetch`; es la bandera usada en tests y desarrollo.
  - En modo real, si faltan `RESEND_API_KEY` o `EMAIL_FROM` devuelve `correo_no_configurado` no reintentable.
  - Los errores se resumen en códigos (`error_http_<estado>`, `error_red`) y se clasifican como reintentables (408, 409, 425, 429, 5xx y red) o no; nunca se registran direcciones, cuerpos de respuesta ni secretos.
  - `crearAdaptadorCorreo` permite inyectar `fetchImpl`, credenciales y modo para pruebas unitarias.

### Ruta del cron

- `src/app/api/cron/recordatorios/route.ts` (`POST` únicamente): con `cacheComponents` habilitado en Next.js 16 no se exportan `runtime` ni `dynamic` (el runtime Node.js es el predeterminado y los métodos distintos de `GET` no se cachean); las respuestas llevan `Cache-Control: no-store`.
- Valida `Authorization: Bearer <secreto>` con comparación de tiempo constante (`timingSafeEqual` sobre SHA-256). Sin encabezado o con secreto incorrecto responde `401`; si `CRON_SECRET` no está configurado en el servidor responde `503` sin procesar la cola.
- Con secreto válido ejecuta `procesarRecordatoriosPendientes()` y responde `200` con `{ ok: true, ...contadores }`; errores inesperados responden `500` genérico. Todas las respuestas usan `Cache-Control: no-store` y no exponen correos, teléfonos ni nombres.

### Variables de entorno y Vault

- `.env.example` agrega `CORREOS_MODO_PRUEBA=` y documenta que en producción debe quedar vacía o `false`; ya existían `APP_URL`, `CRON_SECRET`, `RESEND_API_KEY` y `EMAIL_FROM`.
- `playwright.config.ts` define `CORREOS_MODO_PRUEBA=true` y un `CRON_SECRET` de prueba para el servidor E2E.
- Para activar el job en Supabase (staging/producción) se deben crear los secretos en Vault:
  ```sql
  select vault.create_secret('https://tu-app.example', 'turnoya_app_url');
  select vault.create_secret('el-mismo-valor-de-CRON_SECRET', 'turnoya_cron_secret');
  ```
  `turnoya_app_url` es la URL base pública sin `/api`; `turnoya_cron_secret` debe coincidir con `CRON_SECRET` de la app. Mientras falten, `private.disparar_recordatorios()` devuelve `NULL` y no hace peticiones.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/recordatorios.test.ts` (11 pruebas):
  - planificación con reloj falso: sin correo no hay envíos; con 30 h faltantes crea confirmación, 24 h y 2 h con fechas esperadas; 24 h exactas se incluye y 23 h 59 min se omite; 2 h exactas se incluye y menos de 2 h solo deja confirmación;
  - construcción de correos en español, hora de Bogotá, sin enlaces y variantes por tipo; rechazo de correo ausente o inválido;
  - `calcularReintento`: esperas crecientes 5/15/60 minutos, cuarto intento a `fallido` y fallo no reintentable sin reintento;
  - validación Zod de la fila reclamada y rechazo de canal/tipo desconocidos.
- `tests/unit/email.test.ts` (7 pruebas):
  - modo prueba no llama a `fetch`;
  - sin credenciales en modo real devuelve `correo_no_configurado`;
  - llamada real simulada a Resend con URL, método, Bearer, cuerpo y parseo de `id`;
  - clasificación de 429/503 (reintentables), 400 (no reintentable) y error de red;
  - ruta del cron: `401` sin encabezado, con secreto incorrecto o esquema distinto; `503` sin `CRON_SECRET`.

### Integración (`npm run test:db`)

- `tests/integration/recordatorios.test.ts` (11 pruebas sobre `turnoya-dev`):
  - reserva a 4 días con correo crea exactamente confirmación, 24 h y 2 h en `programado`, con `programado_para` correcto e `intentos = 0`; repetir la misma clave de idempotencia no duplica filas; el dueño las ve bajo `conUsuario`;
  - plan Gratis sin correo no crea filas y el procesamiento no reclama ni envía nada;
  - reservas con 2,25–23,5 h crean solo confirmación y 2 h; con menos de 2 h solo confirmación;
  - cancelar la cita con `conUsuario` anula las tres filas (`cancelado`, `proximo_intento NULL`) y el procesamiento posterior no reclama ni envía; `enviado_en` queda `NULL`;
  - procesar envía los tres correos una sola vez, registra `enviado_en` con el reloj inyectado y una segunda ejecución no reclama nada;
  - fallo simulado 503 en un cliente reintenta a los 5, 15 y 60 minutos (intentos 1 a 4) sin bloquear el envío exitoso de otro cliente; el cuarto fallo deja `fallido` con `proximo_intento NULL` y no vuelve a reclamarse; fallo 400 pasa directo a `fallido`;
  - dos conexiones con rol `recordatorios_worker` reclaman en transacciones simultáneas: la primera retiene las filas con `FOR UPDATE SKIP LOCKED` y la segunda recibe cero; dos ejecuciones simultáneas de `procesarRecordatoriosPendientes` envían exactamente 3 correos únicos;
  - `POST /api/cron/recordatorios`: `401` sin secreto o con secreto incorrecto sin tocar la cola; `200` con Bearer correcto y `CORREOS_MODO_PRUEBA=true` procesa en modo prueba; la respuesta no contiene correo, teléfono ni nombre del cliente; repetir devuelve cero;
  - el job `turnoya-recordatorios` existe en `cron.job` con schedule `*/5 * * * *`, comando `SELECT private.disparar_recordatorios();` y `active = true`; `recordatorios_worker` puede ejecutar las funciones de cola, mientras `anon`, `authenticated` y `app_runtime` no; el worker no tiene `SELECT` sobre `reminders` ni `appointments`; `anon` y `authenticated` reciben `42501` al intentar reclamar.
- Las pruebas de RLS, reservas, agenda y resto de la suite siguen pasando sin cambios.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (127 pruebas en 15 archivos), `npm run test:db` (117 pruebas en 12 archivos), `npm run test:e2e` (11 pruebas), `npm run build` y `npm run format:check` en verde.
- Migración `0018_recordatorios.sql` aplicada a `turnoya-dev`; job `turnoya-recordatorios` visible en `cron.job`; privilegios de funciones y ausencia de privilegios de tabla en `recordatorios_worker` verificados.
- **Pendiente bloqueado por entorno:** el envío real de un correo de prueba en staging y la llamada HTTP efectiva de `pg_cron`/`pg_net` a la ruta requieren `RESEND_API_KEY`, `EMAIL_FROM`, una `APP_URL` pública de staging y los secretos `turnoya_app_url`/`turnoya_cron_secret` en Vault. En desarrollo no hay credenciales de Resend ni URL pública, y `tests/integration` usa modo prueba y un adaptador falso; no se enviaron correos reales. Al configurar staging, ejecutar la ruta con `CORREOS_MODO_PRUEBA=false`, verificar la recepción del correo y revisar `cron.job_run_details`/`net._http_response`.
- Fases 14 y posteriores no iniciadas al cerrar esta fase.
