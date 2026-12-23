# Diseño Fase 5 — Servicios

> Cierre de la Fase 5 sobre `turnoya-dev` (PostgreSQL 17), 19 de diciembre de 2026. No se agregaron migraciones: las tablas `services` y `member_services` y sus políticas RLS se definieron en la Fase 3 y ya están aplicadas.

## 1. Alcance

- El dueño del negocio lista, crea, edita y activa/desactiva servicios con nombre, duración en minutos y precio en pesos colombianos.
- El profesional (`staff`) ve el catálogo de su negocio en modo de solo lectura.
- La ruta `/servicios` reemplaza el placeholder con una interfaz móvil-first desde 360 px.
- Queda fuera: asignación de servicios a profesionales (`member_services`), horarios, disponibilidad y filtro de servicios inactivos en la página pública (se implementará en Fases 9/10).

## 2. Decisiones de implementación

### Datos y seguridad

- `src/features/servicios/schemas.ts` valida nombre (2–80 caracteres, recortado), duración entera positiva y precio entero en COP entre `0` y `PRECIO_COP_MAX` (`2_147_483_647 / 100`, para que `precio_centavos` quepa en `integer`). También valida UUID para editar y cambiar estado.
- `src/features/servicios/precio.ts` convierte pesos enteros de la interfaz a centavos (`* 100`) y formatea en `es-CO` con moneda `COP`. El dominio sigue guardando solo enteros en `precio_centavos`; nunca hay floats en almacenamiento.
- Las Server Actions de `src/features/servicios/actions.ts`:
  - validan la entrada con Zod y devuelven errores tipados por campo;
  - exigen sesión y membresía activa con `requerirContextoNegocio()`;
  - rechazan a `staff` antes de escribir;
  - ejecutan la consulta/escritura dentro de `conUsuario` (rol `authenticated`, claims y RLS) y usan el `negocioId` derivado de la sesión, nunca un `business_id` del cliente;
  - llaman `revalidatePath("/servicios")` tras una escritura exitosa.
- `src/features/servicios/repositorio.ts` centraliza las operaciones Drizzle. La RLS existente (`services_select_members`, `services_insert_owner`, `services_update_owner`) es la última barrera: un negocio ajeno no lee ni modifica servicios, y `staff` no inserta ni actualiza.
- Los servicios no se borran: se desactivan con `activo = false`. El panel sigue listando los inactivos (ordenados después de los activos) para que el dueño pueda reactivarlos. El filtrado de inactivos para reservar corresponde a la página/funciones públicas futuras.
- Errores de base de datos: `42501` se traduce a falta de permiso y `23514`/`23502` a datos inválidos; no se exponen mensajes internos de Postgres.

### Interfaz

- `src/app/(dashboard)/servicios/page.tsx` (Server Component bajo `<Suspense>`) obtiene el contexto y lista los servicios, y pasa `puedeEditar={contexto.rol === "owner"}`.
- `src/features/servicios/components/GestionServicios.tsx` (`"use client"`) muestra:
  - encabezado con botón «Nuevo servicio» solo para el dueño;
  - lista de tarjetas con nombre, duración, precio formateado, estado (`Activo`/`Inactivo`), interruptor «Disponible para reservas» y botón «Editar» para el dueño;
  - estado vacío con acción para crear el primer servicio;
  - avisos de éxito/error con `Alert` (rol `status` para éxito y `alert` para error) sin agregar librería de notificaciones.
- `ServicioFormulario.tsx` usa React Hook Form + `zodResolver` dentro de una hoja inferior (`Sheet` de shadcn) para crear o editar. Muestra errores por campo, `aria-invalid`, `aria-describedby`, `inputMode="numeric"` en duración/precio y botones de al menos 44 px.
- El `Switch` de shadcn (`src/components/ui/switch.tsx`, Base UI) se muestra solo al dueño; su hit area se amplía con pseudo-elemento para cumplir el objetivo táctil. La etiqueta identifica el servicio mediante `aria-label`.
- Se reutilizaron los componentes shadcn existentes (`sheet`, `alert`, `card`, `button`, `input`, `label`). No se instalaron librerías nuevas de terceros; tampoco `sonner` ni el bloque `form` de shadcn, manteniendo el patrón RHF + Zod ya usado en onboarding. El texto accesible del botón de cierre de `Sheet` se tradujo a «Cerrar».

### Pruebas y limpieza

- `tests/e2e/soporte.ts` amplía `limpiarDatosE2E` para borrar en orden tablas dependientes (`appointment_tokens`, `reminders`, `appointments`, `member_services`, `working_hours`, `time_off`, `customers`, `services`) antes de `subscriptions`, `members` y `businesses`. Así la limpieza sigue funcionando cuando un test crea servicios.

## 3. Pruebas agregadas

### Unitarias (`npm run test`)

- `tests/unit/servicios.test.ts` (8 pruebas):
  - acepta nombre recortado, duración y precio válidos, precio `0` y máximos;
  - rechaza nombre vacío/corto/largo o no textual;
  - rechaza duración cero, negativa, decimal, NaN, infinita, texto o fuera de rango;
  - rechaza precio negativo, decimal, NaN, infinito, texto o fuera de rango;
  - valida UUID en edición y cambio de estado, y booleano en estado;
  - convierte pesos a centavos y formatea COP (`$ 50.000`, `$ 0`).
- Resultado: `npm run test` 23/23 en 5 archivos.

### Integración (`npm run test:db`)

- `tests/integration/servicios.test.ts` (4 pruebas):
  - el dueño crea, lista, edita y desactiva su servicio (precio en centavos y persistencia comprobados con Drizzle);
  - el negocio B no lee ni actualiza/desactiva el servicio de A por `business_id` propio o ajeno, y el intento de inserción en A falla con `42501`;
  - `staff` lee el catálogo del negocio pero sus actualizaciones no afectan filas y su inserción falla con `42501`;
  - un dueño ajeno no ve filas de servicios y `anon` recibe `42501`.
- Resultado: `npm run test:db` 56/56 en 5 archivos.

### E2E (`npm run test:e2e`)

- `tests/e2e/servicios.spec.ts`: a 360×800 inicia sesión con un usuario sembrado por SQL, crea su negocio, navega a `/servicios`, valida el formulario, crea «Corte clásico» (45 min, $ 50.000), edita a «Corte premium» (60 min, $ 75.000), lo desactiva con el interruptor, recarga y confirma persistencia, y verifica que no hay scroll horizontal.
- Resultado: `npm run test:e2e` 3/3 en 3 archivos.

## 4. Verificación de cierre

- `npm run lint`, `npm run typecheck`, `npm run test` (23/23), `npm run test:db` (56/56), `npm run test:e2e` (3/3), `npm run build` y `npm run format:check` en verde.
- Las pruebas no dejan usuarios, negocios, miembros, suscripciones ni servicios de prueba en `turnoya-dev`; la base conserva únicamente datos manuales ajenos a las pruebas.
- Pendientes registrados (no bloquean la Fase 6):
  1. Comprobar que un servicio inactivo no aparece para reservar cuando exista la página pública (Fases 9/10), filtrando `activo = true` en las lecturas/funciones públicas.
  2. Los pendientes de Fase 4 siguen vigentes: Google OAuth manual cuando se habilite el proveedor y configuración de correo/Auth para CI/staging.
  3. `members.estado_invitacion` del dueño se define en la Fase 6.
