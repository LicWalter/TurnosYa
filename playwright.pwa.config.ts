import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// El service worker solo existe en producción: requiere `npm run build` antes.
const puerto = 3200;
const urlBase = `http://localhost:${puerto}`;
const servidor = Array.isArray(base.webServer)
  ? base.webServer[0]
  : base.webServer;

export default defineConfig({
  ...base,
  testDir: "./tests/pwa",
  use: { ...base.use, baseURL: urlBase },
  webServer: {
    ...servidor,
    command: `npm run start -- --port ${puerto}`,
    url: `${urlBase}/offline`,
    reuseExistingServer: false,
    env: { ...servidor?.env, APP_URL: urlBase },
  },
});
