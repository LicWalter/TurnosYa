import { describe, expect, it } from "vitest";
import {
  agruparCitasPorDia,
  calcularRangoAgenda,
  formatearRangoSemana,
  horaLocalDeInstante,
  inicioSemanaLocal,
  rangoHorarioCita,
} from "@/features/agenda/fechas";
import {
  aplicarCambioOptimista,
  esCitaCerrada,
  esTransicionValida,
} from "@/features/agenda/estado";
import {
  esquemaCambioEstadoCita,
  esquemaConsultaAgenda,
} from "@/features/agenda/schemas";
import type { CitaAgenda, EstadoCita } from "@/features/agenda/types";

function citaBase(parcial: Partial<CitaAgenda> = {}): CitaAgenda {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    inicio: "2031-03-10T15:00:00.000Z",
    fin: "2031-03-10T15:30:00.000Z",
    estado: "confirmada",
    servicioNombre: "Corte",
    duracionMin: 30,
    precioCentavos: 5000000,
    precioFinalCentavos: null,
    memberId: "00000000-0000-0000-0000-000000000002",
    profesionalNombre: "Ana",
    clienteNombre: "Cliente",
    clienteTelefono: "+573001112233",
    origen: "publico",
    ...parcial,
  };
}

describe("reglas de transición de estado", () => {
  it("solo permite pasar de confirmada a atendida, no_asistio o cancelada", () => {
    expect(esTransicionValida("confirmada", "atendida")).toBe(true);
    expect(esTransicionValida("confirmada", "no_asistio")).toBe(true);
    expect(esTransicionValida("confirmada", "cancelada")).toBe(true);
    expect(esTransicionValida("confirmada", "confirmada")).toBe(true);
  });

  it("no permite cambiar el estado de una cita cerrada", () => {
    const cerrados: EstadoCita[] = ["atendida", "no_asistio", "cancelada"];
    for (const actual of cerrados) {
      expect(esCitaCerrada(actual)).toBe(true);
      expect(esTransicionValida(actual, actual)).toBe(true);
      for (const nuevo of [
        "confirmada",
        "atendida",
        "no_asistio",
        "cancelada",
      ] as const) {
        if (nuevo !== actual) {
          expect(esTransicionValida(actual, nuevo)).toBe(false);
        }
      }
    }
    expect(esCitaCerrada("confirmada")).toBe(false);
  });

  it("un estado desconocido nunca es una transición válida", () => {
    expect(esTransicionValida("confirmada", "pendiente" as EstadoCita)).toBe(
      false,
    );
  });
});

describe("actualización optimista", () => {
  it("al marcar atendida propone el precio del snapshot", () => {
    const actualizada = aplicarCambioOptimista(citaBase(), {
      estado: "atendida",
    });
    expect(actualizada.estado).toBe("atendida");
    expect(actualizada.precioFinalCentavos).toBe(5000000);
  });

  it("al marcar atendida respeta un precio final explícito en COP", () => {
    const actualizada = aplicarCambioOptimista(citaBase(), {
      estado: "atendida",
      precioFinalCop: 45000,
    });
    expect(actualizada.precioFinalCentavos).toBe(4500000);
  });

  it("al cerrar como cancelada o no_asistio limpia el precio final", () => {
    const cancelada = aplicarCambioOptimista(
      citaBase({ estado: "atendida", precioFinalCentavos: 4200000 }),
      { estado: "cancelada" },
    );
    expect(cancelada.estado).toBe("cancelada");
    expect(cancelada.precioFinalCentavos).toBeNull();

    const noAsistio = aplicarCambioOptimista(citaBase(), {
      estado: "no_asistio",
    });
    expect(noAsistio.estado).toBe("no_asistio");
    expect(noAsistio.precioFinalCentavos).toBeNull();
  });
});

describe("rangos y fechas de la agenda en hora de Bogotá", () => {
  it("calcula el día local completo en UTC (UTC-5)", () => {
    const rango = calcularRangoAgenda("2031-03-10", "dia");
    expect(rango).not.toBeNull();
    expect(rango?.desdeLocal).toBe("2031-03-10");
    expect(rango?.hastaLocal).toBe("2031-03-11");
    expect(rango?.inicio).toBe("2031-03-10T05:00:00.000Z");
    expect(rango?.fin).toBe("2031-03-11T05:00:00.000Z");
    expect(rango?.dias).toEqual(["2031-03-10"]);
  });

  it("la semana empieza el lunes y termina el domingo", () => {
    expect(inicioSemanaLocal("2031-03-10")).toBe("2031-03-10");
    expect(inicioSemanaLocal("2031-03-16")).toBe("2031-03-10");
    expect(inicioSemanaLocal("2031-03-12")).toBe("2031-03-10");

    const rango = calcularRangoAgenda("2031-03-16", "semana");
    expect(rango).not.toBeNull();
    expect(rango?.desdeLocal).toBe("2031-03-10");
    expect(rango?.hastaLocal).toBe("2031-03-17");
    expect(rango?.inicio).toBe("2031-03-10T05:00:00.000Z");
    expect(rango?.fin).toBe("2031-03-17T05:00:00.000Z");
    expect(rango?.dias).toHaveLength(7);
    expect(rango?.dias[0]).toBe("2031-03-10");
    expect(rango?.dias[6]).toBe("2031-03-16");
  });

  it("cruza meses y años en la vista semanal", () => {
    expect(inicioSemanaLocal("2026-12-31")).toBe("2026-12-28");
    const rango = calcularRangoAgenda("2026-12-31", "semana");
    expect(rango?.dias).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(rango?.fin).toBe("2027-01-04T05:00:00.000Z");
  });

  it("devuelve null para fechas inválidas", () => {
    expect(calcularRangoAgenda("2031-02-29", "dia")).toBeNull();
    expect(calcularRangoAgenda("2031-13-01", "dia")).toBeNull();
    expect(calcularRangoAgenda("10/03/2031", "dia")).toBeNull();
    expect(inicioSemanaLocal("2031-02-30")).toBeNull();
    expect(calcularRangoAgenda("2031-03-10", "mes" as "dia")).toBeNull();
  });

  it("formatea el rango semanal en español", () => {
    expect(formatearRangoSemana("2031-03-10")).toBe(
      "10 al 16 de marzo de 2031",
    );
    expect(formatearRangoSemana("2026-12-28")).toBe(
      "28 de diciembre de 2026 al 3 de enero de 2027",
    );
  });
});

describe("agrupación y horas de citas", () => {
  it("agrupa por día local de Bogotá y ordena por hora e id", () => {
    const citas = [
      citaBase({
        id: "b",
        inicio: "2031-03-10T15:00:00.000Z",
        fin: "2031-03-10T15:30:00.000Z",
      }),
      citaBase({
        id: "a",
        inicio: "2031-03-10T15:00:00.000Z",
        fin: "2031-03-10T15:30:00.000Z",
      }),
      citaBase({
        id: "c",
        inicio: "2031-03-11T02:00:00.000Z",
        fin: "2031-03-11T02:30:00.000Z",
      }),
      citaBase({
        id: "d",
        inicio: "2031-03-10T14:00:00.000Z",
        fin: "2031-03-10T14:30:00.000Z",
      }),
    ];
    const grupos = agruparCitasPorDia(citas, ["2031-03-09", "2031-03-10"]);
    expect(grupos.map((grupo) => grupo.fecha)).toEqual([
      "2031-03-09",
      "2031-03-10",
    ]);
    // "c" es 2031-03-10 21:00 en Bogotá; "d" es 09:00; "a" y "b" son 10:00.
    expect(grupos[0].citas).toEqual([]);
    expect(grupos[1].citas.map((cita) => cita.id)).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
  });

  it("calcula horas locales en UTC-5 y cruces de medianoche", () => {
    expect(horaLocalDeInstante("2031-03-10T15:00:00.000Z")).toBe("10:00");
    expect(horaLocalDeInstante("2031-03-10T02:00:00.000Z")).toBe("21:00");
    expect(
      rangoHorarioCita({
        inicio: "2031-03-10T15:00:00.000Z",
        fin: "2031-03-10T15:30:00.000Z",
      }),
    ).toBe("10:00 a 10:30");
  });
});

describe("esquemas de la agenda", () => {
  it("valida la consulta de fecha y vista", () => {
    expect(
      esquemaConsultaAgenda.safeParse({ fecha: "2031-03-10", vista: "dia" })
        .success,
    ).toBe(true);
    expect(
      esquemaConsultaAgenda.safeParse({ fecha: "2031-03-10", vista: "semana" })
        .success,
    ).toBe(true);
    expect(
      esquemaConsultaAgenda.safeParse({ fecha: "2031-02-29", vista: "dia" })
        .success,
    ).toBe(false);
    expect(
      esquemaConsultaAgenda.safeParse({ fecha: "2031-03-10", vista: "mes" })
        .success,
    ).toBe(false);
  });

  it("valida el cambio de estado y el precio final", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(
      esquemaCambioEstadoCita.safeParse({ id, estado: "atendida" }).success,
    ).toBe(true);
    expect(
      esquemaCambioEstadoCita.safeParse({
        id,
        estado: "atendida",
        precioFinalCop: 45000,
      }).success,
    ).toBe(true);
    expect(
      esquemaCambioEstadoCita.safeParse({
        id,
        estado: "atendida",
        precioFinalCop: 0,
      }).success,
    ).toBe(true);
    expect(
      esquemaCambioEstadoCita.safeParse({ id, estado: "pendiente" }).success,
    ).toBe(false);
    expect(
      esquemaCambioEstadoCita.safeParse({ id: "no-uuid", estado: "cancelada" })
        .success,
    ).toBe(false);
    expect(
      esquemaCambioEstadoCita.safeParse({
        id,
        estado: "cancelada",
        precioFinalCop: 45000,
      }).success,
    ).toBe(false);
    expect(
      esquemaCambioEstadoCita.safeParse({
        id,
        estado: "atendida",
        precioFinalCop: 45.5,
      }).success,
    ).toBe(false);
    expect(
      esquemaCambioEstadoCita.safeParse({
        id,
        estado: "atendida",
        precioFinalCop: -1,
      }).success,
    ).toBe(false);
  });
});
