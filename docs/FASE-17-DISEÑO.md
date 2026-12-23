# Fase 17 — Avisos push al dueño

El dueño recibe un aviso en su dispositivo cuando un cliente reserva, cancela o cambia su cita. Usa `web-push@4.0.0`, aprobada el 22 de diciembre de 2026.

## Flujo

1. En `/ajustes`, «Activar avisos» pide permiso, crea la suscripción del navegador y la guarda con `registrar_push`. El permiso nunca se pide solo.
2. Se envía un aviso de prueba en el momento. Si falla, no queda activado.
3. Una reserva pública (trigger en `appointments`) o un cambio del cliente (trigger en `notifications`) crea una fila en `push_deliveries` por dispositivo. Sin dispositivos no crea nada.
4. El cron de recordatorios la procesa (`procesarPush`). Puede tardar hasta 5 minutos.

## Envío

- Bloqueo atómico, máximo 4 intentos y esperas de 5/15/60 minutos, como los recordatorios.
- Un envío interrumpido se cierra sin repetirse.
- Con 404 o 410 se borra el dispositivo y sus envíos pendientes.
- Los envíos terminados se borran a los 30 días.

## Seguridad y privacidad

- `push_subscriptions` y `push_deliveries` tienen RLS sin políticas ni privilegios: solo se usan por RPC. El negocio sale de la sesión.
- El navegador entrega la dirección de envío, así que el servidor solo llama a los servicios de Google, Mozilla, Apple y Microsoft (`esEndpointPushValido`).
- El aviso no lleva datos del cliente, porque se ve con la pantalla bloqueada.
- Cerrar sesión o llegar a `/login` anula la suscripción (`limpiarDispositivo`). Un navegador pertenece a una sola cuenta y cada cuenta guarda hasta 10.

## Configuración

Crear las claves una sola vez con `npx web-push generate-vapid-keys` y ponerlas en `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`. Sin las tres, la sección no aparece en Ajustes. Cambiarlas obliga a cada dueño a desactivar y volver a activar los avisos.

`web-push@4` no publica tipos; `src/lib/web-push.d.ts` declara solo lo que se usa.

## Límites

- iPhone: solo con la app agregada a la pantalla de inicio (iOS 16.4 o posterior).
- `next dev` no registra el service worker; se prueba con `npm run build` y `npm run test:pwa`.
- Las pruebas simulan el alta en el navegador y no envían avisos. Falta recibir uno real en un teléfono.
- Fuera de alcance: avisos al staff o a clientes y preferencias por tipo.
