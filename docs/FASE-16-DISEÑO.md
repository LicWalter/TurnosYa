# Fase 16 — App instalable y agenda sin conexión

Service worker propio, sin dependencias. Se aprobó el 22 de diciembre de 2026 en lugar de Serwist, que no es compatible con `cacheComponents` en el despliegue (ver `PLAN-IMPLEMENTACION.md`).

## Qué se guarda y dónde

| Qué                                             | Dónde                                            | Quién lo ve                                 |
| ----------------------------------------------- | ------------------------------------------------ | ------------------------------------------- |
| `/offline` y sus archivos `/_next/static/`      | Cache API (`turnoya-offline-v1`)                 | Cualquiera; no contiene datos               |
| Citas de hoy, con nombre y teléfono del cliente | `localStorage`, clave `turnoya:agenda:<usuario>` | Quien use ese navegador hasta cerrar sesión |

Las páginas del panel, las respuestas RSC y las de API no se guardan nunca.

## Funcionamiento

- `public/sw.js` lo registra el panel, solo en producción. Las navegaciones van siempre a la red; si falla, redirige a `/offline?desde=<ruta>`.
- En cada carga completa del panel se vuelve a descargar `/offline`, para que coincida con el último despliegue. La copia anterior se reemplaza solo si llegó todo.
- `AgendaPanel` guarda la copia cada vez que recibe datos que incluyen hoy. Con la agenda abierta y sin red, avisa y desactiva los cambios de estado.
- El manifiesto solo se enlaza desde el panel: la página pública de un negocio no ofrece instalar TurnoYa.

## Privacidad

- Se borra al cerrar sesión (`FormularioCerrarSesion`) y al mostrar `/login`, que cubre las sesiones vencidas.
- Solo existe una copia: la de una cuenta reemplaza la de otra. La de otro día se elimina al leerla.
- La clave de TanStack Query de la agenda incluye el usuario, porque esa caché sobrevive al cierre de sesión dentro de la misma pestaña.
- La copia no está cifrada. Quien tenga el celular desbloqueado con la sesión abierta puede leerla, igual que el panel.

## Pruebas

`npm run build` y luego `npm run test:pwa` (servidor de producción en el puerto 3200). `next dev` no registra el service worker.

## Límites

- Hace falta haber abierto la agenda con conexión ese día.
- Sin red, las demás secciones del panel también muestran la agenda guardada.
- Con señal muy lenta se espera a la red: no hay tiempo máximo.
- Quedan fuera el push (Fase 17), la edición y la sincronización en segundo plano.
- Falta probar la instalación en teléfonos reales; en iPhone se instala desde «Agregar a inicio».
