import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Con el token se suben los mapas de código para que Sentry muestre el origen
// de cada fallo; no quedan publicados. Sin él, el build no cambia.
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: true,
      telemetry: false,
      autoInstrument: false,
      buildTimeInstrumentation: false,
      sourcemaps: { delete: true },
      // Un fallo al subirlos no debe impedir el despliegue.
      errorHandler: () => console.warn("Sentry: no se subieron los mapas."),
    })
  : nextConfig;
