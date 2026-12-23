# Plantillas de WhatsApp de TurnoYa

Estas plantillas se crean y aprueban en Meta Business Manager. El código solo usa su nombre, su idioma y el orden de los parámetros; si el texto aprobado cambia el orden, el mensaje saldrá mal.

| Aviso          | Nombre por defecto         | Variable para cambiarlo           |
| -------------- | -------------------------- | --------------------------------- |
| Confirmación   | `turnoya_confirmacion`     | `WHATSAPP_PLANTILLA_CONFIRMACION` |
| 24 horas antes | `turnoya_recordatorio_24h` | `WHATSAPP_PLANTILLA_24H`          |
| 2 horas antes  | `turnoya_recordatorio_2h`  | `WHATSAPP_PLANTILLA_2H`           |

Idioma por defecto: `es_CO` (`WHATSAPP_IDIOMA_PLANTILLA`). Debe ser exactamente el código aprobado en Meta.

## Parámetros del cuerpo (en este orden)

1. `{{1}}` nombre del cliente
2. `{{2}}` nombre del negocio
3. `{{3}}` servicio
4. `{{4}}` profesional
5. `{{5}}` fecha y hora, por ejemplo `01/04/2030, 10:00 (hora de Colombia)`
6. `{{6}}` enlace para cancelar o cambiar la hora

## Botones de respuesta rápida (en este orden)

1. `Confirmar`, con payload `confirmar:<token>`
2. `Cancelar`, con payload `cancelar:<token>`

El token es opaco, de 64 caracteres hexadecimales y distinto en cada envío.

## Texto sugerido

- **Confirmación:** Hola {{1}}, tu cita en {{2}} quedó confirmada. Servicio: {{3}}. Profesional: {{4}}. Fecha: {{5}}. Para cancelar o cambiar la hora: {{6}}. Gracias.
- **24 horas:** Hola {{1}}, te recordamos tu cita de mañana en {{2}}. Servicio: {{3}}. Profesional: {{4}}. Fecha: {{5}}. ¿Nos confirmas tu asistencia? Para cambiar la hora: {{6}}. Gracias.
- **2 horas:** Hola {{1}}, tu cita en {{2}} es en unas 2 horas. Servicio: {{3}}. Profesional: {{4}}. Fecha: {{5}}. Si no puedes asistir: {{6}}. Gracias.

## Límites

- Las respuestas de texto libre se ignoran; solo se procesan los dos botones.
- El envío real se prueba en staging cuando Meta apruebe el número y las plantillas.
- En Meta se configura como Callback URL `<APP_URL>/api/webhooks/whatsapp`, el Verify Token igual a `WHATSAPP_VERIFY_TOKEN` y la suscripción al campo `messages`.
