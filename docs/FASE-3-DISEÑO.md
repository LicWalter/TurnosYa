# Diseño Fase 3 — Modelo de dominio, restricciones e índices

> Cierre de la Fase 3 sobre `turnoya-dev` (PostgreSQL 17). Aplicada con autorización expresa del operador el 19 de diciembre de 2026. Las migraciones `0000`–`0004` no se editaron; todo el cambio vive en `0005_dominio_negocio.sql` (generada por Drizzle Kit) y `0006_reglas_dominio.sql` (SQL personalizada).

## 1. Alcance

- Tablas nuevas: `services`, `member_services`, `working_hours`, `time_off`, `customers`, `appointments`, `reminders`, `appointment_tokens` y `webhook_events` (global).
- Integridad: claves foráneas compuestas con `business_id`, checks de dominio, unicidad, restricciones de exclusión con `btree_gist`, índices y triggers de `actualizado_en`.
- Seguridad: RLS activa en las 9 tablas nuevas, privilegios mínimos para `authenticated`, sin privilegios para `anon`, `PUBLIC` ni `app_runtime`, helper `private.is_member_of_user(uuid)` y 26 políticas nuevas.
- Configuración inicial: `src/config/reservas.ts` y `src/config/planes.ts` con tipos.
- Fuera de la fase: lógica de disponibilidad, RPC públicas de reserva, UI y cualquier dependencia nueva.

## 2. Tablas y restricciones

### Convenciones aplicadas

- Toda tabla de negocio tiene `business_id NOT NULL` con FK a `businesses(id)`.
- Las referencias entre tablas de negocio usan FK compuestas `(columna_id, business_id)` hacia `(id, business_id)` de la tabla referida, con `UNIQUE (id, business_id)` en la tabla destino. Así la base impide referencias cruzadas entre negocios aunque la aplicación falle.
- Dinero en enteros (`*_centavos`); fechas de instantes en `timestamptz` (UTC); horarios semanales en `time` + `dia_semana`.
- `creado_en`/`actualizado_en` con trigger `private.actualizado_en()` en las tablas que tienen `actualizado_en`.
- `webhook_events` es la única tabla global sin `business_id`.

### services

| Columna         | Tipo        | Nulo | Detalle                                     |
| --------------- | ----------- | ---- | ------------------------------------------- |
| id              | uuid        | NO   | PK, `gen_random_uuid()`                     |
| business_id     | uuid        | NO   | FK `businesses(id)`                         |
| nombre          | text        | NO   | `btrim` no vacío                            |
| duracion_min    | integer     | NO   | `> 0`                                       |
| precio_centavos | integer     | NO   | `>= 0`                                      |
| activo          | boolean     | NO   | Default `true`; los servicios se desactivan |
| creado_en       | timestamptz | NO   | Default `now()`                             |
| actualizado_en  | timestamptz | NO   | Default `now()`; trigger                    |

- `UNIQUE (id, business_id)` para FKs compuestas.
- Índice `services_business_id_idx`.

### member_services

| Columna     | Tipo        | Nulo | Detalle                   |
| ----------- | ----------- | ---- | ------------------------- |
| business_id | uuid        | NO   | FK `businesses(id)`       |
| member_id   | uuid        | NO   | FK compuesta a `members`  |
| service_id  | uuid        | NO   | FK compuesta a `services` |
| creado_en   | timestamptz | NO   | Default `now()`           |

- PK compuesta `(member_id, service_id)`.
- FK `(member_id, business_id) → members(id, business_id)` y `(service_id, business_id) → services(id, business_id)`, ambas `ON DELETE CASCADE`.
- Índices por `business_id` y `service_id`.

### working_hours

| Columna        | Tipo        | Nulo | Detalle                  |
| -------------- | ----------- | ---- | ------------------------ |
| id             | uuid        | NO   | PK, `gen_random_uuid()`  |
| business_id    | uuid        | NO   | FK `businesses(id)`      |
| member_id      | uuid        | NO   | FK compuesta a `members` |
| dia_semana     | integer     | NO   | `0`–`6`                  |
| hora_inicio    | time        | NO   |                          |
| hora_fin       | time        | NO   | `hora_inicio < hora_fin` |
| creado_en      | timestamptz | NO   | Default `now()`          |
| actualizado_en | timestamptz | NO   | Default `now()`; trigger |

- FK `(member_id, business_id) → members(id, business_id) ON DELETE CASCADE`.
- Exclusión `working_hours_sin_solapamiento_excl`: mismo `member_id`, mismo `dia_semana` y rangos `tsrange(DATE '2000-01-01' + hora_inicio, DATE '2000-01-01' + hora_fin, '[)')` solapados → SQLSTATE `23P01`.
- Índices por `business_id` y `(member_id, dia_semana)`.

### time_off

| Columna        | Tipo        | Nulo | Detalle                  |
| -------------- | ----------- | ---- | ------------------------ |
| id             | uuid        | NO   | PK, `gen_random_uuid()`  |
| business_id    | uuid        | NO   | FK `businesses(id)`      |
| member_id      | uuid        | NO   | FK compuesta a `members` |
| inicio         | timestamptz | NO   |                          |
| fin            | timestamptz | NO   | `inicio < fin`           |
| motivo         | text        | SÍ   |                          |
| creado_en      | timestamptz | NO   | Default `now()`          |
| actualizado_en | timestamptz | NO   | Default `now()`; trigger |

- FK `(member_id, business_id) → members(id, business_id) ON DELETE CASCADE`.
- Índices por `business_id` y `(member_id, inicio)`.

### customers

| Columna           | Tipo        | Nulo | Detalle                             |
| ----------------- | ----------- | ---- | ----------------------------------- |
| id                | uuid        | NO   | PK, `gen_random_uuid()`             |
| business_id       | uuid        | NO   | FK `businesses(id)`                 |
| nombre            | text        | NO   | `btrim` no vacío                    |
| telefono          | text        | NO   | E.164 colombiano: `^\+57[0-9]{10}$` |
| correo            | text        | SÍ   | Opcional                            |
| notas             | text        | SÍ   |                                     |
| autoriza_datos    | boolean     | NO   | Default `false`                     |
| autoriza_whatsapp | boolean     | NO   | Default `false`                     |
| creado_en         | timestamptz | NO   | Default `now()`                     |
| actualizado_en    | timestamptz | NO   | Default `now()`; trigger            |

- `UNIQUE (id, business_id)` y `UNIQUE (business_id, telefono)`: un teléfono repetido dentro del mismo negocio falla con `23505`; el mismo teléfono en otro negocio se permite.
- Índice `customers_business_id_idx`.

### appointments

| Columna               | Tipo        | Nulo | Detalle                                           |
| --------------------- | ----------- | ---- | ------------------------------------------------- |
| id                    | uuid        | NO   | PK, `gen_random_uuid()`                           |
| business_id           | uuid        | NO   | FK `businesses(id)`                               |
| customer_id           | uuid        | NO   | FK compuesta a `customers`                        |
| member_id             | uuid        | NO   | FK compuesta a `members`                          |
| service_id            | uuid        | NO   | FK compuesta a `services`                         |
| servicio_nombre       | text        | NO   | Snapshot; `btrim` no vacío                        |
| duracion_min          | integer     | NO   | Snapshot; `> 0`                                   |
| precio_centavos       | integer     | NO   | Snapshot; `>= 0`                                  |
| precio_final_centavos | integer     | SÍ   | Solo se registra al atender; `>= 0` si no es nulo |
| inicio                | timestamptz | NO   |                                                   |
| fin                   | timestamptz | NO   | `inicio < fin`                                    |
| estado                | text        | NO   | Default `confirmada`; check de 4 estados          |
| origen                | text        | NO   | Default `publico`; check `publico`/`panel`        |
| idempotency_key       | text        | SÍ   | Única por negocio cuando no es nula               |
| creado_en             | timestamptz | NO   | Default `now()`                                   |
| actualizado_en        | timestamptz | NO   | Default `now()`; trigger                          |

- Estados válidos: `confirmada`, `cancelada`, `atendida`, `no_asistio`. `pendiente` no existe.
- FK compuestas a `customers`, `members` y `services`; `UNIQUE (id, business_id)`; `UNIQUE (business_id, idempotency_key)`.
- **Exclusión de solapamientos** `appointments_sin_solapamiento_excl`:
  ```sql
  EXCLUDE USING gist (
    member_id WITH =,
    tstzrange(inicio, fin, '[)') WITH &&
  ) WHERE (estado <> 'cancelada')
  ```
  Dos citas no canceladas del mismo profesional con rangos solapados fallan con `23P01`. Rangos adyacentes `[inicio, fin)` no se solapan. Otro profesional o una cita cancelada quedan fuera de la restricción. Reprogramar es un `UPDATE` del mismo registro.
- Índices: `appointments_member_id_inicio_idx (member_id, inicio)` para disponibilidad y `appointments_business_id_inicio_idx (business_id, inicio)` para agenda; además `customer_id` y `service_id`.
- El snapshot (`servicio_nombre`, `duracion_min`, `precio_centavos`) no se modifica si después se edita el servicio.

### reminders

| Columna         | Tipo        | Nulo | Detalle                         |
| --------------- | ----------- | ---- | ------------------------------- |
| id              | uuid        | NO   | PK, `gen_random_uuid()`         |
| business_id     | uuid        | NO   | FK `businesses(id)`             |
| appointment_id  | uuid        | NO   | FK compuesta a `appointments`   |
| canal           | text        | NO   | `whatsapp` / `correo`           |
| tipo            | text        | NO   | `confirmacion` / `24h` / `2h`   |
| programado_para | timestamptz | NO   |                                 |
| estado          | text        | NO   | Default `programado`; 6 estados |
| intentos        | integer     | NO   | Default `0`; `>= 0`             |
| proximo_intento | timestamptz | SÍ   |                                 |
| enviado_en      | timestamptz | SÍ   |                                 |
| ultimo_error    | text        | SÍ   |                                 |
| creado_en       | timestamptz | NO   | Default `now()`                 |
| actualizado_en  | timestamptz | NO   | Default `now()`; trigger        |

- `UNIQUE (appointment_id, tipo, canal)` para no duplicar el mismo mensaje.
- FK `(appointment_id, business_id) → appointments(id, business_id) ON DELETE CASCADE`.
- Índices `reminders_business_id_idx` y `reminders_estado_programado_para_idx (estado, programado_para)` para la cola.
- Estados: `programado`, `procesando`, `enviado`, `fallido`, `omitido`, `cancelado`.

### appointment_tokens

| Columna        | Tipo        | Nulo | Detalle                                               |
| -------------- | ----------- | ---- | ----------------------------------------------------- |
| id             | uuid        | NO   | PK, `gen_random_uuid()`                               |
| business_id    | uuid        | NO   | FK `businesses(id)`                                   |
| appointment_id | uuid        | NO   | FK compuesta a `appointments`                         |
| token_hash     | text        | NO   | SHA-256 hex minúscula de 64 (`^[0-9a-f]{64}$`), único |
| proposito      | text        | NO   | `confirmacion` / `gestion` / `calendario`             |
| expira_en      | timestamptz | NO   |                                                       |
| revocado_en    | timestamptz | SÍ   |                                                       |
| creado_en      | timestamptz | NO   | Default `now()`                                       |

- El token en claro nunca se guarda; solo su hash. No hay `actualizado_en` (la revocación es un cambio puntual).
- FK `(appointment_id, business_id) → appointments(id, business_id) ON DELETE CASCADE`.
- Índices por `business_id` y `appointment_id`.

### webhook_events (global)

| Columna      | Tipo        | Nulo | Detalle                 |
| ------------ | ----------- | ---- | ----------------------- |
| id           | uuid        | NO   | PK, `gen_random_uuid()` |
| proveedor    | text        | NO   | `btrim` no vacío        |
| event_id     | text        | NO   | `btrim` no vacío        |
| tipo         | text        | SÍ   |                         |
| payload      | jsonb       | NO   | Default `'{}'::jsonb`   |
| recibido_en  | timestamptz | NO   | Default `now()`         |
| procesado_en | timestamptz | SÍ   |                         |

- `UNIQUE (proveedor, event_id)` para idempotencia de webhooks.
- RLS activa sin políticas y sin privilegios para los roles de la app.

### Cambios sobre tablas de la Fase 2

En `0005` se añadieron checks a `businesses`: `slot_interval_min > 0`, `min_advance_min >= 0` y `max_advance_days > 0`. No se alteró ninguna otra definición de `businesses`, `members` ni `subscriptions`.

## 3. Funciones, triggers y privilegios

### Helper de staff

```sql
CREATE OR REPLACE FUNCTION private.is_member_of_user(target_member_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.id = target_member_id
      AND m.user_id = (SELECT auth.uid())
      AND m.activo = true
  );
$$;

REVOKE ALL ON FUNCTION private.is_member_of_user(uuid)
  FROM PUBLIC, anon, authenticated, app_runtime;
GRANT EXECUTE ON FUNCTION private.is_member_of_user(uuid) TO authenticated;
```

- Complementa a `private.user_business_ids()` y `private.is_business_owner(uuid)` de la Fase 2.
- Permite que un `staff` acceda únicamente a sus propias filas en `member_services`, `working_hours`, `time_off` y `appointments`.
- `SECURITY DEFINER`, `search_path = ''`, sin `EXECUTE` para `anon` ni `app_runtime`.

### Triggers

`BEFORE UPDATE` con `private.actualizado_en()` en `services`, `working_hours`, `time_off`, `customers`, `appointments` y `reminders`. `member_services` y `appointment_tokens` solo tienen `creado_en`; `webhook_events` solo tiene `recibido_en`.

### Privilegios

Se revocó todo sobre las 9 tablas nuevas a `PUBLIC`, `anon`, `authenticated` y `app_runtime`. Después se concedió solo a `authenticated`:

| Tabla              | `authenticated`                |
| ------------------ | ------------------------------ |
| services           | SELECT, INSERT, UPDATE         |
| member_services    | SELECT, INSERT, DELETE         |
| working_hours      | SELECT, INSERT, UPDATE, DELETE |
| time_off           | SELECT, INSERT, UPDATE, DELETE |
| customers          | SELECT, INSERT, UPDATE         |
| appointments       | SELECT, INSERT, UPDATE         |
| reminders          | SELECT, INSERT, UPDATE         |
| appointment_tokens | SELECT, INSERT, UPDATE         |
| webhook_events     | ninguno                        |

- Sin `DELETE` en servicios, clientes, citas, recordatorios ni tokens (se desactivan/anonimizan o se conservan como historial).
- `anon` y `app_runtime` no tienen ningún privilegio sobre tablas nuevas; `app_runtime` solo actúa tras `SET LOCAL ROLE`.

## 4. RLS y políticas

RLS activa en las 9 tablas nuevas. Todas las políticas son `TO authenticated`; `webhook_events` no tiene políticas.

| Tabla              | SELECT                                             | INSERT / UPDATE / DELETE                        |
| ------------------ | -------------------------------------------------- | ----------------------------------------------- |
| services           | miembros activos del negocio (`user_business_ids`) | INSERT, UPDATE: solo owner                      |
| member_services    | owner o el propio miembro (`is_member_of_user`)    | INSERT, DELETE: solo owner                      |
| working_hours      | owner o el propio miembro                          | INSERT, UPDATE, DELETE: solo owner              |
| time_off           | owner o el propio miembro                          | INSERT, UPDATE, DELETE: solo owner              |
| customers          | solo owner                                         | INSERT, UPDATE: solo owner                      |
| appointments       | owner o el profesional asignado                    | INSERT: solo owner; UPDATE: owner o el asignado |
| reminders          | solo owner                                         | INSERT, UPDATE: solo owner                      |
| appointment_tokens | solo owner                                         | INSERT, UPDATE: solo owner                      |
| webhook_events     | sin políticas ni privilegios                       | sin políticas ni privilegios                    |

Decisiones:

- El dueño ve y gestiona su negocio; el `staff` solo ve su agenda y sus propios datos operativos (citas, horarios, bloqueos, asignaciones), no clientes, recordatorios ni tokens.
- Las funciones públicas de reserva/cancelación/reprogramación (fases posteriores) serán `SECURITY DEFINER` y escribirán recordatorios/tokens sin exponer esas tablas a `anon`.
- Las pruebas usan `conUsuario`/`conAnonimo` sobre `DATABASE_URL` (`app_runtime`); el rol de migración solo se usa para fixtures y limpieza.

## 5. Configuración inicial

- `src/config/reservas.ts`: `America/Bogota`, `COP`, prefijo `+57`, paso 15 min, antelación mínima 30 min, máximo 60 días de adelanto, buffer 0.
- `src/config/planes.ts`: planes `gratis` (1 profesional, 30 citas/mes, correo), `basico` (2 profesionales, citas ilimitadas, correo y WhatsApp) y `pro` (hasta 8 profesionales, citas ilimitadas, correo y WhatsApp, reportes completos y marca personalizada). `null` en `maxCitasMes` = ilimitadas. Sin precios hasta definir la pasarela.

## 6. Migraciones

- `0005_dominio_negocio.sql`: generada con `npm run db:generate -- --name=dominio_negocio`; crea las 9 tablas, checks, únicos, índices y FKs compuestas. `meta/0005_snapshot.json`.
- `0006_reglas_dominio.sql`: creada con `npm run db:generate -- --custom --name=reglas_dominio`; exclusiones, helper, triggers, revocaciones, grants, RLS y políticas.
- `0000`–`0004` permanecen intactas. Migraciones aplicadas con `npm run db:migrate` tras aprobación explícita.
- `drizzle-kit` registró ambas; no se añadió ninguna tabla ni política fuera de estas migraciones.

## 7. Pruebas y verificación

`npm run test:db` → **41/41** en verde:

- `tests/integration/tenant.test.ts` (15): se mantiene la cobertura de aislamiento y privilegios de la Fase 2.
- `tests/integration/constraints.test.ts` (14):
  - la cita nace `confirmada`, `origen = publico`, `precio_final_centavos` nulo; `pendiente` falla con `23514`;
  - el snapshot no cambia al editar el servicio;
  - checks de rangos, precios, duraciones, nombres y orígenes (`23514`);
  - solapamientos del mismo profesional fallan (`23P01`); adyacentes, otro profesional y canceladas se permiten; cancelar libera el rango; reprogramar actualiza el mismo registro;
  - `working_hours` rechaza tramos solapados del mismo profesional y día (`23P01`) y permite adyacentes, otro día u otro profesional;
  - FKs compuestas rechazan citas, asignaciones, horarios, bloqueos, recordatorios y tokens que referencian datos de otro negocio (`23503`);
  - teléfono duplicado en el mismo negocio falla (`23505`), formato inválido falla (`23514`) y el mismo teléfono en otro negocio se permite;
  - recordatorios: unicidad por cita/tipo/canal (`23505`) y checks de canal/estado/intentos;
  - tokens: hash de 64 hex único (`23505`) y propósito válido (`23514`);
  - `webhook_events`: unicidad por proveedor/evento (`23505`) y checks de texto no vacío;
  - `EXPLAIN` con volumen representativo usa `appointments_member_id_inicio_idx`.
- `tests/integration/rls.test.ts` (12):
  - las 12 tablas (negocio + `webhook_events`) tienen RLS activa; todas las políticas son solo para `authenticated`; se verifica el inventario exacto de políticas nuevas;
  - privilegios exactos de `authenticated` por tabla y ausencia total para `anon` y `app_runtime`; `EXECUTE` del helper solo para `authenticated`; el helper es `SECURITY DEFINER` con `search_path` fijado;
  - `webhook_events` sin privilegios ni acceso para roles de la app;
  - aislamiento de lectura: owner A solo ve A, owner B solo ve B, `anon` no lee nada y `app_runtime` sin `SET ROLE` tampoco;
  - escrituras: owner A gestiona solo A (servicios, asignaciones, horarios, bloqueos, clientes, citas, recordatorios, tokens); escrituras cruzadas fallan con `42501`; `staff A` solo lee/actualiza sus propias filas y no inserta ni borra.
- `tests/unit/config.test.ts` (4): valores iniciales de planes y reservas.

Cierre de fase en verde: `npm run lint`, `npm run typecheck`, `npm run test` (4/4), `npm run build`, `npm run format:check` y `npm run test:db` (41/41).

## 8. Decisiones y pendientes

- `rate_limits`, `push_subscriptions` y la cola de notificaciones push se posponen a sus fases (límite de intentos en Fase 10/17); no se crean tablas vacías sin uso.
- `webhook_events` se crea global y sin acceso para roles de la app; el procesamiento de webhooks usará funciones privilegiadas en su fase.
- Precios de planes no se fijan todavía (Fase 19, pasarela pendiente de elegir).
- La consulta de disponibilidad debe filtrar por `member_id`, `estado <> 'cancelada'` e `inicio` en rango; el índice `appointments(member_id, inicio)` queda verificado para ese acceso. El índice de la exclusión también puede servir `member_id`, pero no el rango de fechas; con volumen realista el planificador prefiere el btree.
- `working_hours` no cruza medianoche (`hora_inicio < hora_fin`), coherente con el plan; si en el futuro se requiere, se resuelve antes de implementar disponibilidad.
- El helper `private.is_member_of_user` no se usa para permisos de escritura de `staff`: las políticas de escritura son solo del owner. El `staff` únicamente actualiza citas propias (por ejemplo, marcar `atendida`/`no_asistio`) dentro de su negocio.
