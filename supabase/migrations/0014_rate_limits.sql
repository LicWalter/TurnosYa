CREATE TABLE "rate_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"clave" text NOT NULL,
	"ventana_inicio" timestamp with time zone NOT NULL,
	"contador" integer DEFAULT 0 NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_limits_business_id_clave_ventana_unique" UNIQUE("business_id","clave","ventana_inicio"),
	CONSTRAINT "rate_limits_clave_check" CHECK (char_length(btrim("rate_limits"."clave")) > 0),
	CONSTRAINT "rate_limits_contador_check" CHECK ("rate_limits"."contador" >= 0)
);
--> statement-breakpoint
ALTER TABLE "rate_limits" ADD CONSTRAINT "rate_limits_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rate_limits_business_id_ventana_idx" ON "rate_limits" USING btree ("business_id","ventana_inicio");