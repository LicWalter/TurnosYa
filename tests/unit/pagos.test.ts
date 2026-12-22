import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/pagos/route";
import { describirRenovacion } from "@/features/suscripcion/pagos/components/PanelPago";
import { registrarEventoPago } from "@/features/suscripcion/pagos/servicio";
import {
  crearAdaptadorPagos,
  firmarIntegridad,
  obtenerConfigPagos,
  verificarEventoPago,
} from "@/lib/pagos";

vi.mock("@/features/suscripcion/pagos/actions", () => ({}));
vi.mock("@/features/suscripcion/pagos/servicio", () => ({
  registrarEventoPago: vi.fn(async () => "ok"),
}));

const ENTORNO = {
  PAGOS_ENABLED: "true",
  WOMPI_PUBLIC_KEY: "pub_test_x",
  WOMPI_PRIVATE_KEY: "prv_test_x",
  WOMPI_INTEGRITY_SECRET: "test_integrity_x",
};
const SECRETO = "test_events_x";
const config = obtenerConfigPagos(ENTORNO)!;

function evento(cambios: Record<string, unknown> = {}, secreto = SECRETO) {
  const transaction = {
    id: "1234-1610641025-49201",
    status: "APPROVED",
    amount_in_cents: 4490000,
    reference: "turnoya-a",
    ...cambios,
  };
  const timestamp = 1530291411;
  return {
    event: "transaction.updated",
    data: { transaction },
    timestamp,
    signature: {
      properties: [
        "transaction.id",
        "transaction.status",
        "transaction.amount_in_cents",
      ],
      checksum: createHash("sha256")
        .update(
          `${transaction.id}${transaction.status}${transaction.amount_in_cents}${timestamp}${secreto}`,
        )
        .digest("hex"),
    },
  };
}

function respuesta(estado: number, cuerpo: unknown): typeof fetch {
  return vi.fn(async () =>
    Response.json(cuerpo, { status: estado }),
  ) as unknown as typeof fetch;
}

const TRANSACCION = {
  data: {
    id: "tx-1",
    reference: "turnoya-a",
    status: "APPROVED",
    amount_in_cents: 2500000,
    currency: "COP",
  },
};
const COBRO = {
  referencia: "turnoya-a",
  montoCentavos: 2500000,
  correo: "a@ejemplo.test",
  fuente: "3891",
};

describe("configuración", () => {
  it("elige el ambiente por la llave y rechaza mezclas", () => {
    expect(config.url).toBe("https://sandbox.wompi.co/v1");
    const produccion = {
      PAGOS_ENABLED: "true",
      WOMPI_PUBLIC_KEY: "pub_prod_x",
      WOMPI_PRIVATE_KEY: "prv_prod_x",
      WOMPI_INTEGRITY_SECRET: "prod_integrity_x",
    };
    expect(obtenerConfigPagos(produccion)?.url).toBe(
      "https://production.wompi.co/v1",
    );
    expect(
      obtenerConfigPagos({ ...produccion, WOMPI_PUBLIC_KEY: "pub_test_x" }),
    ).toBeNull();
    expect(obtenerConfigPagos({ ...ENTORNO, PAGOS_ENABLED: "" })).toBeNull();
    // El modo de prueba nunca se activa con una llave de producción.
    expect(
      obtenerConfigPagos({ ...produccion, PAGOS_MODO_PRUEBA: "true" })
        ?.modoPrueba,
    ).toBe(false);
  });
});

describe("firmas", () => {
  it("la de integridad coincide con el ejemplo publicado por Wompi", () => {
    expect(
      firmarIntegridad(
        "sk8-438k4-xmxm392-sn2m",
        2490000,
        "prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6",
      ),
    ).toBe("37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5");
  });

  it("rechaza eventos alterados o incompletos", () => {
    const valido = evento();
    expect(verificarEventoPago(valido, SECRETO)).not.toBeNull();
    valido.data.transaction.amount_in_cents = 1;
    expect(verificarEventoPago(valido, SECRETO)).toBeNull();
    expect(verificarEventoPago(evento(), "otro")).toBeNull();
    expect(verificarEventoPago(evento(), "")).toBeNull();
    expect(verificarEventoPago({ event: "x" }, SECRETO)).toBeNull();
    const ruta = evento();
    ruta.signature.properties = ["transaction.no_existe"];
    expect(verificarEventoPago(ruta, SECRETO)).toBeNull();
  });
});

describe("cobrar", () => {
  it("envía referencia, monto y firma, y lee la transacción", async () => {
    const fetchImpl = respuesta(201, TRANSACCION);
    await expect(
      crearAdaptadorPagos(config, fetchImpl).cobrar(COBRO),
    ).resolves.toEqual({
      ok: true,
      transaccion: {
        id: "tx-1",
        referencia: "turnoya-a",
        estado: "aprobado",
        montoCentavos: 2500000,
      },
    });
    const [url, opciones] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("https://sandbox.wompi.co/v1/transactions");
    expect(JSON.parse(String(opciones?.body))).toMatchObject({
      amount_in_cents: 2500000,
      currency: "COP",
      reference: "turnoya-a",
      payment_source_id: 3891,
      signature: firmarIntegridad("turnoya-a", 2500000, "test_integrity_x"),
    });
  });

  it("solo da por no cobrado un rechazo inequívoco", async () => {
    const cobrar = (fetchImpl: typeof fetch) =>
      crearAdaptadorPagos(config, fetchImpl).cobrar(COBRO);
    await expect(
      cobrar(respuesta(422, { error: { messages: { amount: ["mal"] } } })),
    ).resolves.toMatchObject({ ok: false, seguro: true });
    for (const incierto of [
      respuesta(422, { error: { messages: { reference: ["ya usada"] } } }),
      respuesta(500, {}),
      respuesta(429, {}),
      respuesta(201, { inesperado: true }),
      vi.fn(async () => {
        throw new Error("red");
      }) as unknown as typeof fetch,
    ]) {
      await expect(cobrar(incierto)).resolves.toMatchObject({
        ok: false,
        seguro: false,
      });
    }
  });
});

describe("webhook", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.mocked(registrarEventoPago).mockClear();
  });

  function preparar(fetchImpl: typeof fetch) {
    for (const [clave, valor] of Object.entries(ENTORNO)) {
      vi.stubEnv(clave, valor);
    }
    vi.stubEnv("PAGOS_MODO_PRUEBA", "");
    vi.stubEnv("WOMPI_EVENTS_SECRET", SECRETO);
    vi.stubGlobal("fetch", fetchImpl);
  }
  const enviar = (cuerpo: unknown) =>
    POST(
      new NextRequest("http://localhost/api/webhooks/pagos", {
        method: "POST",
        body: JSON.stringify(cuerpo),
      }),
    );

  it("rechaza una firma inválida sin consultar ni escribir", async () => {
    const fetchImpl = respuesta(200, TRANSACCION);
    preparar(fetchImpl);
    expect((await enviar(evento({}, "otro"))).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(registrarEventoPago).not.toHaveBeenCalled();
  });

  it("aplica lo que dice la API, no la referencia del evento", async () => {
    preparar(respuesta(200, TRANSACCION));
    expect((await enviar(evento({ reference: "ajena" }))).status).toBe(200);
    expect(registrarEventoPago).toHaveBeenCalledWith("transaction.updated", {
      id: "tx-1",
      referencia: "turnoya-a",
      estado: "aprobado",
      montoCentavos: 2500000,
    });
  });

  it("pide reintento si no puede consultar y 503 sin configurar", async () => {
    preparar(respuesta(500, {}));
    expect((await enviar(evento())).status).toBe(502);
    vi.stubEnv("WOMPI_EVENTS_SECRET", "");
    expect((await enviar(evento())).status).toBe(503);
    expect(registrarEventoPago).not.toHaveBeenCalled();
  });
});

describe("describirRenovacion", () => {
  const fin = new Date("2027-01-10T15:00:00Z");
  const texto = (
    estado: "prueba" | "activa" | "gracia" | "cancelada",
    tieneTarjeta: boolean,
    planSiguiente: string | null = null,
  ) =>
    describirRenovacion(
      { plan: "basico", estado, periodoActualFin: fin },
      { tieneTarjeta, planSiguiente },
    );
  it("dice qué se cobrará y cuándo", () => {
    expect(texto("prueba", false)).toMatch(/Agrega una tarjeta/);
    expect(texto("activa", true)).toMatch(/25\.000.*Básico/);
    expect(texto("activa", true, "pro")).toMatch(/45\.000.*Pro/);
    expect(texto("gracia", true)).toMatch(/una vez al día/);
    expect(texto("cancelada", false)).toMatch(/llega hasta/);
  });
});
