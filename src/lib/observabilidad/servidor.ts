import { after } from "next/server";

/**
 * Avisa a Sentry de un fallo que la app ya manejó y que, sin esto, nadie
 * vería. No hace nada sin `NEXT_PUBLIC_SENTRY_DSN` y nunca lanza.
 */
export function registrarFallo(codigo: string, error?: unknown): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
    return;
  }
  const enviar = async () => {
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.captureException(error ?? new Error(codigo), {
        tags: { codigo },
      });
      await Sentry.flush(2_000);
    } catch {
      // La observabilidad no debe afectar a la app.
    }
  };
  try {
    after(enviar);
  } catch {
    void enviar();
  }
}

/** Latido del cron: Sentry avisa si deja de llegar o llega con error. */
export function registrarLatidoCron(correcto: boolean): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
    return;
  }
  after(async () => {
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.captureCheckIn(
        {
          monitorSlug: "turnoya-recordatorios",
          status: correcto ? "ok" : "error",
        },
        {
          schedule: { type: "crontab", value: "*/5 * * * *" },
          checkinMargin: 5,
          timezone: "UTC",
        },
      );
      await Sentry.flush(2_000);
    } catch {
      // Igual que arriba.
    }
  });
}
