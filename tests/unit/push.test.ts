import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys, WebPushError } from "web-push";
import { construirMensajePush } from "@/features/notificaciones/push";
import {
  crearAdaptadorPush,
  esEndpointPushValido,
  obtenerClavePublicaPush,
} from "@/lib/push";

const suscripcion = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  p256dh: "p",
  auth: "a",
};
const mensaje = { etiqueta: "1", titulo: "t", cuerpo: "c" };

function errorHttp(estado: number): Error {
  return new (
    WebPushError as unknown as new (m: string, s: number) => WebPushError
  )("x", estado);
}

beforeEach(() => {
  const claves = generateVAPIDKeys();
  vi.stubEnv("PUSH_MODO_PRUEBA", "");
  vi.stubEnv("VAPID_PUBLIC_KEY", claves.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", claves.privateKey);
  vi.stubEnv("VAPID_SUBJECT", "mailto:pruebas@turnoya.co");
});
afterEach(() => vi.unstubAllEnvs());

describe("push", () => {
  it("solo acepta servicios de push conocidos", () => {
    for (const valido of [
      suscripcion.endpoint,
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/x",
      "https://wns2-bn3p.notify.windows.com/w/?token=x",
    ]) {
      expect(esEndpointPushValido(valido), valido).toBe(true);
    }
    for (const invalido of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://a@fcm.googleapis.com/x",
      "https://fcm.googleapis.com.malo.test/x",
      "https://malopush.apple.com/x",
      "https://169.254.169.254/latest",
      "nada",
    ]) {
      expect(esEndpointPushValido(invalido), invalido).toBe(false);
    }
  });

  it("clasifica las respuestas del servicio", async () => {
    const con = (error: Error) =>
      crearAdaptadorPush(async () => {
        throw error;
      }).enviar(suscripcion, mensaje);
    expect(await con(errorHttp(410))).toMatchObject({ caducada: true });
    expect(await con(errorHttp(404))).toMatchObject({ caducada: true });
    expect(await con(errorHttp(503))).toMatchObject({
      reintentable: true,
      caducada: false,
    });
    expect(await con(errorHttp(403))).toMatchObject({
      reintentable: false,
      caducada: false,
    });
    expect(
      await con(Object.assign(new Error("x"), { code: "ECONNRESET" })),
    ).toMatchObject({ codigo: "error_red", reintentable: true });
    expect(await con(new Error("clave mala"))).toMatchObject({
      codigo: "push_invalido",
      reintentable: false,
    });
  });

  it("no llama a la red en modo de prueba, sin claves o con otro destino", async () => {
    const enviar = vi.fn(async () => ({ statusCode: 201 }));
    const adaptador = crearAdaptadorPush(enviar);
    expect(
      await adaptador.enviar(
        { ...suscripcion, endpoint: "https://interno.test/x" },
        mensaje,
      ),
    ).toMatchObject({ ok: false, codigo: "endpoint_no_permitido" });
    vi.stubEnv("PUSH_MODO_PRUEBA", "true");
    expect(await adaptador.enviar(suscripcion, mensaje)).toEqual({ ok: true });
    vi.stubEnv("PUSH_MODO_PRUEBA", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(obtenerClavePublicaPush()).toBeNull();
    expect(await adaptador.enviar(suscripcion, mensaje)).toMatchObject({
      codigo: "push_no_configurado",
    });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("el mensaje usa hora de Colombia", () => {
    expect(
      construirMensajePush({
        id: "e1",
        tipo: "cancelada",
        inicio: new Date("2026-12-23T01:30:00Z"),
        servicio_nombre: "Corte",
        profesional_nombre: "Ana",
      }),
    ).toEqual({
      etiqueta: "e1",
      titulo: "Cita cancelada",
      cuerpo: "Corte con Ana · 22/12/2026, 20:30",
    });
  });
});
