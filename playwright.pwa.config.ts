import { defineConfig } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";
import base from "./playwright.config";

// El service worker solo existe en producción: requiere `npm run build` antes.
const puerto = 3200;
const urlBase = `http://localhost:${puerto}`;
const vapid = generateVAPIDKeys();
const servidor = Array.isArray(base.webServer)
  ? base.webServer[0]
  : base.webServer;

export default defineConfig({
  ...base,
  // El Chromium reducido de Playwright niega siempre las notificaciones.
  projects: base.projects?.map((proyecto) => ({
    ...proyecto,
    use: { ...proyecto.use, channel: "chromium" },
  })),
  testDir: "./tests/pwa",
  use: { ...base.use, baseURL: urlBase },
  webServer: {
    ...servidor,
    command: `npm run start -- --port ${puerto}`,
    url: `${urlBase}/offline`,
    reuseExistingServer: false,
    env: {
      ...servidor?.env,
      APP_URL: urlBase,
      // Claves de un solo uso; el modo de prueba no envía avisos reales.
      PUSH_MODO_PRUEBA: "true",
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: "mailto:pruebas@turnoya.co",
      // Dominio inexistente: la prueba intercepta las peticiones.
      POSTHOG_KEY: "phc_prueba",
      POSTHOG_HOST: "https://posthog.test",
    },
  },
});
