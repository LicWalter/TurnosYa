# TurnoYa

Agenda de citas y recordatorios para negocios de servicios en Colombia.

Las fases 1 a 16 y 18 a 22 incluyen la base del proyecto, la base de datos con RLS estricta, el
acceso de dueños con registro, inicio de sesión, onboarding y shell protegido del panel, la
gestión de servicios (crear, listar, editar y activar/desactivar con duración y precio), la
gestión del equipo (miembros, roles, servicios asignados, límite de profesionales por plan e
invitaciones por correo), los horarios de atención y bloqueos por profesional (tramos
semanales por día en hora local de Colombia y bloqueos guardados como instantes UTC), el
motor de disponibilidad (huecos reservables, antelación, límite de días y selección
determinista de «cualquiera»), la página pública de reservas por slug con su wizard móvil y
la reserva transaccional con cupo de plan, límite de intentos, confirmación por token y
descarga `.ics`, la agenda del panel en tiempo real con vistas diaria y semanal,
actualización optimista de estados, precio final al atender, Realtime con RLS y
animaciones que respetan `prefers-reduced-motion`, y los clientes del negocio con búsqueda
por nombre o teléfono, historial de citas, consentimientos y notas privadas editables solo
por el dueño, y los recordatorios por correo (confirmación, 24 h y 2 h antes) con cola
atómica, reintentos con backoff, cancelación al cerrar la cita y procesamiento cada 5
minutos mediante `pg_cron`/`pg_net` y Supabase Vault. En planes pagos los avisos salen por
WhatsApp si el cliente lo autorizó, con botones Confirmar/Cancelar y correo de respaldo. El cliente puede cancelar o cambiar la
hora desde un enlace sin crear cuenta, y el dueño recibe el aviso. También están los límites
por plan, los reportes, la landing con precios, y la política de privacidad con registro de
consentimientos y borrado de clientes y negocios.
Las funcionalidades posteriores llegan en fases posteriores.

## Desarrollo local

Entorno verificado con Node.js 26.13.1 y npm 11.20.0. Usa npm y conserva
`package-lock.json` para reproducir las versiones del proyecto.

```sh
npm ci
npm run dev
```

Abre [localhost:3000](http://localhost:3000). El diseño se verifica desde
360 px de ancho. El acceso, onboarding y panel requieren `.env.local` con las
variables de Supabase y la base migrada (`npm run db:migrate`).

## Comandos

| Comando                | Función                                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| `npm run dev`          | Inicia Next.js en desarrollo.                                            |
| `npm run lint`         | Revisa el código con ESLint.                                             |
| `npm run typecheck`    | Genera los tipos de rutas de Next.js y comprueba TypeScript.             |
| `npm test`             | Ejecuta las pruebas unitarias una vez, sin red ni base de datos.         |
| `npm run test:watch`   | Repite las pruebas al cambiar archivos.                                  |
| `npm run test:db`      | Ejecuta las pruebas de integración contra la base de desarrollo.         |
| `npm run test:e2e`     | Ejecuta Playwright en móvil (360×800); levanta `next dev` si hace falta. |
| `npm run test:pwa`     | Prueba la app sin conexión; requiere `npm run build` antes.              |
| `npm run format`       | Aplica Prettier.                                                         |
| `npm run format:check` | Comprueba el formato sin escribir archivos.                              |
| `npm run build`        | Genera la compilación de producción.                                     |
| `npm start`            | Sirve la compilación de producción.                                      |

Las pruebas de integración y E2E usan la base de desarrollo configurada en
`.env.local`; nunca producción. La E2E siembra usuarios de Auth por SQL con
`MIGRATION_DATABASE_URL` porque la confirmación de correo está activa y no se
envían correos reales en pruebas.

## Estructura

- `src/app/` contiene las rutas, el diseño raíz y los estilos de Tailwind.
- `src/app/(auth)/` agrupa login y registro; `src/app/onboarding/` el alta del negocio; `src/app/(dashboard)/` el panel protegido y `src/app/auth/callback/` el callback de Auth.
- `src/components/ui/` queda reservado para los componentes de shadcn/ui; `src/components/layout/` contiene la navegación del panel.
- `src/config/`, `src/features/` y `src/lib/` separan configuración, módulos de producto y utilidades.
- `src/proxy.ts` refresca la sesión de Supabase (equivalente a middleware en Next.js 16).
- `tests/unit/`, `tests/integration/` y `tests/e2e/` contienen Vitest, integración con base de desarrollo y Playwright.

## Entorno

`.env.example` contiene solo nombres. Mantén los valores reales en
`.env.local`, excluido de Git. Verifica la exclusión con
`git check-ignore -v .env.local` antes de escribir valores locales.
Solo la URL pública y la clave publicable de Supabase usan el prefijo
`NEXT_PUBLIC_`. Las credenciales de administración, las conexiones de base de
datos y las banderas de servidor (como `GOOGLE_AUTH_ENABLED`) son exclusivas
del servidor.

Las migraciones viven en `supabase/migrations/` y se aplican solo a desarrollo
con `npm run db:migrate`. Consulta [el plan](PLAN-IMPLEMENTACION.md),
[las reglas del proyecto](AGENTS.md) y los documentos de diseño en `docs/`
antes de empezar una fase.

### Recordatorios por correo y cron

En desarrollo y pruebas, `CORREOS_MODO_PRUEBA=true` simula el envío de correos sin
llamar a Resend. La ruta `POST /api/cron/recordatorios` exige
`Authorization: Bearer <CRON_SECRET>` y procesa un lote de la cola `reminders`.
El job `turnoya-recordatorios` de `pg_cron` se ejecuta cada 5 minutos y llama a esa
ruta a través de `pg_net` leyendo los secretos `turnoya_app_url` y
`turnoya_cron_secret` de Supabase Vault. Para habilitar envíos reales en staging o
producción se configuran `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET`, una
`APP_URL` pública y ambos secretos en Vault, sin `CORREOS_MODO_PRUEBA=true`. El
detalle está en [el diseño de la Fase 13](docs/FASE-13-DISEÑO.md).

### WhatsApp

Con `WHATSAPP_ENABLED` distinto de `true`, todos los avisos salen por correo. En
desarrollo, `WHATSAPP_MODO_PRUEBA=true` simula el envío sin llamar a Meta. El webhook
`/api/webhooks/whatsapp` verifica la firma de Meta y procesa los botones. Las plantillas
que hay que aprobar están en [PLANTILLAS-WHATSAPP](docs/PLANTILLAS-WHATSAPP.md) y el
detalle en [el diseño de la Fase 14](docs/FASE-14-DISEÑO.md).
