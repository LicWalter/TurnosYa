# Diseño Fase 12 - Clientes e historial

> Cierre de la Fase 12 sobre `turnoya-dev` (PostgreSQL 17), 21 de diciembre de 2026. Los clientes siguen bajo RLS estricta: solo el dueño lee y actualiza `customers`; el `staff` no tiene acceso y la página pública nunca consulta la tabla directamente.

## 1. Alcance

- Listado y búsqueda de clientes del negocio en `/clientes` (solo dueño), por nombre o por teléfono, con cantidad de citas por cliente.
- Detalle del cliente en `/clientes/[id]` con datos de contacto, indicadores de consentimiento (`autoriza_datos`, `autoriza_whatsapp`), notas privadas editables y el historial completo de citas.
- Una reserva pública crea el cliente con el teléfono normalizado a `+57` E.164 y reutiliza la misma fila cuando el mismo negocio recibe otra reserva con el mismo teléfono (comportamiento ya existente en `public.crear_reserva_publica`, verificado en esta fase).
- Historial ordenado de la cita más reciente a la más antigua, con fecha/hora local de Bogotá, snapshot del servicio, profesional, estado y precio. En citas `atendida` con precio final se muestra el precio final; en el resto, el precio del snapshot.
- Sin migraciones nuevas: el esquema de `customers`, sus restricciones (`customers_business_id_telefono_unique`, teléfono `^\+57[0-9]{10}$`, nombre no vacío), el trigger de `actualizado_en` y las políticas RLS del dueño ya existían desde las fases 2 y 6.
- Queda fuera: exportaciones, campañas, etiquetas y marketing.

## 2. Decisiones de implementación

### Acceso y RLS

- Las políticas existentes (`customers_select_owner`, `customers_insert_owner`, `customers_update_owner` en `0006_reglas_dominio.sql`) ya limitan lectura y escritura al dueño del negocio; no existe privilegio `DELETE` para los roles de la app. No se agregaron políticas nuevas.
- `/clientes` y `/clientes/[id]` validan sesión y negocio con `requerirContextoNegocio`; si el rol no es `owner`, el servidor redirige a `/agenda` antes de consultar datos. Un id inválido o de otro negocio llama `notFound()`.
- `guardarNotasCliente` (Server Action) repite la comprobación de rol en servidor (`sin_permiso`), valida la entrada con Zod y ejecuta con `conUsuario` (rol `authenticated` de runtime). Un id ausente o ajeno devuelve `no_encontrado`; un error `42501` de RLS se traduce a `sin_permiso`; nunca se exponen detalles internos.
- Todo `business_id` se deriva del contexto de sesión y se usa además como filtro explícito en cada consulta del repositorio. Nunca se acepta `business_id`, rol ni precios desde el cliente.

### Búsqueda, Zod y formato

- `src/features/clientes/schemas.ts`: `esquemaIdCliente` (UUID), `esquemaBusquedaClientes` (`q` recortado, máximo 80 caracteres), `esquemaFormularioNotas` y `esquemaNotasCliente` (`notas` recortadas, máximo 2000 caracteres). La cadena vacía se guarda como `null`.
- `src/features/clientes/busqueda.ts` (`construirCriterioBusquedaClientes`, función pura):
  - Normaliza espacios y limita el texto a 80 caracteres.
  - Escapa `%`, `_` y `\` para que el texto se busque de forma literal en `ILIKE`.
  - Busca por nombre con coincidencia parcial sin distinguir mayúsculas.
  - Si el texto solo contiene caracteres de teléfono (`+`, dígitos, espacios, paréntesis, puntos o guiones), intenta normalizarlo a E.164 colombiano con `normalizarTelefonoColombiano`; si es un número completo busca el teléfono normalizado, y si es parcial busca los dígitos dentro del teléfono guardado. Con menos de 3 dígitos no busca por teléfono para evitar coincidencias demasiado amplias.
- `src/features/clientes/formato.ts`: `formatearTelefonoCliente` (`+57 300 123 4567`), `textoCantidadCitas` («Sin citas aún», «1 cita», «N citas») y `precioVisibleCitaHistorial` (precio final solo si la cita está `atendida` y tiene `precioFinalCentavos`; en otro caso, el snapshot). El dinero se convierte de centavos enteros a COP con `precioCentavosACop` y `formatearPrecioCop`.

### Lectura y escritura

- `src/features/clientes/repositorio.ts` recibe `db` abierta con el usuario autenticado y un `ContextoClientes { negocioId, rol }`; si el rol no es `owner`, devuelve lista vacía o `null` sin consultar:
  - `listarClientesEnBd`: `LEFT JOIN appointments` por `(customer_id, business_id)`, `GROUP BY customers.id` y conteo de citas; filtra por nombre, por teléfono o por ambos con `OR`.
  - `obtenerClienteEnBd`: cliente por id y negocio.
  - `listarHistorialClienteEnBd`: citas del cliente en el negocio con `INNER JOIN members` del mismo negocio para el nombre del profesional, ordenadas por `inicio DESC` (desempate por `id`); usa los campos snapshot de la cita (`servicio_nombre`, `duracion_min`, `precio_centavos`, `precio_final_centavos`).
  - `actualizarNotasClienteEnBd`: bloquea la fila con `SELECT ... FOR UPDATE` y actualiza únicamente `notas`, devolviendo el cliente actualizado o `null`.
- `src/features/clientes/queries.ts`: `consultarClientes` y `consultarDetalleCliente` validan rol e id y ejecutan dentro de `conUsuario`.
- `src/features/clientes/actions.ts`: `guardarNotasCliente` revalida `/clientes` y `/clientes/[id]` tras guardar.

### Interfaz

- `src/app/(dashboard)/clientes/page.tsx` (servidor, dentro de `Suspense`) lee `q` de `searchParams`, valida con Zod y muestra `ListaClientes`. El formulario de búsqueda es un `GET` a `/clientes` con etiqueta visible, `inputmode="search"`, `maxLength` 80 y enlace «Limpiar». Incluye estados de lista vacía y de búsqueda sin resultados.
- `src/features/clientes/components/ListaClientes.tsx`: tarjetas por cliente con nombre, teléfono formateado, correo opcional, cantidad de citas y enlace «Ver historial» a `/clientes/[id]`.
- `src/app/(dashboard)/clientes/[id]/page.tsx` (servidor, dentro de `Suspense`) valida el id, redirige al `staff`, devuelve `404` si el cliente no existe o es de otro negocio y muestra `DetalleCliente`.
- `src/features/clientes/components/DetalleCliente.tsx`: datos de contacto, insignias de autorización de datos y WhatsApp, fecha de registro en hora de Bogotá (`formatearFechaHoraBogota`), formulario de notas y lista de citas del historial con `formatearRangoHorarioBogota`, etiquetas/clases de estado de `src/features/agenda/estado.ts` y precio visible.
- `src/features/clientes/components/FormularioNotasCliente.tsx` (cliente): React Hook Form + Zod, `Textarea` nuevo en `src/components/ui/textarea.tsx` (estilo shadcn con `cn`), `Alert` inline para éxito/error, botón «Guardar notas» y límite de 2000 caracteres. Al guardar con éxito restablece el valor al texto normalizado por el servidor.
- La UI es mobile-first y se verificó a 360 px sin scroll horizontal; los objetivos táctiles miden al menos 44 px. No se agregaron dependencias de terceros.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/clientes.test.ts` (10 pruebas): validación de búsqueda (recorte y límite 80), criterio vacío, búsqueda por nombre con escape de comodines `LIKE`, normalización de teléfonos completos a E.164, búsqueda parcial y umbral de 3 dígitos, validación de notas (recorte, vacío, límite 2000 e id inválido), formato de teléfono, texto de cantidad de citas y elección de precio final solo en citas atendidas.

### Integración (`npm run test:db`)

- `tests/integration/clientes.test.ts` (3 pruebas):
  - Una reserva pública crea el cliente con teléfono `+57` normalizado; una segunda reserva con el mismo teléfono en otro formato reutiliza la única fila, actualiza el nombre, conserva el correo existente si la segunda reserva no lo envía, suma consentimientos con `OR` y acumula dos citas en el historial.
  - El dueño A lista solo sus clientes, busca por nombre (minúsculas y espacios), por teléfono completo formateado y por dígitos parciales, y un comodín `%` no actúa como wildcard. El dueño B no ve clientes de A y no obtiene detalle ni historial ajenos; el `staff` A recibe lista/detalle/historial vacíos y una lectura directa de `customers` bajo `conUsuario` devuelve cero filas.
  - Historial con dos citas: orden descendente, snapshot de servicio/duración/precio, precio final, nombre del profesional y horas locales de Bogotá. El dueño guarda notas y las limpia a `null`; el `staff` A y el dueño B no pueden modificarlas, ni siquiera con un `UPDATE` directo del `staff`; el texto del dueño permanece intacto tras los intentos. Un id no UUID devuelve `null`.
- Las pruebas de RLS existentes (`tests/integration/rls.test.ts` y demás) siguen pasando sin cambios.

### E2E (`npm run test:e2e`)

- `tests/e2e/clientes.spec.ts` (2 pruebas, 360×800):
  1. Una reserva pública real crea el cliente; el dueño inicia sesión, busca por nombre y por teléfono, ve el cliente con su teléfono formateado y una cita, abre el detalle, verifica contacto e historial con servicio, profesional, estado y precio, guarda notas privadas, recarga y comprueba que persisten. Sin scroll horizontal en listado y detalle.
  2. Un `staff` que navega a `/clientes` y `/clientes/[id]` es redirigido a `/agenda` sin ver el nombre ni el teléfono del cliente; el dueño de otro negocio recibe la página `404` en el detalle ajeno sin PII y su listado solo muestra sus propios clientes.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (109 pruebas en 13 archivos), `npm run test:db` (106 pruebas en 11 archivos), `npm run test:e2e` (11 pruebas), `npm run build` y `npm run format:check` en verde.
- Sin migraciones nuevas; no se modificaron migraciones aplicadas.
- Pendientes heredados (no bloquean la Fase 13): `SUPABASE_SERVICE_ROLE_KEY` para invitaciones reales, Google OAuth manual, correo/Auth para CI/staging, habilitar `pg_cron` y `pg_net` en Supabase antes de la Fase 13.
- Fase 13 y posteriores no iniciadas al cerrar esta fase.
