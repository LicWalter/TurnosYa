# Diseño Fase 2 — Base de datos, RLS estricta y tenancy

> Versión corregida. Reemplaza el diseño anterior, que usaba `USING (true)` para `app_runtime` y hacía que el rol de conexión tuviera privilegios directos. Eso queda prohibido.

## 1. Principio de seguridad

`app_runtime` es **solo el rol de conexión**. No tiene privilegios sobre las tablas. Cada operación abre una transacción, fija los claims del usuario con `set_config(..., true)` y cambia de rol con `SET LOCAL ROLE authenticated` o `SET LOCAL ROLE anon`. Los permisos y las políticas RLS viven en `authenticated` y en `anon`; `app_runtime` únicamente puede adoptar esos roles porque se le conceden como membresías.

Esto sigue el patrón documentado por Supabase para conexiones Postgres directas:

```sql
begin;
select set_config('request.jwt.claims', $claims, true);  -- auth.uid() resuelve
set local role "authenticated";                          -- RLS queda activo
-- consultas
commit;
```

Fuente: [Server: withPostgresClient — Supabase Docs](https://supabase.com/docs/reference/server/middleware-withpostgresclient) y [Row Level Security — Supabase Docs](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 2. Tablas de esta fase

### businesses

| Columna             | Tipo        | Nulo | Detalle                                |
| ------------------- | ----------- | ---- | -------------------------------------- |
| id                  | uuid        | NO   | PK, `gen_random_uuid()`                |
| nombre              | text        | NO   |                                        |
| slug                | text        | NO   | Único; minúsculas, números y guiones   |
| zona_horaria        | text        | NO   | Default `America/Bogota`               |
| logo_url            | text        | SÍ   |                                        |
| color_marca         | text        | SÍ   |                                        |
| moneda              | text        | NO   | Default `COP`; formato ISO de 3 letras |
| slot_interval_min   | integer     | NO   | Default 15                             |
| min_advance_min     | integer     | NO   | Default 30                             |
| max_advance_days    | integer     | NO   | Default 60                             |
| whatsapp_habilitado | boolean     | NO   | Default false                          |
| creado_en           | timestamptz | NO   | Default `now()`                        |
| actualizado_en      | timestamptz | NO   | Default `now()`; trigger               |

**No tiene `plan` ni `estado_suscripcion`.** `subscriptions` es la única fuente de verdad.

### members

| Columna           | Tipo        | Nulo | Detalle                                                      |
| ----------------- | ----------- | ---- | ------------------------------------------------------------ |
| id                | uuid        | NO   | PK, `gen_random_uuid()`                                      |
| business_id       | uuid        | NO   | FK `businesses(id)`                                          |
| user_id           | uuid        | SÍ   | FK `auth.users(id)`; nulo mientras no haya usuario vinculado |
| rol               | text        | NO   | Default `staff`; check `owner`/`staff`                       |
| nombre            | text        | NO   |                                                              |
| foto              | text        | SÍ   |                                                              |
| es_atendible      | boolean     | NO   | Default true                                                 |
| activo            | boolean     | NO   | Default true                                                 |
| estado_invitacion | text        | NO   | Default `pendiente`                                          |
| creado_en         | timestamptz | NO   | Default `now()`                                              |
| actualizado_en    | timestamptz | NO   | Default `now()`; trigger                                     |

Restricciones:

- `UNIQUE (id, business_id)`, necesaria para futuras claves foráneas compuestas.
- Índice único parcial `(business_id, user_id) WHERE user_id IS NOT NULL`.
- Índices por `business_id` y por `user_id` para las políticas RLS.
- FK a `auth.users(id)` añadida en migración SQL personalizada, no en el esquema Drizzle, para no intentar crear el esquema `auth`.

### subscriptions

| Columna            | Tipo        | Nulo | Detalle                                              |
| ------------------ | ----------- | ---- | ---------------------------------------------------- |
| id                 | uuid        | NO   | PK, `gen_random_uuid()`                              |
| business_id        | uuid        | NO   | FK `businesses(id)`, único                           |
| plan               | text        | NO   | `gratis`, `basico`, `pro`                            |
| estado             | text        | NO   | `prueba`, `activa`, `gracia`, `vencida`, `cancelada` |
| periodo_actual_fin | timestamptz | SÍ   |                                                      |
| id_pasarela        | text        | SÍ   |                                                      |
| creado_en          | timestamptz | NO   | Default `now()`                                      |
| actualizado_en     | timestamptz | NO   | Default `now()`; trigger                             |

## 3. Roles y grants

### Rol `app_runtime`

```sql
-- Idempotente: conserva la contraseña definida por el operador.
CREATE ROLE app_runtime; -- solo si no existe
ALTER ROLE app_runtime LOGIN NOINHERIT NOBYPASSRLS;
GRANT authenticated, anon TO app_runtime WITH INHERIT FALSE, SET TRUE;
```

- `LOGIN`: puede autenticarse con su contraseña.
- `NOINHERIT`: no hereda automáticamente los privilegios de `authenticated`/`anon`; debe hacer `SET ROLE`.
- `NOBYPASSRLS`: RLS se aplica siempre.
- **Sin grants sobre tablas.**
- No se le concede `USAGE` sobre `public`; al hacer `SET LOCAL ROLE authenticated`, ese rol sí tiene el `USAGE` necesario.

### Rol `authenticated`

Grants mínimos:

```sql
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, UPDATE ON public.businesses TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.members TO authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
```

Sin `INSERT`/`DELETE` en `businesses`. Sin `DELETE` en `members` (se desactivan). Sin escritura en `subscriptions`.

### Rol `anon`

```sql
REVOKE ALL ON TABLE public.businesses, public.members, public.subscriptions FROM anon;
```

Sin grants sobre tablas. Solo podrá ejecutar funciones públicas concretas en fases posteriores.

### `PUBLIC` y privilegios por defecto

```sql
REVOKE ALL ON TABLE public.businesses, public.members, public.subscriptions
  FROM PUBLIC, anon, authenticated, app_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
```

Se deja `service_role` fuera de estas revocaciones para no romper herramientas administrativas de Supabase, pero **no se usa para consultas normales**. El diseño y las pruebas demuestran que `anon` no tiene privilegios y que `app_runtime` no tiene privilegios directos. Si el proyecto no aplica los privilegios por defecto desde `postgres`, se comprobará con `pg_default_acl` y `has_table_privilege`; no se asumirá.

Fuente: [Securing your API — Supabase Docs](https://supabase.com/docs/guides/api/securing-your-api), sección _Revoke default privileges_.

## 4. Esquema privado y funciones auxiliares

La pertenencia sale de `members`, no de un claim `business_id`. Para evitar recursión en las políticas de `members`, se usa un esquema no expuesto:

```sql
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, app_runtime;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.user_business_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.business_id
  FROM public.members AS m
  WHERE m.user_id = (SELECT auth.uid())
    AND m.activo = true;
$$;

CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members AS m
    WHERE m.business_id = target_business_id
      AND m.user_id = (SELECT auth.uid())
      AND m.rol = 'owner'
      AND m.activo = true
  );
$$;

REVOKE ALL ON FUNCTION private.user_business_ids() FROM PUBLIC, anon, app_runtime;
REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC, anon, app_runtime;
GRANT EXECUTE ON FUNCTION private.user_business_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;
```

- `SECURITY DEFINER` con `search_path = ''` y nombres calificados.
- El propietario debe ser un rol con `BYPASSRLS` (el rol de migración `postgres`). Si no lo fuera, la función volvería a evaluar RLS y podría entrar en recursión; se verificará en pruebas.
- `auth.uid()` lee el `sub` de `request.jwt.claims`; por eso los helpers fijan ese JSON.
- `anon` no puede ejecutar estas funciones.

## 5. Políticas RLS por tabla y operación

Todas las políticas se declaran `TO authenticated`. `app_runtime` no tiene políticas porque no tiene privilegios de tabla; solo adopta `authenticated` o `anon`.

### businesses

```sql
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;

CREATE POLICY businesses_select_members
ON public.businesses FOR SELECT TO authenticated
USING (id IN (SELECT private.user_business_ids()));

CREATE POLICY businesses_update_owner
ON public.businesses FOR UPDATE TO authenticated
USING (private.is_business_owner(id))
WITH CHECK (private.is_business_owner(id));
```

- Miembros activos leen su negocio.
- Solo el dueño actualiza.
- Sin `INSERT` ni `DELETE` para usuarios. La creación será una función `SECURITY DEFINER` en Fase 4.

### members

```sql
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY members_select_owner_or_self
ON public.members FOR SELECT TO authenticated
USING (
  private.is_business_owner(business_id)
  OR (user_id = (SELECT auth.uid()) AND activo = true)
);

CREATE POLICY members_insert_owner
ON public.members FOR INSERT TO authenticated
WITH CHECK (private.is_business_owner(business_id));

CREATE POLICY members_update_owner
ON public.members FOR UPDATE TO authenticated
USING (private.is_business_owner(business_id))
WITH CHECK (private.is_business_owner(business_id));
```

- El dueño ve y gestiona todos los miembros de su negocio.
- El staff ve únicamente su propia fila activa.
- El staff no inserta ni actualiza.
- Sin `DELETE`: se desactiva con `UPDATE activo = false`.

### subscriptions

```sql
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY subscriptions_select_owner
ON public.subscriptions FOR SELECT TO authenticated
USING (private.is_business_owner(business_id));
```

- Solo el dueño lee.
- Sin escritura para usuarios; la pasarela/servidor la escribirá en fases posteriores mediante un mecanismo controlado.

### anon

Sin grants y sin políticas. Cualquier acceso directo falla con `42501` antes de evaluar RLS.

## 6. Helpers de conexión

`src/lib/db/tenant.ts` expone:

- `conUsuario(userId, callback)`: dentro de `sql.begin()`:
  1. `select set_config('request.jwt.claims', $json, true)` con `JSON.stringify({ sub: userId })` como **parámetro**, nunca concatenado.
  2. `SET LOCAL ROLE authenticated` (constante, sin interpolación).
  3. Ejecuta el callback con Drizzle.
- `conAnonimo(callback)`: dentro de `sql.begin()` hace `SET LOCAL ROLE anon` y ejecuta el callback.
- No se exporta un cliente con privilegios para consultas normales.
- `postgres.js` se configura con `prepare: false`, `max: 1` y `ssl: 'require'`.
- Las consultas se esperan secuencialmente; no se usa `parallel` ni pipelines.

## 7. Pooler de Supabase

### Runtime

- **Modo transacción de Supavisor**, puerto **6543**.
- Host: el que muestra **Connect → Transaction pooler** en el panel. No se puede componer desde la región.
- Usuario: `app_runtime.<project_ref>` (rol personalizado a través del shared pooler).
- Contraseña: la de `app_runtime`, definida por el operador.
- SSL: `require`.
- `postgres.js`: `prepare: false`, `max: 1`, `ssl: 'require'`.

El proyecto tiene `db.<ref>.supabase.co` con DNS solo AAAA (IPv6) para conexión directa. La conexión directa no es apta si la red es solo IPv4.

**Riesgo documentado:** Supabase advierte que `postgres.js` pipelinea consultas por defecto y que, con el pooler compartido en modo transacción, esto puede colgar consultas o devolver filas desordenadas; no hay una opción funcional para desactivar el pipeline (`max_pipeline: 0` rompe `sql.begin()`). Mitigación: `max: 1`, consultas estrictamente secuenciales y pruebas contra la conexión real. Si aparecen cuelgues o filas incorrectas, se detiene la fase y se reporta; no se rodea con otra conexión ni con filtros de aplicación.

Fuente: [Connect to your database — Supabase Docs](https://supabase.com/docs/guides/database/connecting-to-postgres) y [Query Postgres with Postgres.js — Supabase Docs](https://supabase.com/docs/guides/database/postgres-js).

### Migraciones

- Preferencia: conexión directa (`db.<ref>.supabase.co:5432`) con el rol `postgres`.
- Si la red no tiene IPv6: **session pooler**, puerto **5432**, usuario `postgres.<project_ref>`. Es una conexión de sesión, adecuada para migraciones y comandos nativos.
- `MIGRATION_DATABASE_URL` está definida en `.env.local` (no versionado) con el session pooler; el operador la gestiona sin compartir su valor.

## 8. Historial de migraciones: Drizzle Kit y Supabase

- `supabase/migrations/` es la **única fuente de verdad**. `drizzle.config.ts` apunta `out` allí.
- Drizzle Kit guarda su journal y snapshots en `supabase/migrations/meta/` y registra las migraciones aplicadas en el esquema `drizzle`, tabla `__drizzle_migrations`.
- **No se usa el runner de Supabase** (`supabase db push`/`supabase migration up`). La tabla `supabase_migrations.schema_migrations` no se utiliza. El CLI de Supabase podría leer los archivos, pero no se ejecuta para no tener dos historiales.
- Las migraciones personalizadas se crean con `drizzle-kit generate --custom --name=...`; se rellena el `migration.sql` y se aplican con `drizzle-kit migrate`.
- Las extensiones ya habilitadas se reflejan en una migración personalizada idempotente:
  ```sql
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net;
  CREATE EXTENSION IF NOT EXISTS btree_gist;
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  ```
  Drizzle la registra como aplicada; al usar `IF NOT EXISTS` no falla contra lo ya existente. No se recrean ni se eliminan extensiones.
- Nunca se edita una migración aplicada; se crea otra.

## 9. Pruebas de aislamiento

Archivo: `tests/integration/tenant.test.ts`.

Preparación:

- `MIGRATION_DATABASE_URL` crea usuarios de `auth.users` y fixtures (negocios, miembros, suscripciones) **solo en `beforeAll`/`afterAll`**.
- Las consultas bajo prueba usan siempre `DATABASE_URL` (rol `app_runtime`) mediante `conUsuario`/`conAnonimo`.
- IDs y correos de prueba únicos por ejecución; limpieza en orden inverso.

Casos:

1. A no lee el negocio, miembros ni suscripción de B.
2. A no modifica el negocio de B: el `UPDATE` devuelve 0 filas y B queda intacto.
3. A no puede insertar un miembro en B: falla por `WITH CHECK` (`42501`).
4. A no puede mover un miembro propio a B: falla por `WITH CHECK`.
5. Un usuario autenticado sin membresía no ve negocios, miembros ni suscripciones.
6. El staff ve solo su fila de miembro, no ve suscripciones y no modifica `businesses`.
7. El dueño ve y gestiona miembros de su negocio; no ve suscripciones de otro negocio.
8. `anon` no tiene privilegios con `has_table_privilege` y un `SELECT` directo falla con `42501`.
9. `app_runtime` tiene `rolbypassrls = false` en `pg_roles`, no tiene privilegios de tabla y un `SELECT` directo antes de `SET ROLE` falla.
10. Dos transacciones seguidas en el mismo cliente (`max: 1`) no heredan claims ni rol: tras `conUsuario` y `conAnonimo`, la siguiente transacción se ejecuta como `app_runtime`, `auth.uid()` es `NULL`, `request.jwt.claims` queda vacío (`''` o `NULL`, porque PostgreSQL convierte en `''` un GUC personalizado restablecido) y la lectura directa de tablas falla. Bajo transaction pooler no se asume que el backend físico (`pg_backend_pid`) sea el mismo; se prueba el estado lógico de la conexión.
11. `set_config` con parámetro funciona y `auth.uid()` resuelve el `sub`; no se concatena JSON.
12. `has_table_privilege` confirma los grants de `authenticated` y la ausencia de grants de `anon`/`app_runtime`.
13. Las migraciones están registradas en Drizzle y el esquema tiene las tablas, políticas y funciones esperadas.

## 10. Prueba de migraciones desde cero

El proyecto es único (`turnoya-dev`). El reinicio se ejecutó el 19 de diciembre de 2026 con confirmación explícita del operador y sin datos que conservar:

1. Se verificó que `businesses`, `members` y `subscriptions` tenían 0 filas, que no quedaban usuarios de prueba y que las cuatro extensiones están fuera de `public` (`pg_catalog`/`extensions`).
2. Se ejecutó, con la conexión de migración:
   ```sql
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   DROP SCHEMA IF EXISTS private CASCADE;
   DROP SCHEMA IF EXISTS drizzle CASCADE;
   ```
   Esto elimina tablas, funciones, políticas y el historial de Drizzle; no toca `auth`, `storage` ni otros esquemas de Supabase. Las extensiones se recrean con `IF NOT EXISTS`; el rol `app_runtime` se conserva y la migración es idempotente.
3. Se ejecutó `npm run db:migrate`: 5 migraciones aplicadas.
4. Se ejecutó `npm run test:db`: 15/15 pruebas en verde, incluidas `has_table_privilege`, RLS, aislamiento entre A y B y la ausencia de herencia de claims/rol.
5. El reinicio es destructivo: no debe repetirse contra una base con datos sin nueva confirmación y respaldo. Si se necesita una base de pruebas separada, se decidirá antes de CI/E2E; no se reutiliza producción.

## 11. Scripts y variables

Scripts nuevos en `package.json`:

| Script        | Comando                                             |
| ------------- | --------------------------------------------------- |
| `db:generate` | `drizzle-kit generate`                              |
| `db:migrate`  | `drizzle-kit migrate`                               |
| `db:studio`   | `drizzle-kit studio`                                |
| `test:db`     | `vitest run --config vitest.integration.config.mts` |

`.env.example` ya contiene `DATABASE_URL` y `MIGRATION_DATABASE_URL` vacíos; se mantienen. No se añaden secretos reales.

## 12. Estado de cierre y riesgos residuales

- **Conexiones configuradas:** `MIGRATION_DATABASE_URL` (session pooler, puerto 5432) y `DATABASE_URL` (transaction pooler, puerto 6543) están en `.env.local`, ignorado por Git. La contraseña de `app_runtime` la gestiona el operador; no se imprime ni se versiona.
- **Host/puerto del pooler:** confirmados por el operador desde el panel de Supabase; no había MCP de Supabase disponible en la sesión.
- **Pipeline de `postgres.js` con pooler transaccional:** las pruebas reales con `max: 1`, `prepare: false` y consultas secuenciales pasaron sin cuelgues ni filas desordenadas. Si en el futuro aparecen, detenerse y reportar; no rodearlo con filtros de aplicación.
- **`postgres@4.3.0` + Drizzle en transacción:** el `tx` de `sql.begin()` no expone `options`; `dbDeTransaccion` adjunta `sql.options` antes de crear la sesión Drizzle. No retirar el ajuste sin actualizar `postgres` y volver a ejecutar `npm run test:db`.
- **Conexión directa IPv6-only:** se usa el session pooler para migraciones y el transaction pooler para runtime.
- **`SECURITY DEFINER` y privilegios por defecto:** validados con `pg_proc`, `pg_roles`, `pg_auth_members`, `has_table_privilege`, `pg_policies` y una tabla de prueba bajo los privilegios por defecto de `postgres`.
- **Reinicio de esquemas:** ya ejecutado una vez con autorización expresa; cualquier nueva ejecución es destructiva y requiere confirmación.

## 13. Documentación oficial consultada

- [Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres): modos, puertos, IPv4/IPv6, `prepare: false`, `max: 1`, SSL.
- [Query Postgres with Postgres.js](https://supabase.com/docs/guides/database/postgres-js): conexión y advertencia de pipeline.
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security): grants, políticas, `WITH CHECK`, funciones `SECURITY DEFINER`, recursión.
- [Securing your API](https://supabase.com/docs/guides/api/securing-your-api): privilegios por defecto y cómo revocarlos.
- [Postgres Roles](https://supabase.com/docs/guides/database/postgres/roles): `anon`, `authenticated`, `service_role`, herencia.
- [Server: withPostgresClient](https://supabase.com/docs/reference/server/middleware-withpostgresclient): patrón `set_config` + `SET LOCAL ROLE` + consulta + commit.
- [Drizzle Kit generate](https://orm.drizzle.team/docs/drizzle-kit-generate): migraciones personalizadas y carpeta de salida.
