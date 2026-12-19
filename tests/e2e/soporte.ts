import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";

let sqlMigracion: Sql | undefined;

function obtenerSqlMigracion(): Sql {
  if (!sqlMigracion) {
    const url = process.env.MIGRATION_DATABASE_URL;
    if (!url) {
      throw new Error(
        "Falta MIGRATION_DATABASE_URL para crear usuarios de prueba y limpiar datos E2E.",
      );
    }
    sqlMigracion = postgres(url, { max: 1, ssl: "require" });
  }
  return sqlMigracion;
}

/**
 * Crea un usuario de Auth directamente en la base de DESARROLLO, simulando el
 * registro con correo y contraseña. Se usa SQL porque el proyecto tiene la
 * confirmación de correo activa y el SMTP integrado de Supabase limita los
 * envíos por hora; las pruebas E2E no deben depender de correos reales.
 *
 * La fila imita la que escribe Supabase Auth (incluidos los tokens como
 * cadena vacía, que Auth exige no nulos). Solo para tests.
 */
export async function crearUsuarioE2E(datos: {
  email: string;
  password: string;
  nombre: string;
  confirmado?: boolean;
}): Promise<string> {
  const sql = obtenerSqlMigracion();
  const id = randomUUID();

  await sql.begin(async (tx) => {
    await tx`
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, phone,
        email_confirmed_at, confirmation_sent_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, reauthentication_token, phone_change, phone_change_token,
        email_change_sent_at, phone_change_sent_at, recovery_sent_at, reauthentication_sent_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        is_super_admin, is_sso_user, is_anonymous, email_change_confirm_status
      )
      values (
        '00000000-0000-0000-0000-000000000000', ${id}::uuid,
        'authenticated', 'authenticated', ${datos.email},
        extensions.crypt(${datos.password}, extensions.gen_salt('bf')), null,
        ${datos.confirmado ? new Date() : null}, now(),
        '', '', '', '', '', '', '', '',
        now(), now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        ${tx.json({ nombre: datos.nombre })}, now(), now(),
        false, false, false, 0
      )
    `;
    await tx`
      insert into auth.identities (
        provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      )
      values (
        ${id}, ${id}::uuid,
        ${tx.json({
          sub: id,
          email: datos.email,
          email_verified: Boolean(datos.confirmado),
          phone_verified: false,
        })},
        'email', null, now(), now()
      )
    `;
  });

  return id;
}

export async function confirmarCorreo(email: string): Promise<number> {
  const sql = obtenerSqlMigracion();
  const filas = await sql<{ id: string }[]>`
    update auth.users
       set email_confirmed_at = coalesce(email_confirmed_at, now())
     where email = ${email}
    returning id
  `;
  if (filas.length === 1) {
    await sql`
      update auth.identities
         set identity_data = jsonb_set(identity_data, '{email_verified}', 'true'::jsonb),
             updated_at = now()
       where user_id = ${filas[0].id}::uuid
         and provider = 'email'
    `;
  }
  return filas.length;
}

/**
 * Elimina solo los usuarios de prueba indicados y los negocios creados por
 * ellos. Se usa en la base de desarrollo; nunca contra producción.
 */
export async function limpiarDatosE2E(
  emails: readonly string[],
): Promise<void> {
  if (emails.length === 0) {
    return;
  }
  const sql = obtenerSqlMigracion();
  const usuarios = await sql<{ id: string }[]>`
    select id from auth.users where email = any(${[...emails]}::text[])
  `;
  const ids = usuarios.map((usuario) => usuario.id);
  if (ids.length === 0) {
    return;
  }

  const negocios = await sql<{ business_id: string }[]>`
    select distinct business_id
      from public.members
     where user_id = any(${ids}::uuid[])
  `;
  const negociosIds = negocios.map((fila) => fila.business_id);

  if (negociosIds.length > 0) {
    await sql`
      delete from public.appointment_tokens
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.reminders
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.appointments
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.member_services
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.working_hours
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.time_off
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.customers
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.services
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.subscriptions
       where business_id = any(${negociosIds}::uuid[])
    `;
    await sql`
      delete from public.members
       where business_id = any(${negociosIds}::uuid[])
          or user_id = any(${ids}::uuid[])
    `;
    await sql`
      delete from public.businesses
       where id = any(${negociosIds}::uuid[])
    `;
  } else {
    await sql`
      delete from public.members
       where user_id = any(${ids}::uuid[])
    `;
  }

  await sql`
    delete from auth.users where id = any(${ids}::uuid[])
  `;
}

export async function cerrarConexionE2E(): Promise<void> {
  if (sqlMigracion) {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
}
