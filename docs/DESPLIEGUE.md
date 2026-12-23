# Despliegue y beta

Nada de esto se ha ejecutado todavía: es la lista para hacerlo.

## 1. Antes de publicar

- [ ] Completar `RESPONSABLE` en `src/config/legal.ts` y revisar con un abogado `/privacidad` y `/terminos`.
- [ ] Confirmar los precios de `src/config/precios.ts`: con `PAGOS_ENABLED=true` son lo que se cobra.
- [ ] Abrir el comercio en Wompi, repetir en el sandbox los casos de `docs/FASE-19-DISEÑO.md` y registrar la URL de eventos `/api/webhooks/pagos`. Sin esto se publica con `PAGOS_ENABLED` vacío.
- [ ] Crear un proyecto de Supabase de producción, distinto de `turnoya-dev`, con copias de seguridad activas.
- [ ] Definir el SMTP de Supabase Auth: el integrado limita los envíos por hora.
- [ ] Verificar el dominio de envío en Resend.
- [ ] Verificar el negocio y el número en Meta, y aprobar las plantillas de `docs/PLANTILLAS-WHATSAPP.md`. Sin esto se publica con `WHATSAPP_ENABLED` vacío y todo sale por correo.

## 2. Base de datos

1. Aplicar las migraciones con `MIGRATION_DATABASE_URL` de producción: `npm run db:migrate`.
2. Asignar contraseña a `app_runtime` y usarlo en `DATABASE_URL` (pooler, puerto 6543).
3. En Vault, crear `turnoya_app_url` (URL pública, sin `/api`) y `turnoya_cron_secret` (igual a `CRON_SECRET`).
4. Comprobar los jobs: `select jobname, schedule, active from cron.job;` debe mostrar `turnoya-recordatorios` y `turnoya-purga-negocios`.

## 3. Vercel

Variables de `.env.example`, con estas diferencias:

| Variable                                                                                                           | Producción                        |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `APP_URL`                                                                                                          | URL pública con `https`           |
| `MIGRATION_DATABASE_URL`                                                                                           | No se configura: la app no la usa |
| `INVITACIONES_MODO_PRUEBA`, `CORREOS_MODO_PRUEBA`, `WHATSAPP_MODO_PRUEBA`, `PAGOS_MODO_PRUEBA`, `PUSH_MODO_PRUEBA` | Vacías                            |
| `CRON_SECRET`                                                                                                      | Aleatoria, de 32 caracteres o más |

Sentry: crear el proyecto y poner `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` y `SENTRY_PROJECT`. PostHog: `POSTHOG_KEY` y, si el proyecto está en Europa, `POSTHOG_HOST`. En ambos, activar la opción de no guardar direcciones IP (ver `docs/FASE-23-DISEÑO.md`).

Para los avisos push, crear claves propias de producción con `npx web-push generate-vapid-keys`.

En Supabase Auth, la URL del sitio y las de retorno (`/auth/callback`, `/auth/confirm`) deben usar el dominio público.

## 4. Comprobación tras publicar

- [ ] Registro, confirmación de correo y creación del negocio.
- [ ] Reserva desde un celular, con su correo de confirmación.
- [ ] La cita aparece en la agenda sin recargar.
- [ ] Cancelar desde el enlace y ver el aviso.
- [ ] Instalar la app en un Android y un iPhone, activar los avisos y recibir el de una reserva.
- [ ] `select status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;` sin fallos, y `select status_code from net._http_response order by created desc limit 10;` con `200`.
- [ ] En Sentry, el monitor `turnoya-recordatorios` recibe un latido cada 5 minutos y tiene alerta por correo.
- [ ] Lighthouse móvil sobre el dominio público.

## 5. Beta

- [ ] De 5 a 10 negocios. Anotar cuánto tardan en configurarse (meta: menos de 10 minutos) y en reservar (menos de 60 segundos).
- [ ] Revisar cada semana citas perdidas, avisos fallidos y dudas repetidas.

## Integración continua

`.github/workflows/ci.yml` corre formato, lint, tipos, unitarias y build, sin secretos. `test:db` y `test:e2e` siguen siendo manuales: usan `turnoya-dev`, y dos ejecuciones a la vez se estorbarían. Para automatizarlas hace falta una base de pruebas separada.
