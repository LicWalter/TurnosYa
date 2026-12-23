# Fase 23 — Observabilidad y lanzamiento

Sentry (`@sentry/nextjs@11.29.0`) para fallos y PostHog (`posthog-js@1.467.7`) para el uso del panel. Aprobados el 22 de diciembre de 2026. Sin sus variables no se cargan. El despliegue está en `docs/DESPLIEGUE.md`.

## Sentry

- `src/instrumentation.ts` recoge los fallos no controlados del servidor; `src/instrumentation-client.ts` y `src/app/error.tsx`, los del navegador.
- Casi todo el código captura sus errores y responde un mensaje. Esos no llegarían a Sentry: se envían con `registrarFallo(codigo, error)` en reservas, gestión de citas, pagos, webhooks y cron.
- El cron envía un latido (`turnoya-recordatorios`). Sentry avisa si llega con error o deja de llegar.
- Sentry 11 recoge cookies, cabeceras y cuerpos por defecto. `OPCIONES_SENTRY` lo apaga y `limpiarEvento` reconstruye cada evento con una lista cerrada de campos. Los textos pasan por `limpiarTexto`, que oculta correos, teléfonos, tokens y los parámetros que Drizzle añade a sus errores.
- Solo errores: sin trazas, sesiones ni grabación de pantalla.
- Con `SENTRY_AUTH_TOKEN` en el build se suben los mapas de código y no quedan publicados. Si la subida falla, el despliegue sigue.

## PostHog

- Solo en el panel y solo para el dueño. Se pregunta una vez; la respuesta se cambia en Ajustes y se guarda por usuario en cada navegador. Sin un «sí» no se descarga la librería.
- Único evento: `seccion_vista`, con el primer tramo de la ruta. Un evento nuevo se añade a `EventosAnalitica` y a `filtrarEvento`; las propiedades nuevas, a `PROPIEDADES`.
- Identificador anónimo, sin perfil. Se borra al cerrar sesión o retirar el permiso, así que la misma persona puede contar varias veces.

## Ajustes en las cuentas

- Sentry: activar «Prevent Storing of IP Addresses» y crear las alertas.
- PostHog: activar «Discard client IP data».

Ambos servicios ven la IP al recibir la petición; estos ajustes evitan que la guarden.

## Pendiente

Producción, cuentas y beta: ver `docs/DESPLIEGUE.md`. La integración y E2E siguen fuera de CI hasta tener una base de pruebas separada.
