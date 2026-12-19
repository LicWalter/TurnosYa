import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Las pruebas E2E usan la base de desarrollo para confirmar correos de prueba
// y limpiar los datos creados. No se conectan a producción.
try {
  process.loadEnvFile(path.resolve(".env.local"));
} catch {
  // Sin .env.local: las variables deben venir del entorno.
}

const puerto = Number(process.env.E2E_PORT ?? 3000);
const urlBase = `http://localhost:${puerto}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: urlBase,
    viewport: { width: 360, height: 800 },
    locale: "es-CO",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-movil",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 360, height: 800 },
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${puerto}`,
    url: urlBase,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      APP_URL: urlBase,
    },
  },
});
