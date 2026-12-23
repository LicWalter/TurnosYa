import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/webhooks/whatsapp/route";
import type { RecordatorioReclamado } from "@/features/recordatorios/schemas";
import {
  construirMensajeWhatsappRecordatorio,
  mapearBotonWhatsapp,
} from "@/features/recordatorios/whatsapp";
import { conWebhooks } from "@/lib/db/tenant";
import {
  crearAdaptadorWhatsapp,
  firmarCuerpoWhatsapp,
  generarTokenWhatsapp,
  hashTokenWhatsapp,
  verificarFirmaWhatsapp,
  type MensajeWhatsapp,
} from "@/lib/whatsapp";

vi.mock("@/lib/db/tenant", () => ({
  conWebhooks: vi.fn(),
  conRecordatorios: vi.fn(),
}));

const SECRETO = "secreto-de-prueba";
const TOKEN = "ab".repeat(32);
const URL_WEBHOOK = "http://localhost/api/webhooks/whatsapp";

const RECORDATORIO: RecordatorioReclamado = {
  id: "11111111-1111-4111-8111-111111111111",
  business_id: "22222222-2222-4222-8222-222222222222",
  appointment_id: "33333333-3333-4333-8333-333333333333",
  canal: "whatsapp",
  tipo: "24h",
  intentos: 1,
  negocio_nombre: "Estudio Bella",
  negocio_slug: "estudio-bella",
  cliente_nombre: "Ana María",
  cliente_correo: null,
  cliente_telefono: "+573001234567",
  cliente_autoriza_whatsapp: true,
  plan: "pro",
  servicio_nombre: "Corte clásico",
  profesional_nombre: "Laura",
  inicio: new Date("2030-04-01T15:00:00.000Z"),
  fin: new Date("2030-04-01T15:30:00.000Z"),
};

beforeEach(() => {
  for (const variable of [
    "WHATSAPP_ENABLED",
    "WHATSAPP_MODO_PRUEBA",
    "WHATSAPP_TOKEN",
    "WHATSAPP_PHONE_ID",
    "WHATSAPP_GRAPH_VERSION",
    "WHATSAPP_PLANTILLA_24H",
    "WHATSAPP_IDIOMA_PLANTILLA",
  ]) {
    vi.stubEnv(variable, "");
  }
  vi.stubEnv("WHATSAPP_APP_SECRET", SECRETO);
  vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "token-verificacion");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(conWebhooks).mockReset();
});

describe("firma X-Hub-Signature-256", () => {
  const cuerpo = '{"mensaje":"ñandú"}';

  it("acepta la firma calculada con el secreto y el cuerpo crudo", () => {
    const firma = firmarCuerpoWhatsapp(cuerpo, SECRETO);
    expect(firma).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verificarFirmaWhatsapp(cuerpo, firma, SECRETO)).toBe(true);
  });

  it("rechaza firmas ausentes, alteradas o con otro formato", () => {
    const firma = firmarCuerpoWhatsapp(cuerpo, SECRETO);
    expect(verificarFirmaWhatsapp(cuerpo, null, SECRETO)).toBe(false);
    expect(verificarFirmaWhatsapp(cuerpo, "", SECRETO)).toBe(false);
    expect(verificarFirmaWhatsapp(`${cuerpo} `, firma, SECRETO)).toBe(false);
    expect(verificarFirmaWhatsapp(cuerpo, firma, "otro")).toBe(false);
    expect(verificarFirmaWhatsapp(cuerpo, firma, "")).toBe(false);
    expect(
      verificarFirmaWhatsapp(cuerpo, firma.replace("sha256", "sha1"), SECRETO),
    ).toBe(false);
    expect(verificarFirmaWhatsapp(cuerpo, "sha256=abc", SECRETO)).toBe(false);
  });
});

describe("tokens y botones", () => {
  it("genera tokens opacos distintos y guarda solo su hash", () => {
    const token = generarTokenWhatsapp();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(generarTokenWhatsapp()).not.toBe(token);
    expect(hashTokenWhatsapp("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("mapea solo confirmar y cancelar con un token de 64 hex", () => {
    expect(mapearBotonWhatsapp(`confirmar:${TOKEN}`)).toEqual({
      accion: "confirmar",
      token: TOKEN,
    });
    expect(mapearBotonWhatsapp(` CANCELAR:${TOKEN.toUpperCase()} `)).toEqual({
      accion: "cancelar",
      token: TOKEN,
    });
    for (const payload of [
      null,
      undefined,
      "",
      "Confirmar",
      `borrar:${TOKEN}`,
      "confirmar:abc",
      `confirmar:${"z".repeat(64)}`,
      `confirmar:${TOKEN}00`,
    ]) {
      expect(mapearBotonWhatsapp(payload)).toBeNull();
    }
  });
});

describe("mensaje de plantilla", () => {
  it("arma los seis parámetros en hora de Bogotá y los dos botones", () => {
    vi.stubEnv("APP_URL", "https://turnoya.test");
    expect(construirMensajeWhatsappRecordatorio(RECORDATORIO, TOKEN)).toEqual({
      para: "+573001234567",
      plantilla: "turnoya_recordatorio_24h",
      idioma: "es_CO",
      parametrosCuerpo: [
        "Ana María",
        "Estudio Bella",
        "Corte clásico",
        "Laura",
        "01/04/2030, 10:00 (hora de Colombia)",
        `https://turnoya.test/estudio-bella/cita/${TOKEN}`,
      ],
      botones: [
        { id: `confirmar:${TOKEN}`, titulo: "Confirmar" },
        { id: `cancelar:${TOKEN}`, titulo: "Cancelar" },
      ],
    });
  });

  it("permite ajustar plantilla e idioma por entorno", () => {
    vi.stubEnv("WHATSAPP_PLANTILLA_24H", "aviso_v2");
    vi.stubEnv("WHATSAPP_IDIOMA_PLANTILLA", "es");
    expect(
      construirMensajeWhatsappRecordatorio(RECORDATORIO, TOKEN),
    ).toMatchObject({ plantilla: "aviso_v2", idioma: "es" });
  });

  it("no construye mensaje sin consentimiento, teléfono o token válidos", () => {
    expect(
      construirMensajeWhatsappRecordatorio(
        { ...RECORDATORIO, cliente_autoriza_whatsapp: false },
        TOKEN,
      ),
    ).toBeNull();
    expect(
      construirMensajeWhatsappRecordatorio(
        { ...RECORDATORIO, cliente_telefono: "123" },
        TOKEN,
      ),
    ).toBeNull();
    expect(
      construirMensajeWhatsappRecordatorio(RECORDATORIO, "corto"),
    ).toBeNull();
  });
});

describe("adaptador de WhatsApp Cloud API", () => {
  const MENSAJE: MensajeWhatsapp = {
    para: "+573001234567",
    plantilla: "turnoya_confirmacion",
    idioma: "es_CO",
    parametrosCuerpo: ["Ana"],
    botones: [{ id: `confirmar:${TOKEN}`, titulo: "Confirmar" }],
  };

  function adaptadorReal(fetchFalso: unknown) {
    return crearAdaptadorWhatsapp({
      habilitado: true,
      modoPrueba: false,
      token: "token-meta",
      phoneId: "12345",
      version: "v21.0",
      fetchImpl: fetchFalso as typeof fetch,
    });
  }

  it("apagado o en modo prueba no llama a la red", async () => {
    const fetchFalso = vi.fn();
    const adaptador = crearAdaptadorWhatsapp({ fetchImpl: fetchFalso });
    expect(await adaptador.enviar(MENSAJE)).toEqual({
      ok: false,
      codigo: "whatsapp_deshabilitado",
      reintentable: false,
    });
    vi.stubEnv("WHATSAPP_ENABLED", "true");
    expect(await adaptador.enviar(MENSAJE)).toMatchObject({
      codigo: "whatsapp_no_configurado",
    });
    vi.stubEnv("WHATSAPP_MODO_PRUEBA", "true");
    expect(await adaptador.enviar(MENSAJE)).toEqual({
      ok: true,
      modoPrueba: true,
      id: null,
    });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("envía la plantilla a la API de Meta con el formato esperado", async () => {
    const fetchFalso = vi.fn(async () =>
      Response.json({ messages: [{ id: "wamid.1" }] }),
    );
    expect(await adaptadorReal(fetchFalso).enviar(MENSAJE)).toEqual({
      ok: true,
      modoPrueba: false,
      id: "wamid.1",
    });
    const [url, opciones] = fetchFalso.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://graph.facebook.com/v21.0/12345/messages");
    expect(opciones.headers).toMatchObject({
      Authorization: "Bearer token-meta",
    });
    expect(JSON.parse(String(opciones.body))).toEqual({
      messaging_product: "whatsapp",
      to: "573001234567",
      type: "template",
      template: {
        name: "turnoya_confirmacion",
        language: { code: "es_CO" },
        components: [
          { type: "body", parameters: [{ type: "text", text: "Ana" }] },
          {
            type: "button",
            sub_type: "quick_reply",
            index: "0",
            parameters: [{ type: "payload", payload: `confirmar:${TOKEN}` }],
          },
        ],
      },
    });
  });

  it("clasifica los errores según si se pueden reintentar", async () => {
    for (const [estado, reintentable] of [
      [429, true],
      [503, true],
      [400, false],
      [401, false],
    ] as const) {
      const adaptador = adaptadorReal(
        async () => new Response("detalle privado", { status: estado }),
      );
      expect(await adaptador.enviar(MENSAJE)).toEqual({
        ok: false,
        codigo: `error_http_${estado}`,
        reintentable,
      });
    }
    const sinRed = adaptadorReal(async () => {
      throw new Error("sin red");
    });
    expect(await sinRed.enviar(MENSAJE)).toEqual({
      ok: false,
      codigo: "error_red",
      reintentable: true,
    });
    expect(
      await adaptadorReal(vi.fn()).enviar({ ...MENSAJE, para: "+1555" }),
    ).toMatchObject({ codigo: "telefono_invalido", reintentable: false });
  });
});

describe("ruta del webhook sin tocar la base", () => {
  function verificar(params: Record<string, string>) {
    return GET(
      new NextRequest(`${URL_WEBHOOK}?${new URLSearchParams(params)}`),
    );
  }

  function enviar(cuerpo: string, firma?: string) {
    return POST(
      new NextRequest(URL_WEBHOOK, {
        method: "POST",
        body: cuerpo,
        headers: firma ? { "x-hub-signature-256": firma } : undefined,
      }),
    );
  }

  it("responde el reto de Meta solo con el token correcto", async () => {
    const valido = {
      "hub.mode": "subscribe",
      "hub.verify_token": "token-verificacion",
      "hub.challenge": "reto-123",
    };
    const respuesta = await verificar(valido);
    expect(respuesta.status).toBe(200);
    expect(await respuesta.text()).toBe("reto-123");
    expect(
      (await verificar({ ...valido, "hub.verify_token": "otro" })).status,
    ).toBe(403);
    expect((await verificar({ ...valido, "hub.mode": "otro" })).status).toBe(
      403,
    );
    vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "");
    expect((await verificar(valido)).status).toBe(503);
  });

  it("rechaza firmas ausentes o inválidas y cuerpos mal formados", async () => {
    expect((await enviar("{}")).status).toBe(401);
    expect((await enviar("{}", `sha256=${"0".repeat(64)}`)).status).toBe(403);
    expect(
      (await enviar("no-json", firmarCuerpoWhatsapp("no-json", SECRETO)))
        .status,
    ).toBe(400);
    expect(
      (await enviar("{}", firmarCuerpoWhatsapp("{}", SECRETO))).status,
    ).toBe(400);
    vi.stubEnv("WHATSAPP_APP_SECRET", "");
    expect((await enviar("{}", "sha256=x")).status).toBe(503);
    expect(conWebhooks).not.toHaveBeenCalled();
  });

  it("ignora estados de entrega y mensajes de texto libre", async () => {
    const cuerpo = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            { value: { statuses: [{ id: "wamid.1", status: "read" }] } },
            {
              value: {
                messages: [
                  { id: "wamid.2", type: "text", text: { body: "hola" } },
                ],
              },
            },
          ],
        },
      ],
    });
    const respuesta = await enviar(
      cuerpo,
      firmarCuerpoWhatsapp(cuerpo, SECRETO),
    );
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({
      ok: true,
      procesados: 0,
      repetidos: 0,
      ignorados: 0,
    });
    expect(conWebhooks).not.toHaveBeenCalled();
  });
});
