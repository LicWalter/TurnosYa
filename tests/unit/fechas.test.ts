import { describe, expect, it } from "vitest";
import {
  diaSemanaBogota,
  diferenciaDiasFechaLocal,
  esFechaHoraLocalValida,
  esFechaLocalValida,
  esHoraLocalValida,
  fechaHoraLocalBogotaAUtc,
  fechaLocalBogota,
  fechaLocalHoraBogotaAUtc,
  fechaUtcAInputLocalBogota,
  formatearFechaHoraBogota,
  formatearFechaLocalLegible,
  formatearRangoHorarioBogota,
  horaLocalAMinutos,
  horaLocalDesdeBd,
  minutosAHoraLocal,
  OFFSET_BOGOTA_MINUTOS,
  sumarDiasFechaLocal,
} from "@/lib/fechas";

describe("fechas y horas locales de Colombia (America/Bogota)", () => {
  it("usa un desplazamiento fijo UTC-5", () => {
    expect(OFFSET_BOGOTA_MINUTOS).toBe(-300);
  });

  it("valida horas locales HH:MM entre 00:00 y 23:59", () => {
    expect(esHoraLocalValida("00:00")).toBe(true);
    expect(esHoraLocalValida("09:05")).toBe(true);
    expect(esHoraLocalValida("23:59")).toBe(true);
    for (const invalida of ["", "9:00", "24:00", "12:60", "09:00:00", "09:5"]) {
      expect(esHoraLocalValida(invalida), `hora inválida: ${invalida}`).toBe(
        false,
      );
    }
  });

  it("normaliza horas de Postgres a HH:MM", () => {
    expect(horaLocalDesdeBd("09:05:00")).toBe("09:05");
    expect(horaLocalDesdeBd("23:59:59")).toBe("23:59");
  });

  it("valida fechas locales incluyendo años bisiestos", () => {
    expect(esFechaHoraLocalValida("2026-12-21T09:00")).toBe(true);
    expect(esFechaHoraLocalValida("2024-02-29T23:59")).toBe(true);
    for (const invalida of [
      "2026-02-29T09:00",
      "2026-04-31T09:00",
      "2026-13-01T09:00",
      "2026-00-10T09:00",
      "2026-12-00T09:00",
      "2026-12-21T24:00",
      "2026-12-21T10:60",
      "2026-1-1T09:00",
      "2026-12-21 09:00",
    ]) {
      expect(
        esFechaHoraLocalValida(invalida),
        `fecha inválida: ${invalida}`,
      ).toBe(false);
    }
  });

  it("convierte fecha y hora local de Bogotá a instante UTC", () => {
    expect(fechaHoraLocalBogotaAUtc("2026-12-21T09:00")?.toISOString()).toBe(
      "2026-12-21T14:00:00.000Z",
    );
    expect(fechaHoraLocalBogotaAUtc("2026-01-01T00:30")?.toISOString()).toBe(
      "2026-01-01T05:30:00.000Z",
    );
    // Cambio de mes y de año en hora local.
    expect(fechaHoraLocalBogotaAUtc("2026-12-31T23:30")?.toISOString()).toBe(
      "2027-01-01T04:30:00.000Z",
    );
    expect(fechaHoraLocalBogotaAUtc("2024-02-29T23:00")?.toISOString()).toBe(
      "2024-03-01T04:00:00.000Z",
    );
    expect(fechaHoraLocalBogotaAUtc("2026-02-29T09:00")).toBeNull();
    expect(fechaHoraLocalBogotaAUtc("no-es-fecha")).toBeNull();
  });

  it("convierte un instante UTC a valor de datetime-local en Bogotá", () => {
    expect(
      fechaUtcAInputLocalBogota(new Date("2026-12-21T14:00:00.000Z")),
    ).toBe("2026-12-21T09:00");
    expect(
      fechaUtcAInputLocalBogota(new Date("2027-01-01T04:30:00.000Z")),
    ).toBe("2026-12-31T23:30");
    expect(fechaUtcAInputLocalBogota(new Date(Number.NaN))).toBe("");
  });

  it("formatea fechas y rangos en hora de Colombia", () => {
    expect(formatearFechaHoraBogota(new Date("2026-12-21T14:05:00.000Z"))).toBe(
      "21/12/2026, 09:05",
    );
    expect(
      formatearRangoHorarioBogota(
        new Date("2026-12-21T14:00:00.000Z"),
        new Date("2026-12-21T17:30:00.000Z"),
      ),
    ).toBe("21/12/2026, 09:00 a 12:30");
    expect(
      formatearRangoHorarioBogota(
        new Date("2026-12-21T14:00:00.000Z"),
        new Date("2026-12-22T06:00:00.000Z"),
      ),
    ).toBe("21/12/2026, 09:00 a 22/12/2026, 01:00");
    expect(formatearRangoHorarioBogota(new Date(Number.NaN), new Date())).toBe(
      "",
    );
  });
});

describe("fechas locales y minutos para disponibilidad", () => {
  it("valida fechas locales AAAA-MM-DD", () => {
    expect(esFechaLocalValida("2026-12-21")).toBe(true);
    expect(esFechaLocalValida("2024-02-29")).toBe(true);
    for (const invalida of [
      "",
      "2026-2-1",
      "2026-02-29",
      "2026-13-01",
      "2026-00-10",
      "2026-12-00",
      "2026-12-32",
      "21/12/2026",
    ]) {
      expect(esFechaLocalValida(invalida), invalida).toBe(false);
    }
  });

  it("obtiene la fecha y el día de la semana en Bogotá", () => {
    // 2026-12-21T02:00Z es 2026-12-20T21:00 en Bogotá (domingo).
    expect(fechaLocalBogota(new Date("2026-12-21T02:00:00.000Z"))).toBe(
      "2026-12-20",
    );
    expect(diaSemanaBogota(new Date("2026-12-21T02:00:00.000Z"))).toBe(0);
    expect(diaSemanaBogota(new Date("2026-12-21T14:00:00.000Z"))).toBe(1);
    expect(fechaLocalBogota(new Date(Number.NaN))).toBe("");
    expect(diaSemanaBogota(new Date(Number.NaN))).toBe(-1);
  });

  it("suma días y calcula diferencias sin depender del navegador", () => {
    expect(sumarDiasFechaLocal("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDiasFechaLocal("2024-02-28", 1)).toBe("2024-02-29");
    expect(sumarDiasFechaLocal("2024-03-01", -1)).toBe("2024-02-29");
    expect(sumarDiasFechaLocal("2026-12-21", 60)).toBe("2027-02-19");
    expect(diferenciaDiasFechaLocal("2026-12-31", "2027-01-01")).toBe(1);
    expect(diferenciaDiasFechaLocal("2027-01-01", "2026-12-31")).toBe(-1);
    expect(diferenciaDiasFechaLocal("2026-12-21", "2026-12-21")).toBe(0);
    expect(sumarDiasFechaLocal("2026-02-29", 1)).toBeNull();
    expect(diferenciaDiasFechaLocal("", "2026-12-21")).toBeNull();
  });

  it("convierte entre HH:MM y minutos desde la medianoche", () => {
    expect(horaLocalAMinutos("00:00")).toBe(0);
    expect(horaLocalAMinutos("09:05")).toBe(545);
    expect(horaLocalAMinutos("23:59")).toBe(1439);
    expect(horaLocalAMinutos("24:00")).toBeNull();
    expect(minutosAHoraLocal(0)).toBe("00:00");
    expect(minutosAHoraLocal(545)).toBe("09:05");
    expect(minutosAHoraLocal(1439)).toBe("23:59");
    expect(minutosAHoraLocal(1440)).toBeNull();
    expect(minutosAHoraLocal(-1)).toBeNull();
  });

  it("construye instantes UTC desde fecha y hora local", () => {
    expect(fechaLocalHoraBogotaAUtc("2026-12-31", "23:30")?.toISOString()).toBe(
      "2027-01-01T04:30:00.000Z",
    );
    expect(fechaLocalHoraBogotaAUtc("2026-12-31", "24:00")).toBeNull();
    expect(fechaLocalHoraBogotaAUtc("2026-02-29", "09:00")).toBeNull();
  });

  it("formatea una fecha local legible en español", () => {
    expect(formatearFechaLocalLegible("2026-12-21")).toBe(
      "lunes, 21 de diciembre",
    );
    expect(formatearFechaLocalLegible("2027-01-01")).toBe(
      "viernes, 1 de enero",
    );
    expect(formatearFechaLocalLegible("2026-02-29")).toBe("");
  });
});
