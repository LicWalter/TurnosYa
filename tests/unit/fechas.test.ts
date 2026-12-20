import { describe, expect, it } from "vitest";
import {
  esFechaHoraLocalValida,
  esHoraLocalValida,
  fechaHoraLocalBogotaAUtc,
  fechaUtcAInputLocalBogota,
  formatearFechaHoraBogota,
  formatearRangoHorarioBogota,
  horaLocalDesdeBd,
  OFFSET_BOGOTA_MINUTOS,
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
