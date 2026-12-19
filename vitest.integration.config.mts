import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Las pruebas de integración necesitan DATABASE_URL y MIGRATION_DATABASE_URL.
// Se carga .env.local si existe; en CI las variables pueden venir del entorno.
try {
  process.loadEnvFile(fileURLToPath(new URL("./.env.local", import.meta.url)));
} catch {
  // Sin .env.local: se usan las variables del entorno.
}

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
