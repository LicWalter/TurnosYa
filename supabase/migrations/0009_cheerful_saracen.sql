ALTER TABLE "members" ALTER COLUMN "estado_invitacion" SET DEFAULT 'aceptada';--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "correo" text;--> statement-breakpoint
-- Backfill de los miembros existentes (dueños creados en Fases 4/5 y datos de
-- desarrollo): ya estaban aceptados y vinculados a su cuenta de Auth. El
-- correo se toma de auth.users y se normaliza.
UPDATE "members" AS m
SET "correo" = lower(btrim(u.email))
FROM auth.users AS u
WHERE u.id = m."user_id"
  AND m."correo" IS NULL
  AND u.email IS NOT NULL
  AND btrim(u.email) <> '';--> statement-breakpoint
UPDATE "members"
SET "estado_invitacion" = 'aceptada'
WHERE "estado_invitacion" = 'pendiente';--> statement-breakpoint
CREATE UNIQUE INDEX "members_business_id_correo_unique" ON "members" USING btree ("business_id","correo") WHERE "members"."correo" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_estado_invitacion_check" CHECK ("members"."estado_invitacion" IN ('pendiente', 'aceptada'));--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_invitacion_pendiente_check" CHECK ("members"."estado_invitacion" = 'aceptada' OR ("members"."user_id" IS NULL AND "members"."activo" = false));--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_correo_formato_check" CHECK ("members"."correo" IS NULL OR ("members"."correo" = lower(btrim("members"."correo")) AND char_length("members"."correo") <= 254 AND "members"."correo" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
