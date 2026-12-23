import type { Instrumentation } from "next";

/** Sin `NEXT_PUBLIC_SENTRY_DSN` no se carga Sentry. */
export async function register(): Promise<void> {
  if (
    !process.env.NEXT_PUBLIC_SENTRY_DSN ||
    process.env.NEXT_RUNTIME !== "nodejs"
  ) {
    return;
  }
  const [Sentry, { OPCIONES_SENTRY }] = await Promise.all([
    import("@sentry/nextjs"),
    import("@/lib/observabilidad/limpiar"),
  ]);
  Sentry.init(OPCIONES_SENTRY);
}

export const onRequestError: Instrumentation.onRequestError = async (
  ...datos
) => {
  if (
    process.env.NEXT_PUBLIC_SENTRY_DSN &&
    process.env.NEXT_RUNTIME === "nodejs"
  ) {
    const { captureRequestError } = await import("@sentry/nextjs");
    captureRequestError(...datos);
  }
};
