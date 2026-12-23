CREATE TABLE "businesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"slug" text NOT NULL,
	"zona_horaria" text DEFAULT 'America/Bogota' NOT NULL,
	"logo_url" text,
	"color_marca" text,
	"moneda" text DEFAULT 'COP' NOT NULL,
	"slot_interval_min" integer DEFAULT 15 NOT NULL,
	"min_advance_min" integer DEFAULT 30 NOT NULL,
	"max_advance_days" integer DEFAULT 60 NOT NULL,
	"whatsapp_habilitado" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "businesses_slug_unique" UNIQUE("slug"),
	CONSTRAINT "businesses_slug_formato_check" CHECK ("businesses"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "businesses_moneda_formato_check" CHECK ("businesses"."moneda" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"user_id" uuid,
	"rol" text DEFAULT 'staff' NOT NULL,
	"nombre" text NOT NULL,
	"foto" text,
	"es_atendible" boolean DEFAULT true NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"estado_invitacion" text DEFAULT 'pendiente' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "members_id_business_id_unique" UNIQUE("id","business_id"),
	CONSTRAINT "members_rol_check" CHECK ("members"."rol" IN ('owner', 'staff'))
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"estado" text NOT NULL,
	"periodo_actual_fin" timestamp with time zone,
	"id_pasarela" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_business_id_unique" UNIQUE("business_id"),
	CONSTRAINT "subscriptions_plan_check" CHECK ("subscriptions"."plan" IN ('gratis', 'basico', 'pro')),
	CONSTRAINT "subscriptions_estado_check" CHECK ("subscriptions"."estado" IN ('prueba', 'activa', 'gracia', 'vencida', 'cancelada'))
);
--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "members_business_id_user_id_unique" ON "members" USING btree ("business_id","user_id") WHERE "members"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "members_business_id_idx" ON "members" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "members_user_id_idx" ON "members" USING btree ("user_id");