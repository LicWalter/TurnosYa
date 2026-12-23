CREATE TABLE "appointment_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"appointment_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"proposito" text NOT NULL,
	"expira_en" timestamp with time zone NOT NULL,
	"revocado_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "appointment_tokens_token_hash_check" CHECK ("appointment_tokens"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "appointment_tokens_proposito_check" CHECK ("appointment_tokens"."proposito" IN ('confirmacion', 'gestion', 'calendario'))
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"servicio_nombre" text NOT NULL,
	"duracion_min" integer NOT NULL,
	"precio_centavos" integer NOT NULL,
	"precio_final_centavos" integer,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"estado" text DEFAULT 'confirmada' NOT NULL,
	"origen" text DEFAULT 'publico' NOT NULL,
	"idempotency_key" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointments_id_business_id_unique" UNIQUE("id","business_id"),
	CONSTRAINT "appointments_business_id_idempotency_key_unique" UNIQUE("business_id","idempotency_key"),
	CONSTRAINT "appointments_servicio_nombre_check" CHECK (char_length(btrim("appointments"."servicio_nombre")) > 0),
	CONSTRAINT "appointments_duracion_min_check" CHECK ("appointments"."duracion_min" > 0),
	CONSTRAINT "appointments_precio_centavos_check" CHECK ("appointments"."precio_centavos" >= 0),
	CONSTRAINT "appointments_precio_final_centavos_check" CHECK ("appointments"."precio_final_centavos" IS NULL OR "appointments"."precio_final_centavos" >= 0),
	CONSTRAINT "appointments_rango_check" CHECK ("appointments"."inicio" < "appointments"."fin"),
	CONSTRAINT "appointments_estado_check" CHECK ("appointments"."estado" IN ('confirmada', 'cancelada', 'atendida', 'no_asistio')),
	CONSTRAINT "appointments_origen_check" CHECK ("appointments"."origen" IN ('publico', 'panel'))
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"telefono" text NOT NULL,
	"correo" text,
	"notas" text,
	"autoriza_datos" boolean DEFAULT false NOT NULL,
	"autoriza_whatsapp" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_id_business_id_unique" UNIQUE("id","business_id"),
	CONSTRAINT "customers_business_id_telefono_unique" UNIQUE("business_id","telefono"),
	CONSTRAINT "customers_nombre_check" CHECK (char_length(btrim("customers"."nombre")) > 0),
	CONSTRAINT "customers_telefono_e164_co_check" CHECK ("customers"."telefono" ~ '^\+57[0-9]{10}$')
);
--> statement-breakpoint
CREATE TABLE "member_services" (
	"business_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_services_pk" PRIMARY KEY("member_id","service_id")
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"appointment_id" uuid NOT NULL,
	"canal" text NOT NULL,
	"tipo" text NOT NULL,
	"programado_para" timestamp with time zone NOT NULL,
	"estado" text DEFAULT 'programado' NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"proximo_intento" timestamp with time zone,
	"enviado_en" timestamp with time zone,
	"ultimo_error" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_appointment_tipo_canal_unique" UNIQUE("appointment_id","tipo","canal"),
	CONSTRAINT "reminders_canal_check" CHECK ("reminders"."canal" IN ('whatsapp', 'correo')),
	CONSTRAINT "reminders_tipo_check" CHECK ("reminders"."tipo" IN ('confirmacion', '24h', '2h')),
	CONSTRAINT "reminders_estado_check" CHECK ("reminders"."estado" IN ('programado', 'procesando', 'enviado', 'fallido', 'omitido', 'cancelado')),
	CONSTRAINT "reminders_intentos_check" CHECK ("reminders"."intentos" >= 0)
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"duracion_min" integer NOT NULL,
	"precio_centavos" integer NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_id_business_id_unique" UNIQUE("id","business_id"),
	CONSTRAINT "services_nombre_check" CHECK (char_length(btrim("services"."nombre")) > 0),
	CONSTRAINT "services_duracion_min_check" CHECK ("services"."duracion_min" > 0),
	CONSTRAINT "services_precio_centavos_check" CHECK ("services"."precio_centavos" >= 0)
);
--> statement-breakpoint
CREATE TABLE "time_off" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"motivo" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_off_rango_check" CHECK ("time_off"."inicio" < "time_off"."fin")
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proveedor" text NOT NULL,
	"event_id" text NOT NULL,
	"tipo" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recibido_en" timestamp with time zone DEFAULT now() NOT NULL,
	"procesado_en" timestamp with time zone,
	CONSTRAINT "webhook_events_proveedor_evento_id_unique" UNIQUE("proveedor","event_id"),
	CONSTRAINT "webhook_events_proveedor_check" CHECK (char_length(btrim("webhook_events"."proveedor")) > 0),
	CONSTRAINT "webhook_events_evento_id_check" CHECK (char_length(btrim("webhook_events"."event_id")) > 0)
);
--> statement-breakpoint
CREATE TABLE "working_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"dia_semana" integer NOT NULL,
	"hora_inicio" time NOT NULL,
	"hora_fin" time NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "working_hours_dia_semana_check" CHECK ("working_hours"."dia_semana" BETWEEN 0 AND 6),
	CONSTRAINT "working_hours_rango_horas_check" CHECK ("working_hours"."hora_inicio" < "working_hours"."hora_fin")
);
--> statement-breakpoint
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_appointment_fk" FOREIGN KEY ("appointment_id","business_id") REFERENCES "public"."appointments"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_fk" FOREIGN KEY ("customer_id","business_id") REFERENCES "public"."customers"("id","business_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_member_fk" FOREIGN KEY ("member_id","business_id") REFERENCES "public"."members"("id","business_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_service_fk" FOREIGN KEY ("service_id","business_id") REFERENCES "public"."services"("id","business_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_services" ADD CONSTRAINT "member_services_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_services" ADD CONSTRAINT "member_services_member_fk" FOREIGN KEY ("member_id","business_id") REFERENCES "public"."members"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_services" ADD CONSTRAINT "member_services_service_fk" FOREIGN KEY ("service_id","business_id") REFERENCES "public"."services"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_appointment_fk" FOREIGN KEY ("appointment_id","business_id") REFERENCES "public"."appointments"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_member_fk" FOREIGN KEY ("member_id","business_id") REFERENCES "public"."members"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_member_fk" FOREIGN KEY ("member_id","business_id") REFERENCES "public"."members"("id","business_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_tokens_business_id_idx" ON "appointment_tokens" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "appointment_tokens_appointment_id_idx" ON "appointment_tokens" USING btree ("appointment_id");--> statement-breakpoint
CREATE INDEX "appointments_member_id_inicio_idx" ON "appointments" USING btree ("member_id","inicio");--> statement-breakpoint
CREATE INDEX "appointments_business_id_inicio_idx" ON "appointments" USING btree ("business_id","inicio");--> statement-breakpoint
CREATE INDEX "appointments_customer_id_idx" ON "appointments" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "appointments_service_id_idx" ON "appointments" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "customers_business_id_idx" ON "customers" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "member_services_business_id_idx" ON "member_services" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "member_services_service_id_idx" ON "member_services" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "reminders_business_id_idx" ON "reminders" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "reminders_estado_programado_para_idx" ON "reminders" USING btree ("estado","programado_para");--> statement-breakpoint
CREATE INDEX "services_business_id_idx" ON "services" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "time_off_business_id_idx" ON "time_off" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "time_off_member_id_inicio_idx" ON "time_off" USING btree ("member_id","inicio");--> statement-breakpoint
CREATE INDEX "working_hours_business_id_idx" ON "working_hours" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "working_hours_member_id_dia_semana_idx" ON "working_hours" USING btree ("member_id","dia_semana");--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_slot_interval_min_check" CHECK ("businesses"."slot_interval_min" > 0);--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_min_advance_min_check" CHECK ("businesses"."min_advance_min" >= 0);--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_max_advance_days_check" CHECK ("businesses"."max_advance_days" > 0);