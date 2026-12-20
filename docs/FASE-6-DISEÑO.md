# Diseño Fase 6 - Equipo, invitaciones y roles

> Cierre de la Fase 6 sobre `turnoya-dev` (PostgreSQL 17), 19 de diciembre de 2026. Migraciones nuevas: `0009_cheerful_saracen.sql` (generada con Drizzle Kit), `0010_equipo_invitaciones.sql` y `0011_equipo_bloqueos_y_limite.sql` (SQL personalizado).

## 1. Alcance

- El dueño gestiona los miembros de su equipo en `/equipo`: crea invitaciones por correo, edita nombre, `activo` y `es_atendible`, asigna servicios (`member_services`) y cancela invitaciones pendientes.
- El profesional (`staff`) entra al panel con su cuenta aceptada y ve `/equipo` en modo de solo lectura (su membresía y sus servicios asignados).
- Se aplican los límites de profesionales por plan del MVP: Gratis 1, Básico 2, Pro 8. Solo ocupan cupo los miembros con cuenta vinculada, invitación aceptada, activos y con `es_atendible = true`.
- Queda fuera: horarios, bloqueos, disponibilidad y notificaciones push (Fases 7 y posteriores).

## 2. Decisiones de implementación

### Datos, límites y RLS

- **Esquema (`schema.ts` + `0009`):**
  - `members.correo` (nullable, normalizado en minúsculas y sin espacios) con `members_correo_formato_check` (formato y longitud máxima 254).
  - `members.estado_invitacion` con default `'aceptada'` y check `'pendiente' | 'aceptada'`; la migración hace backfill del correo del dueño desde `auth.users` y marca las membresías existentes como aceptadas.
  - `members_invitacion_pendiente_check`: `estado_invitacion = 'aceptada'` o (`user_id IS NULL` y `activo = false`). Toda invitación pendiente es una fila de `members` sin usuario vinculado e inactiva.
  - Índice único parcial `members_business_id_correo_unique` sobre `(business_id, correo) WHERE correo IS NOT NULL`: un correo no se repite en el mismo negocio, sí puede invitarse en negocios distintos.
- **Límite de profesionales:** `src/features/suscripcion/derechos.ts` expone `esPlanMvp`, `derivarDerechos`, `esProfesionalActivo`, `contarProfesionales`, `puedeAgregarProfesional` y `obtenerDerechos` (lee la suscripción del negocio bajo RLS del dueño). La función SQL `private.limite_profesionales_plan(text)` devuelve 1/2/8 (o `NULL` para planes desconocidos) y se usa en `aceptar_invitacion`; `obtenerDerechos` sigue siendo la fuente en TypeScript para las Server Actions y la UI.
- **Concurrencia del cupo:** las escrituras que pueden cambiar el número de profesionales (`crearInvitacionPendienteEnBd`, `actualizarMiembroEnBd`) y la RPC `aceptar_invitacion` toman el advisory lock transaccional `pg_advisory_xact_lock(hashtextextended('equipo:' || business_id, 0))` antes de contar. `aceptar_invitacion` toma los locks en orden fijo (cuenta → negocio) y luego bloquea la fila con `FOR UPDATE`, por lo que no hay interbloqueos y dos aceptaciones simultáneas no superan el cupo. (La `0010` inicial bloqueaba la fila antes del lock de negocio; la `0011` reordena los locks y restringe el conteo a miembros con `user_id` no nulo y `estado_invitacion = 'aceptada'`).
- **Una membresía activa por cuenta:** `aceptar_invitacion` rechaza con `P0001`/`ya_tiene_negocio` si la cuenta ya tiene una fila activa en `members` (mismo criterio que `crear_negocio_inicial`, que toma el advisory lock por usuario), y con `ya_pertenece_equipo` si ya está vinculada a ese negocio. El índice `members_business_id_user_id_unique` sigue impidiendo repetir el mismo usuario en un negocio.
- **RPC de invitaciones (`0010`/`0011`):**
  - `public.listar_invitaciones_pendientes()` (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` solo `authenticated`): invitaciones pendientes cuyo `correo` coincide con el correo de `auth.users` del usuario autenticado; devuelve `member_id`, `negocio_nombre`, `rol` y `creado_en`. Sin `auth.uid()` devuelve cero filas; `anon` y `app_runtime` directo reciben `42501`.
  - `public.aceptar_invitacion(p_member_id uuid)` (`SECURITY DEFINER`, `search_path = ''`, `EXECUTE` solo `authenticated`): exige sesión (`28000`/`no_autenticado`), valida que la invitación esté pendiente, sin `user_id`, inactiva y con el correo del usuario (`invitacion_invalida`), aplica el cupo si `es_atendible` (`limite_profesionales`) y vincula `user_id`, `estado_invitacion = 'aceptada'` y `activo = true`. Un fallo deja todo como estaba.
- **Cancelación de invitaciones:** `GRANT DELETE ON public.members TO authenticated` con la política `members_delete_owner_pending`: solo el dueño y solo filas con `estado_invitacion = 'pendiente'` y `user_id IS NULL`. Los miembros aceptados nunca se borran; se desactivan (`activo = false`). El dueño no puede desactivarse a sí mismo (validación en el repositorio).
- **`crear_negocio_inicial` (`0010`):** misma firma, validaciones y advisory lock por usuario que `0008`; además guarda el correo normalizado del dueño y crea su membresía con `estado_invitacion = 'aceptada'`.
- **RLS de dominio (sin cambios en `0004`/`0006` para el resto):** el `staff` sigue sin leer clientes, suscripción, recordatorios, tokens ni agenda ajena; tampoco puede insertar, actualizar, borrar ni invitar miembros. Sus actualizaciones directas sobre `members` no afectan filas y las inserciones fallan con `42501`. El dueño de B no ve ni modifica datos de A.
- **Adapter de invitaciones (`src/lib/supabase/admin.ts`, solo servidor):**
  - `SUPABASE_SERVICE_ROLE_KEY` se usa únicamente aquí para `auth.admin.inviteUserByEmail`; el módulo lanza error si se importa en el navegador y nunca se usa para consultar tablas.
  - `INVITACIONES_MODO_PRUEBA=true` evita Auth Admin y correos reales: la acción registra la invitación pendiente y los tests siembran el usuario de Auth por SQL. En E2E y pruebas está activo (`playwright.config.ts`).
  - Si el correo ya existe en Auth (`email_exists`/`user_already_exists`), la invitación queda pendiente y la persona puede iniciar sesión y aceptarla desde `/aceptar-invitacion`; la acción devuelve un mensaje específico.
  - Si el envío falla, se elimina la invitación pendiente recién creada para que el dueño pueda reintentar; no se registran correos ni secretos en logs.
- **Acciones (`src/features/equipo/actions.ts`):** `invitarMiembro`, `cancelarInvitacion`, `actualizarMiembro` y `aceptarInvitacion` validan con Zod, exigen sesión y `requerirContextoNegocio()` (el `negocioId` y el rol salen de la sesión), rechazan a `staff` y ejecutan dentro de `conUsuario` (rol `authenticated`, claims del usuario y RLS). `aceptarInvitacion` define primero la contraseña con `supabase.auth.updateUser` (trata `same_password` como no fatal para permitir reintentos tras un fallo de la RPC) y luego llama a la RPC; traduce los errores `P0001`/`28000` a mensajes de producto sin exponer detalles internos.
- **Enlaces de Auth y `/aceptar-invitacion`:**
  - El `redirectTo` de la invitación es `${APP_URL}/auth/confirm?next=/aceptar-invitacion`.
  - `src/app/auth/confirm/route.ts` verifica `token_hash` + `type` con `verifyOtp` (plantilla personalizada con `{{ .TokenHash }}`) o canjea `code` (PKCE), y redirige a un `next` interno seguro (`rutaInternaSegura`). Si no llegan `token_hash` ni `code`, redirige al destino interno para conservar el fragmento `#access_token=...&refresh_token=...` de los enlaces implícitos de invitación; ante error redirige a `/login?error=enlace-invalido`.
  - La página `src/app/(auth)/aceptar-invitacion/page.tsx` es pública (layout de auth). Sin sesión muestra `AceptarInvitacionSinSesion`, que canjea el fragmento con `setSession` y recarga; con sesión lista las invitaciones pendientes con `AceptarInvitacionPanel` y `AceptarInvitacionFormulario` (RHF + Zod, contraseña 8-72 con letra y número).
  - Para el envío real en Supabase deben configurarse la plantilla de correo de invitación (o dejar la predeterminada con el flujo de fragmento) y `Redirect URLs` con `${APP_URL}/auth/confirm` y `${APP_URL}/aceptar-invitacion`.

### Interfaz

- `src/app/(dashboard)/equipo/page.tsx` (Server Component bajo `<Suspense>`) obtiene el contexto y muestra `GestionEquipo` al dueño o `VistaEquipoStaff` al `staff`.
- `GestionEquipo.tsx` (`"use client"`): encabezado con botón «Invitar persona», indicador de cupo (`X de N profesionales activos`, con aviso al llegar al límite), alertas de éxito/error con `Alert`, lista de tarjetas de miembros con rol, estado (`Activo`, `Inactivo`, `Invitación pendiente`), si atiende citas y servicios asignados, `Editar` para miembros aceptados y `Cancelar invitación` para pendientes. Tras crear una invitación la agrega a la lista sin recargar; al guardar/cancelar vuelve a consultar la sesión con `revalidatePath("/equipo")`.
- `InvitacionFormulario.tsx`, `MiembroFormulario.tsx` y `AceptarInvitacionFormulario.tsx` usan React Hook Form + `zodResolver` en hojas inferiores (`Sheet` shadcn) con errores por campo, `aria-invalid`, `aria-describedby`, objetivos táctiles de al menos 44 px y anchos fluidos a 360 px.
- `MiembroFormulario` oculta el interruptor de activo para el dueño (siempre activo), muestra el interruptor «Atiende citas» y las casillas de servicios del negocio; el botón guarda con `id` y booleanos validados. `VistaEquipoStaff` muestra una tarjeta de solo lectura con la alerta «Vista de solo lectura».
- Se reutilizaron los componentes shadcn existentes (`sheet`, `alert`, `card`, `button`, `input`, `label`, `switch`); no se instalaron librerías nuevas. La navegación móvil ya incluía «Equipo» dentro de «Más».

### Pruebas y limpieza

- `tests/integration/tenant.test.ts`, `rls.test.ts` y `onboarding.test.ts` se actualizaron con las nuevas restricciones, índice, política `DELETE`, privilegios y los campos `correo`/`estado_invitacion` del dueño.
- `tests/e2e/equipo.spec.ts` usa `INVITACIONES_MODO_PRUEBA=true` y siembra la cuenta invitada con `crearUsuarioE2E`; `limpiarDatosE2E` borra el negocio y los miembros (incluidas invitaciones pendientes) creados por la prueba. No se envían correos reales. `playwright.config.ts` levanta el servidor de pruebas en el puerto 3100 (`E2E_PORT`) para no reutilizar un `npm run dev` manual en 3000 sin las banderas de servidor de las pruebas; la prueba de equipo usa `test.slow()` porque encadena varias sesiones con inicio de sesión en el servidor de desarrollo.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/equipo.test.ts` (9 pruebas):
  - límites 1/2/8 en `DERECHOS_POR_PLAN` y `derivarDerechos`, y rechazo de planes fuera del MVP;
  - `esProfesionalActivo`/`contarProfesionales` solo cuentan miembros con `userId`, activos y atendibles (pendientes, inactivos y no atendibles no suman);
  - `puedeAgregarProfesional` respeta el cupo en Gratis, Básico y Pro;
  - validaciones Zod de invitación (normalización de nombre/correo y rechazo de inválidos), actualización de miembro (booleanos, UUID y servicios únicos con tope de 200), cancelación y aceptación (contraseña segura y confirmación coincidente con el mensaje «Las contraseñas no coinciden.»).
- Resultado: `npm run test` 32/32 en 6 archivos.

### Integración (`npm run test:db`)

- `tests/integration/equipo.test.ts` (12 pruebas):
  - `private.limite_profesionales_plan` devuelve 1/2/8 y `NULL` para un plan desconocido;
  - Gratis no permite invitar ni activar otro profesional aunque se llame al repositorio, Básico se detiene en 2 y Pro en 8; liberar el cupo del dueño permite activar o aceptar;
  - `staff` no lee clientes, suscripción, recordatorios, tokens, datos de otros miembros ni configuración; no inserta ni actualiza miembros (devuelve vacío/`42501`) y no puede invitar ni actualizar a otros por el repositorio;
  - el dueño de B no lee ni modifica miembros, servicios, clientes, citas ni configuración de A, y no puede invitar ni actualizar miembros de A;
  - el dueño invita, evita duplicados, cancela pendientes (idempotente), actualiza miembros con servicios y rechaza servicios ajenos, desactivar al dueño o editar pendientes;
  - `listar_invitaciones_pendientes` solo devuelve las del correo autenticado; aceptar vincula la cuenta, impide reutilizarla, rechaza correos ajenos e invitaciones inexistentes;
  - rechaza aceptar si la cuenta ya tiene negocio activo (`ya_tiene_negocio`) o ya está vinculada (`ya_pertenece_equipo`);
  - el límite se aplica también al aceptar (Gratis/Básico/Pro) y las invitaciones pendientes no ocupan cupo;
  - concurrencia: dos cuentas compiten por el único cupo Gratis y solo una gana; una invitación no atendible sí cabe; la misma cuenta aceptando la misma invitación en paralelo gana una sola vez;
  - `SECURITY DEFINER` y `search_path` fijo de las RPC/función privada, privilegios (`authenticated` solo en las RPC públicas; `anon` y `app_runtime` sin `EXECUTE`), y sin `auth.uid()` `listar` devuelve vacío y `aceptar` falla con `28000`;
  - restricciones de `members`: correo normalizado, coherencia de pendientes, unicidad por negocio (el mismo correo sí puede estar en otro negocio) y borrado solo de pendientes por el dueño.
- Resultado: `npm run test:db` 68/68 en 6 archivos.

### E2E (`npm run test:e2e`)

- `tests/e2e/equipo.spec.ts`: a 360×800 una dueña sembrada por SQL crea su negocio (Gratis), comprueba el límite «1 de 1 profesional activo» (el servidor rechaza invitar), desmarca «Atiende citas» para liberar el cupo, invita a «Laura Gómez» (en modo prueba, queda pendiente y persiste al recargar), cierra sesión; la invitada inicia sesión, abre `/aceptar-invitacion`, ve el negocio que la invitó, define su contraseña y entra al panel como staff; verifica `/equipo` en solo lectura sin acciones de dueño, `/servicios` sin edición y cero scroll horizontal; la dueña vuelve, crea un servicio, asigna «Corte express» a Laura y la invitada lo ve en su perfil tras iniciar sesión con la contraseña creada.
- Resultado: `npm run test:e2e` 4/4 en 4 archivos.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (32/32), `npm run test:db` (68/68), `npm run test:e2e` (4/4), `npm run build` y `npm run format:check` en verde.
- Las pruebas no dejan usuarios, negocios, miembros, invitaciones ni servicios de prueba en `turnoya-dev`.
- Pendientes registrados (no bloquean la Fase 7):
  1. `SUPABASE_SERVICE_ROLE_KEY` no está configurada en `.env.local`; la invitación real por Auth Admin (`inviteUserByEmail`) no se ejecutó contra `turnoya-dev`. Para activarla: agregar la clave en el servidor, configurar la plantilla de correo de invitación y las `Redirect URLs` de Supabase Auth (`/auth/confirm` y `/aceptar-invitacion`) y hacer una prueba manual de envío real.
  2. Los pendientes de Fase 4 y 5 siguen vigentes: Google OAuth manual cuando se habilite, configuración de correo/Auth para CI/staging y filtro de servicios inactivos en la página/funciones públicas (Fases 9/10).
  3. Horarios, bloqueos, disponibilidad y notificaciones push pertenecen a fases posteriores.
