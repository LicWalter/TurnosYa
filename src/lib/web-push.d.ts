// `web-push@4` no publica tipos: solo se declara lo que usa `push.ts`.
declare module "web-push" {
  export class WebPushError extends Error {
    readonly statusCode: number;
  }
  export function generateVAPIDKeys(): {
    publicKey: string;
    privateKey: string;
  };
  export function sendNotification(
    suscripcion: { endpoint: string; keys: { p256dh: string; auth: string } },
    contenido: string,
    opciones: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL: number;
      timeout: number;
      urgency: "high" | "normal";
    },
  ): Promise<{ statusCode: number }>;
}
