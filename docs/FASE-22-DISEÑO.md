# Fase 22 - Diseño: datos personales y borrado

> Los textos legales son un borrador técnico. Debe revisarlos una persona con criterio jurídico antes de publicar, y falta definir el responsable en `src/config/legal.ts` (nombre, identificación y correo). Mientras falte, las páginas lo dicen.

## Consentimiento

- `consents` (migración `0022_datos_personales.sql`) guarda qué se autorizó, con qué versión, dónde y cuándo. No guarda datos de contacto.
- Clientes: un trigger escribe `datos` y, si aplica, `whatsapp` al crear una cita pública. Una fila por cliente, tipo y versión.
- Dueños: `crearNegocio` exige aceptar términos y política y guarda la fila en la misma transacción. Los negocios creados antes de esta fase no la tienen.
- La versión vive en `VERSION_POLITICA` y en `private.version_politica()`. Una prueba comprueba que coincidan.

## Eliminar los datos de un cliente

`public.anonimizar_cliente(uuid)` solo funciona para el dueño del negocio. Borra nombre, teléfono, correo y notas, revoca los enlaces de sus citas y anula avisos. Conserva la fila y las citas, con lo que los reportes no cambian. Si tiene citas por atender, primero hay que cancelarlas. No se puede deshacer. Si la persona vuelve a reservar, es un cliente nuevo.

## Eliminar el negocio

1. El dueño escribe el enlace del negocio para confirmar. Se fija `eliminar_despues_de` a 30 días y se cancelan las citas futuras. TurnoYa no avisa a los clientes y la pantalla lo advierte.
2. Desde ese momento la página pública no existe (`negocio_publico`, `disponibilidad_publica` y `crear_reserva_publica` lo ignoran) y el panel lleva a `/cuenta`, donde el dueño puede conservarlo.
3. El job `turnoya-purga-negocios` corre cada día a las 03:15 de Colombia y llama a `private.purgar_negocios_eliminados()`: borra los datos del negocio y la cuenta de su dueño. Las cuentas del equipo se conservan sin membresía.

Una tabla nueva con `business_id` debe añadirse a la purga; la prueba de integración recorre todas y falla si alguna conserva filas.

## Decisiones por confirmar

- El plazo de 30 días no está en el documento de producto.
- Las copias de seguridad de Supabase pueden conservar datos borrados hasta que caduquen; la política debe decir cuánto cuando se elija el plan.
- Una persona del equipo o una cuenta sin negocio no puede eliminar su cuenta por sí misma. Debe pedirlo al correo del responsable.
