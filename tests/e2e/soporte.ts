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
      delete from public.rate_limits
       where business_id = any(${negociosIds}::uuid[])
    `;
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

/**
 * Siembra un negocio reservable para pruebas públicas: dueño aceptado, un
 * servicio activo, un profesional que lo atiende y horario todos los días de
 * 09:00 a 12:00 (hora local de Colombia). También crea un cliente con datos
 * reconocibles para comprobar que no se filtran en las respuestas públicas.
 */
export async function sembrarNegocioReservableE2E(datos: {
  userId: string;
  nombreNegocio: string;
  slug: string;
  nombreProfesional: string;
  nombreServicio: string;
  duracionMin?: number;
}): Promise<{ businessId: string; serviceId: string; memberId: string }> {
  const sql = obtenerSqlMigracion();
  const businessId = randomUUID();
  const memberId = randomUUID();
  const serviceId = randomUUID();
  const duracionMin = datos.duracionMin ?? 30;

  await sql.begin(async (tx) => {
    await tx`
      insert into public.businesses (id, nombre, slug)
      values (${businessId}::uuid, ${datos.nombreNegocio}, ${datos.slug})
    `;
    await tx`
      insert into public.members (
        id, business_id, user_id, rol, nombre, activo, es_atendible,
        estado_invitacion
      )
      values (
        ${memberId}::uuid, ${businessId}::uuid, ${datos.userId}::uuid,
        'owner', ${datos.nombreProfesional}, true, true, 'aceptada'
      )
    `;
    await tx`
      insert into public.services (
        id, business_id, nombre, duracion_min, precio_centavos, activo
      )
      values (
        ${serviceId}::uuid, ${businessId}::uuid, ${datos.nombreServicio},
        ${duracionMin}, 5000000, true
      )
    `;
    await tx`
      insert into public.member_services (business_id, member_id, service_id)
      values (
        ${businessId}::uuid, ${memberId}::uuid, ${serviceId}::uuid
      )
    `;
    for (let diaSemana = 0; diaSemana <= 6; diaSemana += 1) {
      await tx`
        insert into public.working_hours (
          business_id, member_id, dia_semana, hora_inicio, hora_fin
        )
        values (
          ${businessId}::uuid, ${memberId}::uuid, ${diaSemana},
          '09:00', '12:00'
        )
      `;
    }
    await tx`
      insert into public.customers (business_id, nombre, telefono)
      values (
        ${businessId}::uuid, 'Cliente Secreto E2E', '+573009998877'
      )
    `;
  });

  return { businessId, serviceId, memberId };
}

/**
 * Crea un miembro staff activo dentro de un negocio ya sembrado, asociado a un
 * usuario de Auth existente. No se marca como atendible para no ocupar el
 * límite de profesionales del plan Gratis.
 */
export async function crearMiembroStaffE2E(datos: {
  businessId: string;
  userId: string;
  nombre: string;
}): Promise<{ memberId: string }> {
  const sql = obtenerSqlMigracion();
  const memberId = randomUUID();
  await sql`
    insert into public.members (
      id, business_id, user_id, rol, nombre, activo, es_atendible,
      estado_invitacion
    )
    values (
      ${memberId}::uuid, ${datos.businessId}::uuid, ${datos.userId}::uuid,
      'staff', ${datos.nombre}, true, false, 'aceptada'
    )
  `;
  return { memberId };
}

/**
 * Inserta un cliente y una cita confirmada directamente para escenarios de
 * agenda que necesitan datos controlados (por ejemplo, probar reversiones o
 * aislamiento del staff). Solo para la base de desarrollo.
 */
export async function insertarCitaE2E(datos: {
  businessId: string;
  memberId: string;
  serviceId: string;
  clienteNombre: string;
  clienteTelefono: string;
  servicioNombre: string;
  inicio: string;
  fin: string;
  precioCentavos?: number;
}): Promise<{ citaId: string; clienteId: string }> {
  const sql = obtenerSqlMigracion();
  const citaId = randomUUID();
  const clienteId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`
      insert into public.customers (id, business_id, nombre, telefono)
      values (
        ${clienteId}::uuid, ${datos.businessId}::uuid,
        ${datos.clienteNombre}, ${datos.clienteTelefono}
      )
    `;
    await tx`
      insert into public.appointments (
        id, business_id, customer_id, member_id, service_id,
        servicio_nombre, duracion_min, precio_centavos, inicio, fin, estado
      )
      values (
        ${citaId}::uuid, ${datos.businessId}::uuid,
        ${clienteId}::uuid, ${datos.memberId}::uuid,
        ${datos.serviceId}::uuid, ${datos.servicioNombre}, 30,
        ${datos.precioCentavos ?? 5000000},
        ${datos.inicio}::timestamptz, ${datos.fin}::timestamptz, 'confirmada'
      )
    `;
  });
  return { citaId, clienteId };
}

/** Fija el plan del negocio de prueba, creando la suscripción si no existe. */
export async function fijarPlanE2E(
  businessId: string,
  plan: "gratis" | "basico" | "pro",
): Promise<void> {
  const sql = obtenerSqlMigracion();
  await sql.begin(async (tx) => {
    await tx`delete from public.subscriptions where business_id = ${businessId}::uuid`;
    await tx`
      insert into public.subscriptions (business_id, plan, estado)
      values (${businessId}::uuid, ${plan}, 'activa')
    `;
  });
}

/** Llena el cupo mensual con citas en días distintos, a las 20:00 de Bogotá. */
export async function llenarCupoE2E(
  datos: { businessId: string; memberId: string; serviceId: string },
  cantidad: number,
): Promise<void> {
  const sql = obtenerSqlMigracion();
  await sql`
    insert into public.appointments (
      business_id, customer_id, member_id, service_id, servicio_nombre,
      duracion_min, precio_centavos, inicio, fin, estado
    )
    select ${datos.businessId}::uuid, c.id, ${datos.memberId}::uuid,
           ${datos.serviceId}::uuid, 'Corte', 30, 5000000,
           d.inicio, d.inicio + interval '30 minutes', 'confirmada'
      from (
        select date_trunc('day', now()) + make_interval(days => n, hours => 1) as inicio
          from generate_series(2, ${cantidad + 1}::int) as n
      ) as d
      cross join (
        select id from public.customers
         where business_id = ${datos.businessId}::uuid limit 1
      ) as c
  `;
}

/**
 * Citas cerradas en este momento y en los 20 días anteriores: cada quinta es
 * una inasistencia y las demás suman un precio final creciente.
 */
export async function sembrarCitasCerradasE2E(datos: {
  businessId: string;
  memberId: string;
  serviceId: string;
}): Promise<void> {
  const sql = obtenerSqlMigracion();
  await sql`
    insert into public.appointments (
      business_id, customer_id, member_id, service_id, servicio_nombre,
      duracion_min, precio_centavos, precio_final_centavos, inicio, fin, estado
    )
    select ${datos.businessId}::uuid, c.id, ${datos.memberId}::uuid,
           ${datos.serviceId}::uuid, 'Corte E2E', 30, 5000000,
           case when n % 5 = 4 then null else 3000000 + n * 100000 end,
           now() - make_interval(days => n),
           now() - make_interval(days => n) + interval '30 minutes',
           case when n % 5 = 4 then 'no_asistio' else 'atendida' end
      from generate_series(0, 19) as n
      cross join (
        select id from public.customers
         where business_id = ${datos.businessId}::uuid limit 1
      ) as c
  `;
}

export async function cerrarConexionE2E(): Promise<void> {
  if (sqlMigracion) {
    await sqlMigracion.end();
    sqlMigracion = undefined;
  }
}
