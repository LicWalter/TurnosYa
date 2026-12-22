import { describe, expect, it } from "vitest";
import {
  configuracionCompleta,
  pasosConfiguracion,
} from "@/features/activacion/pasos";

const NUEVO = {
  servicioActivo: false,
  profesionalConServicio: false,
  profesionalConHorario: false,
  tieneCitas: false,
  miembroPropioId: "m1",
};

describe("guía de inicio", () => {
  it("lista los pasos en orden y termina solo cuando todos están hechos", () => {
    const pasos = pasosConfiguracion(NUEVO);
    expect(pasos.map((paso) => paso.clave)).toEqual([
      "servicio",
      "asignacion",
      "horario",
      "compartir",
    ]);
    expect(pasos.some((paso) => paso.hecho)).toBe(false);
    expect(
      configuracionCompleta(
        pasosConfiguracion({
          ...NUEVO,
          servicioActivo: true,
          profesionalConServicio: true,
          profesionalConHorario: true,
        }),
      ),
    ).toBe(false);
    expect(
      configuracionCompleta(
        pasosConfiguracion({
          ...NUEVO,
          servicioActivo: true,
          profesionalConServicio: true,
          profesionalConHorario: true,
          tieneCitas: true,
        }),
      ),
    ).toBe(true);
  });

  it("envía a los horarios propios, o al equipo si el dueño no atiende", () => {
    const horario = (miembroPropioId: string | null) =>
      pasosConfiguracion({ ...NUEVO, miembroPropioId })[2].href;
    expect(horario("m1")).toBe("/equipo/m1/horarios");
    expect(horario(null)).toBe("/equipo");
  });
});
