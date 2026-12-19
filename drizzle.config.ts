import { fileURLToPath } from "node:url";
import { defineConfig } from "drizzle-kit";

// Carga .env.local con la API nativa de Node (sin dotenv). Las variables ya
// presentes en el entorno tienen prioridad y en CI puede no existir el archivo.
try {
  process.loadEnvFile(fileURLToPath(new URL(".env.local", import.meta.url)));
} catch {
  // Sin .env.local: se usan las variables del entorno.
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./supabase/migrations",
  dbCredentials: {
    url: process.env.MIGRATION_DATABASE_URL ?? "",
  },
});
