# Fase 14 - Diseño: WhatsApp Cloud API y webhook

## Elección de canal

| Plan         | Autoriza WhatsApp | Canal programado al reservar |
| ------------ | ----------------- | ---------------------------- |
| Básico o Pro | Sí                | WhatsApp                     |
| Básico o Pro | No                | Correo, si lo dejó           |
| Gratis       | Cualquiera        | Correo, si lo dejó           |

La regla vive en `public.crear_reserva_publica` y se replica como función pura en `planificarRecordatorios`. El correo de respaldo no se crea por adelantado: aparece cuando WhatsApp se omite o falla de forma definitiva. Los reintentos son los de la Fase 13 (4 intentos; 5, 15 y 60 minutos).

## Base de datos (`0019_whatsapp.sql`)

- `appointments.respuesta_cliente` (`confirmada`/`cancelada`) y `respondido_en`; `webhook_events.resultado`.
- Rol `webhooks_worker` (`NOLOGIN NOINHERIT NOBYPASSRLS`), sin privilegios de tabla; se adopta con `conWebhooks`.
- `procesar_evento_whatsapp`: registra el evento y aplica el botón en una transacción. Bloquea la cita (`FOR UPDATE`) para no competir con el panel.
- `registrar_token_whatsapp` y `programar_correo_respaldo`: solo `recordatorios_worker`.
- `reclamar_recordatorios` cambia su tipo de retorno, por lo que la migración elimina y vuelve a crear la función.

## Webhook

- `GET` responde `hub.challenge` solo con el token de verificación correcto.
- `POST` valida `X-Hub-Signature-256` sobre el cuerpo crudo antes de tocar la base: `401` sin firma, `403` inválida, `503` sin configurar.
- El `message.id` de Meta hace idempotente cada evento. «Confirmar» solo registra la respuesta; «Cancelar» libera el horario y el trigger existente anula los avisos pendientes. Una cita cerrada no se reabre.
- `webhook_events.payload` guarda solo tipo y acción: sin teléfono ni token.

## Decisiones

- El interruptor global es `WHATSAPP_ENABLED`. `businesses.whatsapp_habilitado` no se usa porque el plan no define su regla.
- Sin dependencias npm: `fetch` y `node:crypto`.
- Si un proceso muere tras reclamar un aviso, este se cierra como `fallido` a los 15 minutos sin reenviarse ni crear respaldo: se prefiere perder un aviso a duplicarlo.

## Pendiente externo

El envío real requiere número y plantillas aprobados por Meta, sus credenciales y una URL pública. Ver `docs/PLANTILLAS-WHATSAPP.md`.
