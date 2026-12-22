import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Las pruebas E2E usan la base de desarrollo para confirmar correos de prueba
// y limpiar los datos creados. No se conectan a producción.
try {
  process.loadEnvFile(path.resolve(".env.local"));
} catch {
  // Sin .env.local: las variables deben venir del entorno.
}

// Puerto propio de E2E para no reutilizar un `npm run dev` manual en 3000 sin
// las banderas de servidor de las pruebas (p. ej. INVITACIONES_MODO_PRUEBA).
const puerto = Number(process.env.E2E_PORT ?? 3100);
const urlBase = `http://localhost:${puerto}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Cada página encadena varias transacciones contra la base remota (~1,5 s
  // cada una cuando la latencia es alta).
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: urlBase,
    viewport: { width: 360, height: 800 },
    locale: "es-CO",
    actionTimeout: 45_000,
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
      // Las invitaciones E2E no llaman a Supabase Auth ni envían correos
      // reales; el usuario invitado se siembra por SQL (ver tests/e2e/soporte.ts).
      INVITACIONES_MODO_PRUEBA: "true",
      // Los recordatorios E2E usan el modo de prueba de correo: la ruta del
      // cron procesa la cola sin llamar a Resend ni enviar correos reales.
      CORREOS_MODO_PRUEBA: "true",
      WHATSAPP_MODO_PRUEBA: "true",
      PUSH_MODO_PRUEBA: "true",
      PAGOS_ENABLED: "true",
      PAGOS_MODO_PRUEBA: "true",
      CRON_SECRET: "e2e-cron-secret-turnoya",
    },
  },
});
