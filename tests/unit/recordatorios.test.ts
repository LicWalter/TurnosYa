import { describe, expect, it } from "vitest";
import { construirMensajeCorreoRecordatorio } from "@/features/recordatorios/canales";
import {
  calcularReintento,
  ESPERAS_REINTENTO_MINUTOS,
  MAX_INTENTOS_RECORDATORIO,
} from "@/features/recordatorios/procesar";
import {
  HORAS_AVISO_24H,
  HORAS_AVISO_2H,
  MS_POR_HORA,
  planificarRecordatorios,
} from "@/features/recordatorios/programar";
import {
  esCorreoValido,
  esquemaRecordatorioReclamado,
  type RecordatorioReclamado,
} from "@/features/recordatorios/schemas";

const AHORA = new Date("2030-04-01T12:00:00.000Z");

function enHoras(horas: number): Date {
  return new Date(AHORA.getTime() + horas * MS_POR_HORA);
}

const RECORDATORIO_BASE: RecordatorioReclamado = {
  id: "11111111-1111-4111-8111-111111111111",
  business_id: "22222222-2222-4222-8222-222222222222",
  appointment_id: "33333333-3333-4333-8333-333333333333",
  canal: "correo",
  tipo: "confirmacion",
  intentos: 1,
  negocio_nombre: "Estudio Bella",
  negocio_slug: "estudio-bella",
  cliente_nombre: "Ana María",
  cliente_correo: "  Cliente@Ejemplo.TEST  ",
  cliente_telefono: "+573001234567",
  cliente_autoriza_whatsapp: true,
  plan: "pro",
  servicio_nombre: "Corte clásico",
  profesional_nombre: "Laura",
  inicio: new Date("2030-04-01T15:00:00.000Z"),
  fin: new Date("2030-04-01T15:30:00.000Z"),
};

describe("planificación de recordatorios por correo", () => {
  it("no crea envíos si el cliente no dejó correo", () => {
    for (const correo of [null, undefined, "", "   "]) {
      expect(
        planificarRecordatorios({
          inicio: enHoras(30),
          ahora: AHORA,
          correo,
        }),
      ).toEqual([]);
    }
  });

  it("programa confirmación, 24 h y 2 h cuando faltan 30 horas", () => {
    const inicio = enHoras(30);
    const plan = planificarRecordatorios({
      inicio,
      ahora: AHORA,
      correo: "ana@ejemplo.test",
    });
    expect(plan.map((item) => item.tipo)).toEqual([
      "confirmacion",
      "24h",
      "2h",
    ]);
    expect(plan.every((item) => item.canal === "correo")).toBe(true);
    expect(plan[0].programadoPara.toISOString()).toBe(AHORA.toISOString());
    expect(plan[1].programadoPara.toISOString()).toBe(
      new Date(inicio.getTime() - HORAS_AVISO_24H * MS_POR_HORA).toISOString(),
    );
    expect(plan[2].programadoPara.toISOString()).toBe(
      new Date(inicio.getTime() - HORAS_AVISO_2H * MS_POR_HORA).toISOString(),
    );
  });

  it("incluye el aviso de 24 h exactamente cuando faltan 24 h", () => {
    const plan = planificarRecordatorios({
      inicio: enHoras(24),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
    });
    expect(plan.map((item) => item.tipo)).toEqual([
      "confirmacion",
      "24h",
      "2h",
    ]);
    expect(plan[1].programadoPara.toISOString()).toBe(AHORA.toISOString());
    expect(plan[2].programadoPara.toISOString()).toBe(
      enHoras(22).toISOString(),
    );
  });

  it("omite el aviso de 24 h cuando faltan menos de 24 h", () => {
    const plan = planificarRecordatorios({
      inicio: new Date(enHoras(24).getTime() - 60_000),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
    });
    expect(plan.map((item) => item.tipo)).toEqual(["confirmacion", "2h"]);
  });

  it("incluye el aviso de 2 h exactamente cuando faltan 2 h", () => {
    const plan = planificarRecordatorios({
      inicio: enHoras(2),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
    });
    expect(plan.map((item) => item.tipo)).toEqual(["confirmacion", "2h"]);
    expect(plan[1].programadoPara.toISOString()).toBe(AHORA.toISOString());
  });

  it("solo programa confirmación cuando faltan menos de 2 h", () => {
    const plan = planificarRecordatorios({
      inicio: new Date(enHoras(2).getTime() - 1_000),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
    });
    expect(plan.map((item) => item.tipo)).toEqual(["confirmacion"]);
  });
});

describe("mensajes de correo de recordatorio", () => {
  it("construye un correo en español con la fecha en hora de Bogotá", () => {
    const mensaje = construirMensajeCorreoRecordatorio(RECORDATORIO_BASE);
    expect(mensaje).not.toBeNull();
    expect(mensaje?.para).toBe("cliente@ejemplo.test");
    expect(mensaje?.asunto).toBe("Confirmación de tu cita en Estudio Bella");
    expect(mensaje?.texto).toContain("Hola Ana María,");
    expect(mensaje?.texto).toContain("Corte clásico");
    expect(mensaje?.texto).toContain("Laura");
    expect(mensaje?.texto).toContain("01/04/2030, 10:00");
    expect(mensaje?.texto).toContain("hora de Colombia");
    expect(mensaje?.texto).not.toContain("http");
  });

  it("cambia el texto según el tipo de aviso", () => {
    const veinticuatro = construirMensajeCorreoRecordatorio({
      ...RECORDATORIO_BASE,
      tipo: "24h",
    });
    const dos = construirMensajeCorreoRecordatorio({
      ...RECORDATORIO_BASE,
      tipo: "2h",
    });
    expect(veinticuatro?.asunto).toContain("24 horas");
    expect(veinticuatro?.texto).toContain("aproximadamente 24 horas");
    expect(dos?.asunto).toContain("2 horas");
    expect(dos?.texto).toContain("aproximadamente 2 horas");
  });

  it("no construye mensaje si el correo falta o es inválido", () => {
    for (const correo of [null, "", "   ", "sin-arroba", "a@b"]) {
      expect(
        construirMensajeCorreoRecordatorio({
          ...RECORDATORIO_BASE,
          cliente_correo: correo,
        }),
      ).toBeNull();
    }
    expect(esCorreoValido("ana@ejemplo.test")).toBe(true);
    expect(esCorreoValido("a".repeat(250) + "@b.co")).toBe(false);
  });
});

describe("política de reintentos con reloj falso", () => {
  it("reintenta con esperas crecientes hasta el cuarto intento", () => {
    expect(MAX_INTENTOS_RECORDATORIO).toBe(4);
    expect(ESPERAS_REINTENTO_MINUTOS).toEqual([5, 15, 60]);

    const primero = calcularReintento(1, AHORA, true);
    expect(primero.estado).toBe("programado");
    if (primero.estado === "programado") {
      expect(primero.proximoIntento.toISOString()).toBe(
        "2030-04-01T12:05:00.000Z",
      );
    }

    const segundo = calcularReintento(2, AHORA, true);
    expect(segundo.estado).toBe("programado");
    if (segundo.estado === "programado") {
      expect(segundo.proximoIntento.toISOString()).toBe(
        "2030-04-01T12:15:00.000Z",
      );
    }

    const tercero = calcularReintento(3, AHORA, true);
    expect(tercero.estado).toBe("programado");
    if (tercero.estado === "programado") {
      expect(tercero.proximoIntento.toISOString()).toBe(
        "2030-04-01T13:00:00.000Z",
      );
    }

    expect(calcularReintento(4, AHORA, true)).toEqual({
      estado: "fallido",
      proximoIntento: null,
    });
  });

  it("no reintenta un fallo no reintentable", () => {
    expect(calcularReintento(1, AHORA, false)).toEqual({
      estado: "fallido",
      proximoIntento: null,
    });
  });
});

describe("selección de canal por plan y consentimiento", () => {
  it("en plan Gratis usa correo aunque el cliente autorice WhatsApp", () => {
    const plan = planificarRecordatorios({
      inicio: enHoras(30),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
      plan: "gratis",
      autorizaWhatsapp: true,
      telefono: "+573001234567",
    });
    expect(plan.map((item) => item.canal)).toEqual([
      "correo",
      "correo",
      "correo",
    ]);
  });

  it("en planes pagos con consentimiento y teléfono usa WhatsApp y no correo", () => {
    for (const plan of ["basico", "pro"] as const) {
      const recordatorios = planificarRecordatorios({
        inicio: enHoras(30),
        ahora: AHORA,
        correo: "ana@ejemplo.test",
        plan,
        autorizaWhatsapp: true,
        telefono: "+573001234567",
      });
      expect(recordatorios.map((item) => item.tipo)).toEqual([
        "confirmacion",
        "24h",
        "2h",
      ]);
      expect(recordatorios.every((item) => item.canal === "whatsapp")).toBe(
        true,
      );
    }
  });

  it("en planes pagos sin consentimiento o sin teléfono cae a correo", () => {
    const sinConsentimiento = planificarRecordatorios({
      inicio: enHoras(30),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
      plan: "pro",
      autorizaWhatsapp: false,
      telefono: "+573001234567",
    });
    expect(sinConsentimiento.every((item) => item.canal === "correo")).toBe(
      true,
    );

    const telefonoInvalido = planificarRecordatorios({
      inicio: enHoras(30),
      ahora: AHORA,
      correo: "ana@ejemplo.test",
      plan: "pro",
      autorizaWhatsapp: true,
      telefono: "123",
    });
    expect(telefonoInvalido.every((item) => item.canal === "correo")).toBe(
      true,
    );
  });

  it("en planes pagos con WhatsApp y sin correo no crea respaldo por adelantado", () => {
    const recordatorios = planificarRecordatorios({
      inicio: enHoras(30),
      ahora: AHORA,
      correo: null,
      plan: "basico",
      autorizaWhatsapp: true,
      telefono: "+573001234567",
    });
    expect(recordatorios).toHaveLength(3);
    expect(recordatorios.every((item) => item.canal === "whatsapp")).toBe(true);
  });
});

describe("esquema de recordatorio reclamado", () => {
  it("acepta filas válidas y rechaza canales o tipos desconocidos", () => {
    const fila = {
      ...RECORDATORIO_BASE,
      inicio: RECORDATORIO_BASE.inicio.toISOString(),
      fin: RECORDATORIO_BASE.fin.toISOString(),
    };
    const valida = esquemaRecordatorioReclamado.safeParse(fila);
    expect(valida.success).toBe(true);
    if (valida.success) {
      expect(valida.data.inicio).toBeInstanceOf(Date);
    }
    expect(
      esquemaRecordatorioReclamado.safeParse({ ...fila, canal: "sms" }).success,
    ).toBe(false);
    expect(
      esquemaRecordatorioReclamado.safeParse({ ...fila, tipo: "48h" }).success,
    ).toBe(false);
  });
});
