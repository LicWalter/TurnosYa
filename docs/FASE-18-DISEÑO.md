# Fase 18 - Diseño: planes, límites y estado de suscripción

## Plan contratado y plan efectivo

`subscriptions.plan` guarda lo contratado. Los límites, canales y funciones dependen del **plan efectivo**, que se calcula con el estado y `periodo_actual_fin`:

| Estado                | Con fecha de fin                         | Sin fecha de fin                                  |
| --------------------- | ---------------------------------------- | ------------------------------------------------- |
| `prueba`, `cancelada` | Hasta esa fecha                          | `prueba` sigue vigente; `cancelada` pasa a Gratis |
| `activa`, `gracia`    | Hasta 5 días después (120 horas exactas) | Sigue vigente                                     |
| `vencida`             | Gratis                                   | Gratis                                            |

La regla está en `calcularPlanEfectivo` (`src/features/suscripcion/derechos.ts`) y en `private.plan_efectivo` (`0021_plan_efectivo.sql`). Una prueba de integración compara las dos en 150 combinaciones de plan, estado y borde. Quien cambie una debe cambiar la otra.

No hace falta un proceso que marque suscripciones vencidas para aplicar los límites: se calculan en cada consulta.

## Dónde se aplica

- Equipo: invitar y activar (`obtenerDerechos`) y aceptar invitación (`aceptar_invitacion`).
- Reserva pública: tope de 30 citas y canal de los avisos (`crear_reserva_publica`).
- Reprogramación y envío de recordatorios (`private.reprogramar_recordatorios`, `reclamar_recordatorios`).
- Color de marca: `guardarColorMarca` exige dueño y Pro; `negocio_publico` solo lo devuelve con Pro efectivo.
- Reportes: se restringen en la Fase 20 con `derechos.reportesCompletos`.

## Al bajar de plan

No se borra ni desactiva nada. Un negocio con más profesionales que su nuevo límite los conserva, pero no puede agregar otros. El documento de producto no define una desactivación automática.

## Panel

- `/ajustes`: plan y marca. `/ajustes/plan`: uso del mes y comparación. Solo el dueño; el `staff` va a `/agenda`.
- El texto del botón público es blanco o negro según cuál contraste más con el color elegido.
- El cambio de plan en línea llega con la pasarela (Fase 19).
