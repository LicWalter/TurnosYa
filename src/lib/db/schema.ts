import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Tablas base de la Fase 2 y modelo de dominio de la Fase 3.
 *
 * El propietario de las tablas es el rol de migración (`postgres`); los roles
 * de la app nunca las poseen. Toda tabla de negocio lleva `business_id` y las
 * referencias entre tablas de negocio usan claves foráneas compuestas con
 * `business_id` para impedir vínculos cruzados entre negocios.
 *
 * Las restricciones que Drizzle no puede expresar (exclusión por rango,
 * políticas RLS, privilegios y triggers de funciones auxiliares) viven en
 * migraciones SQL personalizadas posteriores.
 */

function marcasDeTiempo() {
  return {
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  };
}

export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nombre: text("nombre").notNull(),
    slug: text("slug").notNull(),
    zonaHoraria: text("zona_horaria").notNull().default("America/Bogota"),
    logoUrl: text("logo_url"),
    colorMarca: text("color_marca"),
    moneda: text("moneda").notNull().default("COP"),
    slotIntervalMin: integer("slot_interval_min").notNull().default(15),
    minAdvanceMin: integer("min_advance_min").notNull().default(30),
    maxAdvanceDays: integer("max_advance_days").notNull().default(60),
    whatsappHabilitado: boolean("whatsapp_habilitado").notNull().default(false),
    // Fecha desde la que se borra; con valor, el negocio está cerrado.
    eliminarDespuesDe: timestamp("eliminar_despues_de", {
      withTimezone: true,
      mode: "date",
    }),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("businesses_slug_unique").on(t.slug),
    check(
      "businesses_slug_formato_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    check("businesses_moneda_formato_check", sql`${t.moneda} ~ '^[A-Z]{3}$'`),
    check("businesses_slot_interval_min_check", sql`${t.slotIntervalMin} > 0`),
    check("businesses_min_advance_min_check", sql`${t.minAdvanceMin} >= 0`),
    check("businesses_max_advance_days_check", sql`${t.maxAdvanceDays} > 0`),
    check(
      "businesses_color_marca_check",
      sql`${t.colorMarca} IS NULL OR ${t.colorMarca} ~ '^#[0-9a-f]{6}$'`,
    ),
  ],
);

export const members = pgTable(
  "members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    // La FK hacia auth.users(id) se añade en una migración SQL personalizada
    // para no incluir el esquema de Supabase Auth en el esquema Drizzle.
    userId: uuid("user_id"),
    // Correo de contacto del miembro, normalizado (minusculas, sin espacios).
    // Vincula una invitacion pendiente con la cuenta de Auth al aceptarla.
    correo: text("correo"),
    rol: text("rol").notNull().default("staff"),
    nombre: text("nombre").notNull(),
    foto: text("foto"),
    esAtendible: boolean("es_atendible").notNull().default(true),
    activo: boolean("activo").notNull().default(true),
    estadoInvitacion: text("estado_invitacion").notNull().default("aceptada"),
    ...marcasDeTiempo(),
  },
  (t) => [
    check("members_rol_check", sql`${t.rol} IN ('owner', 'staff')`),
    check(
      "members_estado_invitacion_check",
      sql`${t.estadoInvitacion} IN ('pendiente', 'aceptada')`,
    ),
    check(
      "members_invitacion_pendiente_check",
      sql`${t.estadoInvitacion} = 'aceptada' OR (${t.userId} IS NULL AND ${t.activo} = false)`,
    ),
    check(
      "members_correo_formato_check",
      sql`${t.correo} IS NULL OR (${t.correo} = lower(btrim(${t.correo})) AND char_length(${t.correo}) <= 254 AND ${t.correo} ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$')`,
    ),
    unique("members_id_business_id_unique").on(t.id, t.businessId),
    uniqueIndex("members_business_id_user_id_unique")
      .on(t.businessId, t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
    uniqueIndex("members_business_id_correo_unique")
      .on(t.businessId, t.correo)
      .where(sql`${t.correo} IS NOT NULL`),
    index("members_business_id_idx").on(t.businessId),
    index("members_user_id_idx").on(t.userId),
  ],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    plan: text("plan").notNull(),
    estado: text("estado").notNull(),
    periodoActualFin: timestamp("periodo_actual_fin", {
      withTimezone: true,
      mode: "date",
    }),
    /** Fuente de pago en Wompi; nunca datos de la tarjeta. */
    idPasarela: text("id_pasarela"),
    correoPago: text("correo_pago"),
    pruebaUsadaEn: timestamp("prueba_usada_en", {
      withTimezone: true,
      mode: "date",
    }),
    planSiguiente: text("plan_siguiente"),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("subscriptions_business_id_unique").on(t.businessId),
    check(
      "subscriptions_plan_check",
      sql`${t.plan} IN ('gratis', 'basico', 'pro')`,
    ),
    check(
      "subscriptions_estado_check",
      sql`${t.estado} IN ('prueba', 'activa', 'gracia', 'vencida', 'cancelada')`,
    ),
    check(
      "subscriptions_plan_siguiente_check",
      sql`${t.planSiguiente} IN ('basico', 'pro')`,
    ),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    nombre: text("nombre").notNull(),
    duracionMin: integer("duracion_min").notNull(),
    precioCentavos: integer("precio_centavos").notNull(),
    activo: boolean("activo").notNull().default(true),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("services_id_business_id_unique").on(t.id, t.businessId),
    check("services_nombre_check", sql`char_length(btrim(${t.nombre})) > 0`),
    check("services_duracion_min_check", sql`${t.duracionMin} > 0`),
    check("services_precio_centavos_check", sql`${t.precioCentavos} >= 0`),
    index("services_business_id_idx").on(t.businessId),
  ],
);

export const memberServices = pgTable(
  "member_services",
  {
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    memberId: uuid("member_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({
      name: "member_services_pk",
      columns: [t.memberId, t.serviceId],
    }),
    foreignKey({
      name: "member_services_member_fk",
      columns: [t.memberId, t.businessId],
      foreignColumns: [members.id, members.businessId],
    }).onDelete("cascade"),
    foreignKey({
      name: "member_services_service_fk",
      columns: [t.serviceId, t.businessId],
      foreignColumns: [services.id, services.businessId],
    }).onDelete("cascade"),
    index("member_services_business_id_idx").on(t.businessId),
    index("member_services_service_id_idx").on(t.serviceId),
  ],
);

export const workingHours = pgTable(
  "working_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    memberId: uuid("member_id").notNull(),
    diaSemana: integer("dia_semana").notNull(),
    horaInicio: time("hora_inicio").notNull(),
    horaFin: time("hora_fin").notNull(),
    ...marcasDeTiempo(),
  },
  (t) => [
    check(
      "working_hours_dia_semana_check",
      sql`${t.diaSemana} BETWEEN 0 AND 6`,
    ),
    check(
      "working_hours_rango_horas_check",
      sql`${t.horaInicio} < ${t.horaFin}`,
    ),
    foreignKey({
      name: "working_hours_member_fk",
      columns: [t.memberId, t.businessId],
      foreignColumns: [members.id, members.businessId],
    }).onDelete("cascade"),
    index("working_hours_business_id_idx").on(t.businessId),
    index("working_hours_member_id_dia_semana_idx").on(t.memberId, t.diaSemana),
  ],
);

export const timeOff = pgTable(
  "time_off",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    memberId: uuid("member_id").notNull(),
    inicio: timestamp("inicio", { withTimezone: true, mode: "date" }).notNull(),
    fin: timestamp("fin", { withTimezone: true, mode: "date" }).notNull(),
    motivo: text("motivo"),
    ...marcasDeTiempo(),
  },
  (t) => [
    check("time_off_rango_check", sql`${t.inicio} < ${t.fin}`),
    foreignKey({
      name: "time_off_member_fk",
      columns: [t.memberId, t.businessId],
      foreignColumns: [members.id, members.businessId],
    }).onDelete("cascade"),
    index("time_off_business_id_idx").on(t.businessId),
    index("time_off_member_id_inicio_idx").on(t.memberId, t.inicio),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    nombre: text("nombre").notNull(),
    // Solo es nulo si el cliente fue anonimizado.
    telefono: text("telefono"),
    correo: text("correo"),
    notas: text("notas"),
    autorizaDatos: boolean("autoriza_datos").notNull().default(false),
    autorizaWhatsapp: boolean("autoriza_whatsapp").notNull().default(false),
    anonimizadoEn: timestamp("anonimizado_en", {
      withTimezone: true,
      mode: "date",
    }),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("customers_id_business_id_unique").on(t.id, t.businessId),
    unique("customers_business_id_telefono_unique").on(
      t.businessId,
      t.telefono,
    ),
    check("customers_nombre_check", sql`char_length(btrim(${t.nombre})) > 0`),
    check(
      "customers_telefono_e164_co_check",
      sql`${t.telefono} ~ '^\\+57[0-9]{10}$'`,
    ),
    check(
      "customers_anonimizado_check",
      sql`(${t.anonimizadoEn} IS NULL AND ${t.telefono} IS NOT NULL) OR (${t.anonimizadoEn} IS NOT NULL AND ${t.telefono} IS NULL AND ${t.correo} IS NULL AND ${t.notas} IS NULL)`,
    ),
    index("customers_business_id_idx").on(t.businessId),
  ],
);

/** Autorizaciones de clientes y aceptación de términos (migración 0022). */
export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id"),
    // La FK hacia auth.users(id) vive en la migración SQL.
    userId: uuid("user_id"),
    tipo: text("tipo").notNull(),
    version: text("version").notNull(),
    origen: text("origen").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "consents_customer_fk",
      columns: [t.customerId, t.businessId],
      foreignColumns: [customers.id, customers.businessId],
    }).onDelete("cascade"),
    index("consents_business_id_idx").on(t.businessId),
    index("consents_user_id_idx").on(t.userId),
  ],
);

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    customerId: uuid("customer_id").notNull(),
    memberId: uuid("member_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    // Snapshot del servicio al reservar: no cambia si luego se edita el
    // servicio. El precio final solo se registra al atender.
    servicioNombre: text("servicio_nombre").notNull(),
    duracionMin: integer("duracion_min").notNull(),
    precioCentavos: integer("precio_centavos").notNull(),
    precioFinalCentavos: integer("precio_final_centavos"),
    inicio: timestamp("inicio", { withTimezone: true, mode: "date" }).notNull(),
    fin: timestamp("fin", { withTimezone: true, mode: "date" }).notNull(),
    estado: text("estado").notNull().default("confirmada"),
    origen: text("origen").notNull().default("publico"),
    idempotencyKey: text("idempotency_key"),
    // Respuesta del cliente por botones de WhatsApp (Fase 14). «Confirmar»
    // registra aquí la respuesta sin cambiar `estado`; «Cancelar» además pasa
    // la cita a `cancelada`.
    respuestaCliente: text("respuesta_cliente"),
    respondidoEn: timestamp("respondido_en", {
      withTimezone: true,
      mode: "date",
    }),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("appointments_id_business_id_unique").on(t.id, t.businessId),
    unique("appointments_business_id_idempotency_key_unique").on(
      t.businessId,
      t.idempotencyKey,
    ),
    check(
      "appointments_servicio_nombre_check",
      sql`char_length(btrim(${t.servicioNombre})) > 0`,
    ),
    check("appointments_duracion_min_check", sql`${t.duracionMin} > 0`),
    check("appointments_precio_centavos_check", sql`${t.precioCentavos} >= 0`),
    check(
      "appointments_precio_final_centavos_check",
      sql`${t.precioFinalCentavos} IS NULL OR ${t.precioFinalCentavos} >= 0`,
    ),
    check("appointments_rango_check", sql`${t.inicio} < ${t.fin}`),
    check(
      "appointments_estado_check",
      sql`${t.estado} IN ('confirmada', 'cancelada', 'atendida', 'no_asistio')`,
    ),
    check(
      "appointments_origen_check",
      sql`${t.origen} IN ('publico', 'panel')`,
    ),
    check(
      "appointments_respuesta_cliente_check",
      sql`${t.respuestaCliente} IS NULL OR ${t.respuestaCliente} IN ('confirmada', 'cancelada')`,
    ),
    foreignKey({
      name: "appointments_customer_fk",
      columns: [t.customerId, t.businessId],
      foreignColumns: [customers.id, customers.businessId],
    }),
    foreignKey({
      name: "appointments_member_fk",
      columns: [t.memberId, t.businessId],
      foreignColumns: [members.id, members.businessId],
    }),
    foreignKey({
      name: "appointments_service_fk",
      columns: [t.serviceId, t.businessId],
      foreignColumns: [services.id, services.businessId],
    }),
    index("appointments_member_id_inicio_idx").on(t.memberId, t.inicio),
    index("appointments_business_id_inicio_idx").on(t.businessId, t.inicio),
    index("appointments_customer_id_idx").on(t.customerId),
    index("appointments_service_id_idx").on(t.serviceId),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    appointmentId: uuid("appointment_id").notNull(),
    canal: text("canal").notNull(),
    tipo: text("tipo").notNull(),
    programadoPara: timestamp("programado_para", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    estado: text("estado").notNull().default("programado"),
    intentos: integer("intentos").notNull().default(0),
    proximoIntento: timestamp("proximo_intento", {
      withTimezone: true,
      mode: "date",
    }),
    enviadoEn: timestamp("enviado_en", { withTimezone: true, mode: "date" }),
    ultimoError: text("ultimo_error"),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("reminders_appointment_tipo_canal_unique").on(
      t.appointmentId,
      t.tipo,
      t.canal,
    ),
    check("reminders_canal_check", sql`${t.canal} IN ('whatsapp', 'correo')`),
    check(
      "reminders_tipo_check",
      sql`${t.tipo} IN ('confirmacion', '24h', '2h')`,
    ),
    check(
      "reminders_estado_check",
      sql`${t.estado} IN ('programado', 'procesando', 'enviado', 'fallido', 'omitido', 'cancelado')`,
    ),
    check("reminders_intentos_check", sql`${t.intentos} >= 0`),
    foreignKey({
      name: "reminders_appointment_fk",
      columns: [t.appointmentId, t.businessId],
      foreignColumns: [appointments.id, appointments.businessId],
    }).onDelete("cascade"),
    index("reminders_business_id_idx").on(t.businessId),
    index("reminders_estado_programado_para_idx").on(
      t.estado,
      t.programadoPara,
    ),
  ],
);

export const appointmentTokens = pgTable(
  "appointment_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    appointmentId: uuid("appointment_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    proposito: text("proposito").notNull(),
    expiraEn: timestamp("expira_en", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    revocadoEn: timestamp("revocado_en", { withTimezone: true, mode: "date" }),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("appointment_tokens_token_hash_unique").on(t.tokenHash),
    check(
      "appointment_tokens_token_hash_check",
      sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "appointment_tokens_proposito_check",
      sql`${t.proposito} IN ('confirmacion', 'gestion', 'calendario')`,
    ),
    foreignKey({
      name: "appointment_tokens_appointment_fk",
      columns: [t.appointmentId, t.businessId],
      foreignColumns: [appointments.id, appointments.businessId],
    }).onDelete("cascade"),
    index("appointment_tokens_business_id_idx").on(t.businessId),
    index("appointment_tokens_appointment_id_idx").on(t.appointmentId),
  ],
);

/**
 * Tabla global (única excepción sin `business_id`) para idempotencia de
 * webhooks. No se expone a los roles de la app; el procesamiento de webhooks
 * usará funciones privilegiadas en su fase.
 */
/** Un registro por intento de cobro; solo escribe `pagos_worker` por RPC. */
export const subscriptionPayments = pgTable(
  "subscription_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    plan: text("plan").notNull(),
    montoCentavos: bigint("monto_centavos", { mode: "number" }).notNull(),
    moneda: text("moneda").notNull().default("COP"),
    referencia: text("referencia").notNull(),
    fuentePago: text("fuente_pago").notNull(),
    transaccionId: text("transaccion_id"),
    estado: text("estado").notNull().default("pendiente"),
    revisadoEn: timestamp("revisado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("subscription_payments_referencia_unique").on(t.referencia),
    unique("subscription_payments_transaccion_unique").on(t.transaccionId),
    check(
      "subscription_payments_plan_check",
      sql`${t.plan} IN ('basico', 'pro')`,
    ),
    check("subscription_payments_monto_check", sql`${t.montoCentavos} > 0`),
    check("subscription_payments_moneda_check", sql`${t.moneda} = 'COP'`),
    check(
      "subscription_payments_estado_check",
      sql`${t.estado} IN ('pendiente', 'aprobado', 'rechazado', 'error', 'anulado')`,
    ),
    uniqueIndex("subscription_payments_un_pendiente_idx")
      .on(t.businessId)
      .where(sql`${t.estado} = 'pendiente'`),
    index("subscription_payments_business_id_creado_en_idx").on(
      t.businessId,
      t.creadoEn.desc(),
    ),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proveedor: text("proveedor").notNull(),
    eventoId: text("event_id").notNull(),
    tipo: text("tipo"),
    payload: jsonb("payload")
      .notNull()
      .default(sql`'{}'::jsonb`),
    resultado: jsonb("resultado"),
    recibidoEn: timestamp("recibido_en", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
    procesadoEn: timestamp("procesado_en", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (t) => [
    unique("webhook_events_proveedor_evento_id_unique").on(
      t.proveedor,
      t.eventoId,
    ),
    check(
      "webhook_events_proveedor_check",
      sql`char_length(btrim(${t.proveedor})) > 0`,
    ),
    check(
      "webhook_events_evento_id_check",
      sql`char_length(btrim(${t.eventoId})) > 0`,
    ),
  ],
);

/** Avisos al dueño: evento visible en la app y cola de correo (Fase 15). */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    appointmentId: uuid("appointment_id").notNull(),
    tipo: text("tipo").notNull(),
    inicio: timestamp("inicio", { withTimezone: true, mode: "date" }).notNull(),
    inicioAnterior: timestamp("inicio_anterior", {
      withTimezone: true,
      mode: "date",
    }),
    leidaEn: timestamp("leida_en", { withTimezone: true, mode: "date" }),
    correoEstado: text("correo_estado").notNull().default("programado"),
    correoIntentos: integer("correo_intentos").notNull().default(0),
    correoProximoIntento: timestamp("correo_proximo_intento", {
      withTimezone: true,
      mode: "date",
    }),
    correoError: text("correo_error"),
    ...marcasDeTiempo(),
  },
  (t) => [
    check(
      "notifications_tipo_check",
      sql`${t.tipo} IN ('cancelada', 'reprogramada')`,
    ),
    check(
      "notifications_correo_estado_check",
      sql`${t.correoEstado} IN ('programado', 'procesando', 'enviado', 'fallido', 'omitido')`,
    ),
    check("notifications_correo_intentos_check", sql`${t.correoIntentos} >= 0`),
    foreignKey({
      name: "notifications_appointment_fk",
      columns: [t.appointmentId, t.businessId],
      foreignColumns: [appointments.id, appointments.businessId],
    }).onDelete("cascade"),
    index("notifications_business_id_creado_en_idx").on(
      t.businessId,
      t.creadoEn,
    ),
    index("notifications_correo_estado_idx").on(t.correoEstado, t.creadoEn),
    index("notifications_appointment_id_idx").on(t.appointmentId),
  ],
);

/** Dispositivos del dueño con push activo. Solo por RPC (migración 0024). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    // La FK hacia auth.users(id) vive en la migración SQL.
    userId: uuid("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("push_subscriptions_endpoint_unique").on(t.endpoint),
    unique("push_subscriptions_id_business_id_unique").on(t.id, t.businessId),
    check(
      "push_subscriptions_formato_check",
      sql`${t.endpoint} LIKE 'https://%' AND char_length(${t.endpoint}) <= 1000 AND char_length(${t.p256dh}) <= 120 AND char_length(${t.auth}) <= 40`,
    ),
    index("push_subscriptions_business_id_idx").on(t.businessId),
    index("push_subscriptions_user_id_idx").on(t.userId),
  ],
);

/** Cola de push: una fila por evento y dispositivo. */
export const pushDeliveries = pgTable(
  "push_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").notNull(),
    appointmentId: uuid("appointment_id").notNull(),
    tipo: text("tipo").notNull(),
    inicio: timestamp("inicio", { withTimezone: true, mode: "date" }).notNull(),
    estado: text("estado").notNull().default("programado"),
    intentos: integer("intentos").notNull().default(0),
    proximoIntento: timestamp("proximo_intento", {
      withTimezone: true,
      mode: "date",
    }),
    ultimoError: text("ultimo_error"),
    ...marcasDeTiempo(),
  },
  (t) => [
    check(
      "push_deliveries_tipo_check",
      sql`${t.tipo} IN ('nueva', 'cancelada', 'reprogramada')`,
    ),
    check(
      "push_deliveries_estado_check",
      sql`${t.estado} IN ('programado', 'procesando', 'enviado', 'fallido')`,
    ),
    foreignKey({
      name: "push_deliveries_subscription_fk",
      columns: [t.subscriptionId, t.businessId],
      foreignColumns: [pushSubscriptions.id, pushSubscriptions.businessId],
    }).onDelete("cascade"),
    foreignKey({
      name: "push_deliveries_appointment_fk",
      columns: [t.appointmentId, t.businessId],
      foreignColumns: [appointments.id, appointments.businessId],
    }).onDelete("cascade"),
    index("push_deliveries_business_id_idx").on(t.businessId),
    index("push_deliveries_subscription_id_idx").on(t.subscriptionId),
    index("push_deliveries_appointment_id_idx").on(t.appointmentId),
    index("push_deliveries_estado_idx").on(t.estado, t.creadoEn),
  ],
);

export type Negocio = typeof businesses.$inferSelect;
export type NuevoNegocio = typeof businesses.$inferInsert;
export type Miembro = typeof members.$inferSelect;
export type NuevoMiembro = typeof members.$inferInsert;
export type Suscripcion = typeof subscriptions.$inferSelect;
export type NuevaSuscripcion = typeof subscriptions.$inferInsert;
export type Servicio = typeof services.$inferSelect;
export type NuevoServicio = typeof services.$inferInsert;
export type AsignacionServicio = typeof memberServices.$inferSelect;
export type NuevaAsignacionServicio = typeof memberServices.$inferInsert;
export type HorarioAtencion = typeof workingHours.$inferSelect;
export type NuevoHorarioAtencion = typeof workingHours.$inferInsert;
export type Bloqueo = typeof timeOff.$inferSelect;
export type NuevoBloqueo = typeof timeOff.$inferInsert;
export type Cliente = typeof customers.$inferSelect;
export type NuevoCliente = typeof customers.$inferInsert;
export type Cita = typeof appointments.$inferSelect;
export type NuevaCita = typeof appointments.$inferInsert;
export type Recordatorio = typeof reminders.$inferSelect;
export type NuevoRecordatorio = typeof reminders.$inferInsert;
export type TokenCita = typeof appointmentTokens.$inferSelect;
export type NuevoTokenCita = typeof appointmentTokens.$inferInsert;
/**
 * Límite de intentos por negocio y clave (por ejemplo IP anonimizada con hash)
 * en ventanas fijas. Solo la escriben funciones públicas privilegiadas; el
 * dueño puede leer los contadores de su negocio y el resto de roles no tiene
 * privilegios sobre la tabla.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    clave: text("clave").notNull(),
    ventanaInicio: timestamp("ventana_inicio", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    contador: integer("contador").notNull().default(0),
    ...marcasDeTiempo(),
  },
  (t) => [
    unique("rate_limits_business_id_clave_ventana_unique").on(
      t.businessId,
      t.clave,
      t.ventanaInicio,
    ),
    check("rate_limits_clave_check", sql`char_length(btrim(${t.clave})) > 0`),
    check("rate_limits_contador_check", sql`${t.contador} >= 0`),
    index("rate_limits_business_id_ventana_idx").on(
      t.businessId,
      t.ventanaInicio,
    ),
  ],
);

export type EventoWebhook = typeof webhookEvents.$inferSelect;
export type NuevoEventoWebhook = typeof webhookEvents.$inferInsert;
export type LimiteIntentos = typeof rateLimits.$inferSelect;
export type NuevoLimiteIntentos = typeof rateLimits.$inferInsert;
