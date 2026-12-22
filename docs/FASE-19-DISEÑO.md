# Fase 19 - Diseño: cobro de suscripciones con Wompi

> Probado con Wompi simulado. Falta ejecutarlo contra el sandbox real, que necesita una cuenta de comercio. Con `PAGOS_ENABLED` vacío no se ofrece ningún pago.

## Por qué así

Wompi no tiene un producto de «suscripciones»: ofrece fuentes de pago (una tarjeta tokenizada) y cobros sobre ellas. El calendario, los reintentos y la gracia los lleva TurnoYa. Se usa por HTTP, sin SDK (`src/lib/pagos.ts`).

## Reglas

| Caso                                | Resultado                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Prueba                              | 14 días, una vez por negocio y sin tarjeta. Si no agrega una, pasa a Gratis |
| Tarjeta durante la prueba           | Se guarda y se cobra al terminar la prueba                                  |
| Sin periodo vigente                 | Se cobra en el momento y el mes empieza ese día                             |
| Renovación                          | Se cobra al vencer; el mes nuevo empieza donde acabó el anterior            |
| Cobro fallido                       | 5 días de gracia con un intento diario; después, Gratis                     |
| Cambio entre Básico y Pro ya pagado | Se aplica en la siguiente renovación, sin prorrateo                         |
| Cancelar                            | Sin más cobros; el plan sigue hasta la fecha pagada y se olvida la tarjeta  |
| Negocio en eliminación              | No se cobra                                                                 |

## Recorrido

1. El widget de Wompi captura la tarjeta en su dominio y envía `payment_source_token` a `POST /api/suscripcion/tarjeta`. TurnoYa nunca ve el número. La ruta comprueba el origen, la sesión y que sea el dueño.
2. `guardar_fuente_pago` guarda el id de la fuente en `subscriptions.id_pasarela`.
3. `subscription_payments` registra el cobro antes de llamar a Wompi, con una referencia única.
4. El resultado llega por la respuesta, por el webhook o por la consulta del cron. Los tres terminan en `resolver_cobro`, que es idempotente.

## Que no se cobre dos veces

- Solo puede haber un cobro pendiente por negocio (índice único parcial).
- Si se pierde la respuesta, el reintento usa la misma referencia y Wompi rechaza las repetidas. El cobro queda pendiente hasta que se conozca su resultado; no se abre otro.
- Por la misma razón, un cobro que Wompi recibió y del que nunca llegue noticia bloquea los siguientes. Se ve como `pendiente` sin `transaccion_id` y se resuelve a mano desde el panel de Wompi.

## Webhook

`POST /api/webhooks/pagos` verifica el checksum. La firma no cubre la referencia, así que el evento solo sirve de aviso: estado, monto y referencia se consultan en la API. Un evento repetido no cambia nada (`webhook_events`).

## Permisos

Las RPC de pagos solo las ejecuta `pagos_worker` (`conPagos`). No se conceden a `authenticated`: se podrían llamar por PostgREST para activar un plan sin pagar. El dueño solo lee sus filas.

## Por confirmar en el sandbox

- Si `POST /transactions` con `payment_source_id` exige también `acceptance_token` o `payment_method.type`: las páginas de Wompi no coinciden.
- El checksum de los eventos: la firma de integridad reproduce el ejemplo oficial, pero el checksum de ejemplo de la página de eventos no sale de los pasos que ella misma describe.
- Que el evento traiga `signature` y `timestamp` en la raíz del cuerpo.
- Tarifas, monto mínimo y si el comercio tiene habilitadas las fuentes de pago.

## Fuera de alcance o por decidir

- Nequi, facturación electrónica, planes anuales y cupones.
- Devoluciones: se hacen en Wompi. La anulación queda registrada, pero no cambia el plan.
- Cancelar borra el id de la fuente en TurnoYa; no la anula en Wompi.
- El dueño ve el cobro fallido en el panel; no se le envía un correo.
