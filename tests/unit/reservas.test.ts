import { describe, expect, it } from "vitest";
import {
  escaparTextoIcs,
  formatearFechaIcsUtc,
  generarIcsCita,
  nombreArchivoIcs,
  plegarLineaIcs,
} from "@/features/reservas/calendario";
import {
  construirClaveLimite,
  obtenerIpCliente,
} from "@/features/reservas/rate-limit";
import {
  esquemaCrearReserva,
  esquemaDatosClienteReserva,
  normalizarTokenConfirmacion,
} from "@/features/reservas/schemas";
import type { CitaPublicaPorToken } from "@/features/reservas/types";
import { normalizarTelefonoColombiano } from "@/lib/telefono";

describe("teléfono colombiano", () => {
  it("normaliza a E.164 con +57 desde formatos habituales", () => {
    expect(normalizarTelefonoColombiano("3001234567")).toBe("+573001234567");
    expect(normalizarTelefonoColombiano("300 123 4567")).toBe("+573001234567");
    expect(normalizarTelefonoColombiano("(300) 123-4567")).toBe(
      "+573001234567",
    );
    expect(normalizarTelefonoColombiano("57 300.123.4567")).toBe(
      "+573001234567",
    );
    expect(normalizarTelefonoColombiano("+57 300 123 4567")).toBe(
      "+573001234567",
    );
  });

  it("rechaza números incompletos o de otro país", () => {
    for (const valor of [
      "",
      "300123456",
      "30012345678",
      "+57300123456a",
      "+58 300 123 4567",
      "+57 300 123 456",
      "abc",
    ]) {
      expect(normalizarTelefonoColombiano(valor), valor).toBeNull();
    }
  });
});

describe("validación de reserva pública", () => {
  const clienteValido = {
    nombre: "  María Pérez  ",
    telefono: "300 123 4567",
    correo: "  Maria@Ejemplo.COM  ",
    autorizaDatos: true,
    autorizaWhatsapp: false,
  };

  it("acepta datos válidos y recorta espacios", () => {
    const resultado = esquemaDatosClienteReserva.parse(clienteValido);
    expect(resultado.nombre).toBe("María Pérez");
    expect(resultado.correo).toBe("Maria@Ejemplo.COM");
    expect(resultado.autorizaDatos).toBe(true);
  });

  it("permite correo vacío pero exige autorización de datos", () => {
    expect(
      esquemaDatosClienteReserva.safeParse({ ...clienteValido, correo: "  " })
        .success,
    ).toBe(true);
    expect(
      esquemaDatosClienteReserva.safeParse({
        ...clienteValido,
        autorizaDatos: false,
      }).success,
    ).toBe(false);
    expect(
      esquemaDatosClienteReserva.safeParse({
        ...clienteValido,
        telefono: "123",
      }).success,
    ).toBe(false);
    expect(
      esquemaDatosClienteReserva.safeParse({
        ...clienteValido,
        correo: "no-es-correo",
      }).success,
    ).toBe(false);
  });

  it("valida instantes ISO, idempotencia y servicio en la solicitud", () => {
    const solicitud = {
      servicioId: "00000000-0000-4000-8000-000000000001",
      miembroId: null,
      inicio: "2030-04-01T14:30:00.000Z",
      cliente: clienteValido,
      idempotencia: "idempotencia-1",
    };
    expect(esquemaCrearReserva.safeParse(solicitud).success).toBe(true);
    expect(
      esquemaCrearReserva.safeParse({
        ...solicitud,
        inicio: "2030-04-01 09:30",
      }).success,
    ).toBe(false);
    expect(
      esquemaCrearReserva.safeParse({
        ...solicitud,
        idempotencia: "corta",
      }).success,
    ).toBe(false);
    expect(
      esquemaCrearReserva.safeParse({
        ...solicitud,
        servicioId: "no-es-uuid",
      }).success,
    ).toBe(false);
  });

  it("normaliza tokens de confirmación de 64 hex", () => {
    const token = "A".repeat(64);
    expect(normalizarTokenConfirmacion(`  ${token} `)).toBe("a".repeat(64));
    expect(normalizarTokenConfirmacion("a".repeat(63))).toBeNull();
    expect(normalizarTokenConfirmacion("g".repeat(64))).toBeNull();
  });
});

describe("límite de intentos por IP y slug", () => {
  it("extrae la primera IP válida de las cabeceras del proxy", () => {
    const cabeceras = new Headers({
      "x-forwarded-for": "invalida, 203.0.113.7, 10.0.0.1",
    });
    expect(obtenerIpCliente(cabeceras)).toBe("203.0.113.7");
    expect(obtenerIpCliente(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe(
      "2001:db8::1",
    );
    expect(obtenerIpCliente(new Headers())).toBe("desconocida");
    expect(
      obtenerIpCliente(new Headers({ "x-forwarded-for": "no-es-ip" })),
    ).toBe("desconocida");
  });

  it("construye una clave SHA-256 hexadecimal estable y distinta por IP/slug", () => {
    const clave = construirClaveLimite("estudio-belleza", "203.0.113.7");
    expect(clave).toMatch(/^[0-9a-f]{64}$/);
    expect(clave).toBe(construirClaveLimite("estudio-belleza", "203.0.113.7"));
    expect(clave).not.toBe(
      construirClaveLimite("estudio-belleza", "203.0.113.8"),
    );
    expect(clave).not.toBe(construirClaveLimite("otro-negocio", "203.0.113.7"));
    expect(clave).not.toContain("203.0.113.7");
  });
});

describe("archivo iCalendar (.ics)", () => {
  const cita: CitaPublicaPorToken = {
    negocio: { nombre: "Estudio, Belleza; & Spa", slug: "estudio-belleza" },
    servicio: {
      nombre: "Corte de cabello; con lavado, secado",
      duracionMin: 45,
      precioCentavos: 5000000,
    },
    profesional: "Ana Pérez",
    inicio: "2030-04-01T14:30:00.000Z",
    fin: "2030-04-01T15:15:00.000Z",
    estado: "confirmada",
  };
  const token = "a".repeat(64);

  it("escapa texto RFC 5545 y pliega líneas a 75 octetos", () => {
    expect(escaparTextoIcs("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
    const larga = `DESCRIPTION:${"ñ".repeat(60)}`;
    const plegada = plegarLineaIcs(larga);
    expect(plegada).toContain("\r\n ");
    for (const linea of plegada.split("\r\n")) {
      expect(Buffer.byteLength(linea, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(plegada.replaceAll("\r\n ", "")).toBe(larga);
  });

  it("formatea fechas UTC y genera un VEVENT válido sin PII ni token en claro", () => {
    expect(formatearFechaIcsUtc(new Date("2030-04-01T14:30:05.000Z"))).toBe(
      "20300401T143005Z",
    );
    const ics = generarIcsCita(cita, {
      token,
      ahora: new Date("2030-03-15T12:00:00.000Z"),
    });
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replaceAll("\r\n", "").includes("\n")).toBe(false);
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("DTSTAMP:20300315T120000Z\r\n");
    expect(ics).toContain("DTSTART:20300401T143000Z\r\n");
    expect(ics).toContain("DTEND:20300401T151500Z\r\n");
    expect(ics).toContain("STATUS:CONFIRMED\r\n");
    expect(ics).toContain("UID:");
    expect(ics).toContain("@turnoya\r\n");
    expect(ics).not.toContain(token);
    expect(ics).not.toContain("Teléfono");
    expect(ics).not.toContain("correo");
    for (const linea of ics.split("\r\n")) {
      expect(Buffer.byteLength(linea, "utf8")).toBeLessThanOrEqual(75);
    }
  });

  it("marca citas canceladas y sanea el nombre de archivo", () => {
    const ics = generarIcsCita(
      { ...cita, estado: "cancelada" },
      { token, ahora: new Date("2030-03-15T12:00:00.000Z") },
    );
    expect(ics).toContain("STATUS:CANCELLED\r\n");
    expect(ics).toContain("Estado: Cancelada");
    expect(nombreArchivoIcs("Estudio Belleza/../x")).toBe(
      "cita-estudiobellezax.ics",
    );
    expect(nombreArchivoIcs("***")).toBe("cita-turnoya.ics");
  });
});
