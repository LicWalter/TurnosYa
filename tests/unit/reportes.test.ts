import { describe, expect, it } from "vitest";
import {
  agregarReporte,
  leerPeriodo,
  rangoDePeriodo,
  topeEje,
  type CitaReporte,
} from "@/features/reportes/agregaciones";

function cita(parcial: Partial<CitaReporte>): CitaReporte {
  return {
    inicio: new Date("2026-12-10T15:00:00.000Z"),
    estado: "atendida",
    precioFinalCentavos: 1_000_000,
    servicioId: "s1",
    servicioNombre: "Corte",
    clienteId: "c1",
    clienteNombre: "Ana",
    ...parcial,
  };
}

describe("periodos en Bogotá", () => {
  it("usa «este mes» ante un valor desconocido", () => {
    expect(leerPeriodo("semana")).toBe("semana");
    for (const valor of [undefined, "toString", ["mes"], "anual"]) {
      expect(leerPeriodo(valor)).toBe("mes");
    }
  });

  it("la semana va de lunes a domingo, también si hoy es domingo", () => {
    // 2026-12-21 es lunes; a las 04:59 UTC en Bogotá aún es domingo 20.
    expect(
      rangoDePeriodo("semana", new Date("2026-12-21T04:59:00.000Z")),
    ).toMatchObject({ desde: "2026-12-14", hasta: "2026-12-20" });
    expect(
      rangoDePeriodo("semana", new Date("2026-12-21T05:00:00.000Z")),
    ).toEqual({
      desde: "2026-12-21",
      hasta: "2026-12-27",
      inicio: new Date("2026-12-21T05:00:00.000Z"),
      fin: new Date("2026-12-28T05:00:00.000Z"),
    });
  });

  it("calcula meses y 90 días cruzando el año", () => {
    const enero = new Date("2027-01-01T05:00:00.000Z");
    expect(rangoDePeriodo("mes", enero)).toMatchObject({
      desde: "2027-01-01",
      hasta: "2027-01-31",
    });
    expect(rangoDePeriodo("mes-anterior", enero)).toMatchObject({
      desde: "2026-12-01",
      hasta: "2026-12-31",
      fin: enero,
    });
    expect(rangoDePeriodo("90-dias", enero)).toMatchObject({
      desde: "2026-10-04",
      hasta: "2027-01-01",
    });
  });
});

describe("agregación", () => {
  const rango = rangoDePeriodo("mes", new Date("2026-12-15T12:00:00.000Z"));

  it("solo suma atendidas con precio final y excluye canceladas de la tasa", () => {
    const reporte = agregarReporte(
      [
        cita({}),
        cita({
          precioFinalCentavos: 2_500_000,
          servicioId: "s2",
          servicioNombre: "Tinte",
        }),
        cita({
          precioFinalCentavos: null,
          clienteId: "c2",
          clienteNombre: "Beto",
        }),
        cita({ estado: "no_asistio", precioFinalCentavos: null }),
        cita({ estado: "cancelada", precioFinalCentavos: 9_000_000 }),
        cita({ estado: "confirmada", precioFinalCentavos: 9_000_000 }),
      ],
      rango,
    );
    expect(reporte).toMatchObject({
      ingresosCentavos: 3_500_000,
      atendidas: 3,
      inasistencias: 1,
      tasaInasistencia: 0.25,
    });
    expect(
      reporte.servicios.map((s) => [s.nombre, s.citas, s.centavos]),
    ).toEqual([
      ["Tinte", 1, 2_500_000],
      ["Corte", 2, 1_000_000],
    ]);
    expect(reporte.clientes.map((c) => [c.nombre, c.citas])).toEqual([
      ["Ana", 2],
      ["Beto", 1],
    ]);
  });

  it("asigna cada cita a su día local e ignora las de fuera del rango", () => {
    const reporte = agregarReporte(
      [
        cita({ inicio: new Date("2026-12-01T04:59:59.000Z") }),
        cita({ inicio: new Date("2026-12-01T05:00:00.000Z") }),
        cita({ inicio: new Date("2026-12-03T04:59:59.000Z") }),
        cita({ inicio: new Date("2027-01-01T04:59:59.000Z") }),
        cita({ inicio: new Date("2027-01-01T05:00:00.000Z") }),
      ],
      rango,
    );
    expect(reporte.atendidas).toBe(3);
    expect(reporte.serie).toHaveLength(31);
    expect(
      reporte.serie.filter((t) => t.centavos > 0).map((t) => t.desde),
    ).toEqual(["2026-12-01", "2026-12-02", "2026-12-31"]);
  });

  it("agrupa 90 días por semanas sin perder ingresos", () => {
    const largo = rangoDePeriodo(
      "90-dias",
      new Date("2027-01-01T12:00:00.000Z"),
    );
    const reporte = agregarReporte(
      [
        cita({ inicio: new Date("2026-10-10T15:00:00.000Z") }),
        cita({ inicio: new Date("2027-01-01T15:00:00.000Z") }),
      ],
      largo,
    );
    expect(reporte.serie).toHaveLength(13);
    expect(reporte.serie[0]).toEqual({
      desde: "2026-10-04",
      hasta: "2026-10-10",
      centavos: 1_000_000,
    });
    expect(reporte.serie[12]).toEqual({
      desde: "2026-12-27",
      hasta: "2027-01-01",
      centavos: 1_000_000,
    });
  });

  it("limita los clientes frecuentes a 5 y no inventa una tasa sin citas", () => {
    const muchas = Array.from({ length: 7 }, (_, i) =>
      cita({ clienteId: `c${i}`, clienteNombre: `Cliente ${i}` }),
    );
    expect(agregarReporte(muchas, rango).clientes).toHaveLength(5);
    expect(agregarReporte([], rango).tasaInasistencia).toBeNull();
  });
});

it("redondea el tope del eje hacia arriba", () => {
  expect([0, 1, 30, 100, 1_100_000, 6_000_000].map(topeEje)).toEqual([
    0, 1, 40, 100, 2_000_000, 10_000_000,
  ]);
});
