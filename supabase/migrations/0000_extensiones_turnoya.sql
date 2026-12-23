-- Extensiones ya habilitadas en turnoya-dev. El reflejo es idempotente para
-- poder aplicar las migraciones desde cero sin recrear ni borrar extensiones.
CREATE EXTENSION IF NOT EXISTS pg_cron;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_net;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pgcrypto;
