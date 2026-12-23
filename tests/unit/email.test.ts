import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as ejecutarCron } from "@/app/api/cron/recordatorios/route";
import {
  correosEnModoPrueba,
  crearAdaptadorCorreo,
  type CorreoSalida,
} from "@/lib/email";

const MENSAJE: CorreoSalida = {
  para: "cliente@ejemplo.test",
  asunto: "Confirmación de tu cita",
  texto: "Hola, tu cita está confirmada.",
};

const entornoOriginal = {
  CORREOS_MODO_PRUEBA: process.env.CORREOS_MODO_PRUEBA,
  CRON_SECRET: process.env.CRON_SECRET,
};

afterEach(() => {
  vi.unstubAllGlobals();
  if (entornoOriginal.CORREOS_MODO_PRUEBA === undefined) {
    delete process.env.CORREOS_MODO_PRUEBA;
  } else {
    process.env.CORREOS_MODO_PRUEBA = entornoOriginal.CORREOS_MODO_PRUEBA;
  }
  if (entornoOriginal.CRON_SECRET === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = entornoOriginal.CRON_SECRET;
  }
});

describe("adaptador de correo Resend", () => {
  it("en modo prueba no llama a fetch ni envía correos reales", async () => {
    process.env.CORREOS_MODO_PRUEBA = "true";
    expect(correosEnModoPrueba()).toBe(true);
    const fetchFalso = vi.fn(() => {
      throw new Error("No debe llamarse a fetch en modo prueba");
    });
    const adaptador = crearAdaptadorCorreo({
      fetchImpl: fetchFalso as unknown as typeof fetch,
    });
    const resultado = await adaptador.enviar(MENSAJE);
    expect(resultado).toEqual({ ok: true, modoPrueba: true, id: null });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("falla sin reintento si faltan credenciales en modo real", async () => {
    const fetchFalso = vi.fn();
    const adaptador = crearAdaptadorCorreo({
      modoPrueba: false,
      apiKey: "",
      remitente: "",
      fetchImpl: fetchFalso as unknown as typeof fetch,
    });
    expect(await adaptador.enviar(MENSAJE)).toEqual({
      ok: false,
      codigo: "correo_no_configurado",
      reintentable: false,
    });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("envía a la API de Resend con Bearer y devuelve el id", async () => {
    const fetchFalso = vi.fn(async () =>
      Response.json({ id: "correo-123" }, { status: 200 }),
    );
    const adaptador = crearAdaptadorCorreo({
      modoPrueba: false,
      apiKey: "re_test_123",
      remitente: "TurnoYa <citas@ejemplo.test>",
      fetchImpl: fetchFalso as unknown as typeof fetch,
    });
    const resultado = await adaptador.enviar(MENSAJE);
    expect(resultado).toEqual({
      ok: true,
      modoPrueba: false,
      id: "correo-123",
    });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchFalso.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.resend.com/emails");
    expect(opciones.method).toBe("POST");
    const cabeceras = opciones.headers as Record<string, string>;
    expect(cabeceras.Authorization).toBe("Bearer re_test_123");
    expect(cabeceras["Content-Type"]).toBe("application/json");
    const cuerpo = JSON.parse(String(opciones.body)) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      from: "TurnoYa <citas@ejemplo.test>",
      to: ["cliente@ejemplo.test"],
      subject: "Confirmación de tu cita",
      text: "Hola, tu cita está confirmada.",
    });
  });

  it("clasifica errores HTTP y de red según si son reintentables", async () => {
    async function conEstado(status: number) {
      const adaptador = crearAdaptadorCorreo({
        modoPrueba: false,
        apiKey: "re_test",
        remitente: "citas@ejemplo.test",
        fetchImpl: (async () =>
          new Response("detalle privado", {
            status,
          })) as unknown as typeof fetch,
      });
      return adaptador.enviar(MENSAJE);
    }

    expect(await conEstado(429)).toEqual({
      ok: false,
      codigo: "error_http_429",
      reintentable: true,
    });
    expect(await conEstado(503)).toEqual({
      ok: false,
      codigo: "error_http_503",
      reintentable: true,
    });
    expect(await conEstado(400)).toEqual({
      ok: false,
      codigo: "error_http_400",
      reintentable: false,
    });

    const red = crearAdaptadorCorreo({
      modoPrueba: false,
      apiKey: "re_test",
      remitente: "citas@ejemplo.test",
      fetchImpl: (async () => {
        throw new Error("sin red");
      }) as unknown as typeof fetch,
    });
    expect(await red.enviar(MENSAJE)).toEqual({
      ok: false,
      codigo: "error_red",
      reintentable: true,
    });
  });
});

describe("autenticación de la ruta del cron", () => {
  function peticion(autorizacion?: string): NextRequest {
    return new NextRequest("http://localhost/api/cron/recordatorios", {
      method: "POST",
      headers: autorizacion ? { authorization: autorizacion } : undefined,
    });
  }

  it("responde 401 sin secreto o con secreto incorrecto", async () => {
    process.env.CRON_SECRET = "secreto-de-prueba";
    expect((await ejecutarCron(peticion())).status).toBe(401);
    expect(
      (await ejecutarCron(peticion("Bearer secreto-equivocado"))).status,
    ).toBe(401);
    expect(
      (await ejecutarCron(peticion("Basic secreto-de-prueba"))).status,
    ).toBe(401);
  });

  it("responde 503 si el servidor no tiene CRON_SECRET configurado", async () => {
    delete process.env.CRON_SECRET;
    expect((await ejecutarCron(peticion("Bearer cualquier-cosa"))).status).toBe(
      503,
    );
  });
});
