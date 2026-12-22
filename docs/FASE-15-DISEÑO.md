# Fase 15 - Diseño: cancelar y reprogramar desde el enlace

## Flujo

1. Cada aviso (correo o WhatsApp) genera un token de 64 hex y guarda solo su SHA-256 con propósito `gestion`. El enlace es `<APP_URL>/<slug>/cita/<token>`. Sin una `APP_URL` válida, el aviso sale sin enlace.
2. La página `/[slug]/cita/[token]` muestra la cita sin datos personales. La confirmación de la reserva también enlaza a ella con su propio token.
3. `POST /api/publico/[slug]/gestion` recibe `{ accion, token, ... }`. El token va en el cuerpo para no quedar en los registros de acceso de la API.

## Base de datos (`0020_gestion_cita.sql`)

- `cita_gestion_por_token`, `cancelar_cita_publica` y `reprogramar_cita_publica`: `SECURITY DEFINER`, solo `anon`.
- `private.autorizar_gestion_cita` centraliza negocio, límite de intentos (10 cada 15 minutos, separado del de reservas), token, bloqueo por negocio y bloqueo de la cita.
- Reprogramar actualiza la misma cita y conserva servicio, duración y precio. Si la restricción de exclusión rechaza el cambio, la cita queda intacta.
- `private.reprogramar_recordatorios` anula los pendientes y vuelve a programar confirmación, 24 h y 2 h.
- `registrar_token_gestion` reemplaza a `registrar_token_whatsapp` y sirve para ambos canales.
- `notifications`: avisos al dueño, visibles en `/agenda` y a la vez cola de correo (4 intentos; 5, 15 y 60 minutos). RLS solo del dueño, que únicamente puede cambiar `leida_en`.

## Reglas

- Solo se gestiona una cita `confirmada` que aún no ha empezado. El plan no define una antelación mínima para cancelar, así que no se exige.
- Reprogramar respeta antelación mínima, días máximos, horario, paso y bloqueos. No consume cupo del plan.
- Se avisa al dueño si cancela el cliente (enlace o botón de WhatsApp), no si cancela el propio negocio.
- La disponibilidad pública cuenta la cita actual como ocupada, por lo que la página no ofrece horas que se crucen con ella, aunque la RPC sí las acepta.
