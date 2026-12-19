import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Tablas base de la Fase 2. El propietario de las tablas es el rol de migración
 * (`postgres`); los roles de la app nunca las poseen.
 */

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
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("businesses_slug_unique").on(t.slug),
    check(
      "businesses_slug_formato_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    check("businesses_moneda_formato_check", sql`${t.moneda} ~ '^[A-Z]{3}$'`),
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
    rol: text("rol").notNull().default("staff"),
    nombre: text("nombre").notNull(),
    foto: text("foto"),
    esAtendible: boolean("es_atendible").notNull().default(true),
    activo: boolean("activo").notNull().default(true),
    estadoInvitacion: text("estado_invitacion").notNull().default("pendiente"),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("members_rol_check", sql`${t.rol} IN ('owner', 'staff')`),
    unique("members_id_business_id_unique").on(t.id, t.businessId),
    uniqueIndex("members_business_id_user_id_unique")
      .on(t.businessId, t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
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
    idPasarela: text("id_pasarela"),
    creadoEn: timestamp("creado_en", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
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
  ],
);

export type Negocio = typeof businesses.$inferSelect;
export type NuevoNegocio = typeof businesses.$inferInsert;
export type Miembro = typeof members.$inferSelect;
export type NuevoMiembro = typeof members.$inferInsert;
export type Suscripcion = typeof subscriptions.$inferSelect;
export type NuevaSuscripcion = typeof subscriptions.$inferInsert;
