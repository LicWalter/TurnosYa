// Sin la variable, el navegador no descarga Sentry. Se carga aparte para no retrasar la página pública.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  void import("@/lib/observabilidad/navegador")
    .then(({ iniciarSentryNavegador }) => iniciarSentryNavegador())
    .catch(() => undefined);
}
