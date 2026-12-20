import { describe, expect, it } from "vitest";
import {
  DIAS_SEMANA,
  nombreDiaSemana,
  ordenarTramosPorDia,
} from "@/features/horarios/dias";
import {
  BLOQUEO_MOTIVO_MAX,
  esquemaBloqueoFormulario,
  esquemaEliminarBloqueo,
  esquemaEliminarTramo,
  esquemaNuevoBloqueo,
  esquemaNuevoTramo,
  esquemaSemanaTramos,
  esquemaTramoFormulario,
  esquemaTramosDia,
  hayTramosSolapados,
  seSolapanTramos,
} from "@/features/horarios/schemas";

const ID_MIEMBRO = "11111111-1111-4111-8111-111111111111";
const ID_REGISTRO = "22222222-2222-4222-8222-222222222222";

describe("día de la semana (0-6)", () => {
  it("cubre los siete días con 0 = domingo y 6 = sábado", () => {
    expect(DIAS_SEMANA.map((dia) => dia.valor)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(nombreDiaSemana(0)).toBe("Domingo");
    expect(nombreDiaSemana(1)).toBe("Lunes");
    expect(nombreDiaSemana(6)).toBe("Sábado");
    expect(nombreDiaSemana(7)).toBe("Día no válido");
  });

  it("ordena tramos de lunes a domingo sin mutar el original", () => {
    const original = [
      { id: "d", diaSemana: 0, horaInicio: "10:00", horaFin: "11:00" },
      { id: "b", diaSemana: 1, horaInicio: "14:00", horaFin: "16:00" },
      { id: "a", diaSemana: 1, horaInicio: "09:00", horaFin: "12:00" },
      { id: "c", diaSemana: 6, horaInicio: "08:00", horaFin: "09:00" },
    ];
    const ordenados = ordenarTramosPorDia(original);
    expect(ordenados.map((tramo) => tramo.id)).toEqual(["a", "b", "c", "d"]);
    expect(original.map((tramo) => tramo.id)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("validación de tramos de horario", () => {
  it("acepta un tramo válido y recorta espacios en las horas", () => {
    const resultado = esquemaNuevoTramo.safeParse({
      miembroId: ID_MIEMBRO,
      diaSemana: 1,
      horaInicio: " 09:00 ",
      horaFin: "12:30",
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data).toEqual({
        miembroId: ID_MIEMBRO,
        diaSemana: 1,
        horaInicio: "09:00",
        horaFin: "12:30",
      });
    }
    expect(
      esquemaTramoFormulario.safeParse({
        horaInicio: "00:00",
        horaFin: "23:59",
      }).success,
    ).toBe(true);
  });

  it("rechaza días fuera de 0-6, decimales o no numéricos", () => {
    for (const diaSemana of [-1, 7, 1.5, Number.NaN, "1", null, undefined]) {
      expect(
        esquemaNuevoTramo.safeParse({
          miembroId: ID_MIEMBRO,
          diaSemana,
          horaInicio: "09:00",
          horaFin: "10:00",
        }).success,
        `día inválido: ${String(diaSemana)}`,
      ).toBe(false);
    }
  });

  it("rechaza horas con formato inválido", () => {
    for (const hora of ["", "9:00", "24:00", "09:60", "09:00:00", null]) {
      expect(
        esquemaNuevoTramo.safeParse({
          miembroId: ID_MIEMBRO,
          diaSemana: 1,
          horaInicio: hora,
          horaFin: "12:00",
        }).success,
        `hora inválida: ${String(hora)}`,
      ).toBe(false);
    }
  });

  it("exige hora de inicio estrictamente anterior a la de fin", () => {
    for (const [horaInicio, horaFin] of [
      ["12:00", "12:00"],
      ["13:00", "12:00"],
      ["00:00", "00:00"],
    ]) {
      const resultado = esquemaNuevoTramo.safeParse({
        miembroId: ID_MIEMBRO,
        diaSemana: 2,
        horaInicio,
        horaFin,
      });
      expect(resultado.success).toBe(false);
      expect(
        esquemaTramoFormulario.safeParse({ horaInicio, horaFin }).success,
      ).toBe(false);
    }
  });

  it("detecta solapamientos solo dentro del mismo día y permite adyacentes", () => {
    const manana = {
      diaSemana: 1,
      horaInicio: "09:00",
      horaFin: "12:00",
    };
    const tarde = {
      diaSemana: 1,
      horaInicio: "12:00",
      horaFin: "17:00",
    };
    const otroDia = {
      diaSemana: 2,
      horaInicio: "10:00",
      horaFin: "11:00",
    };
    expect(seSolapanTramos(manana, tarde)).toBe(false);
    expect(seSolapanTramos(manana, otroDia)).toBe(false);
    expect(
      seSolapanTramos(manana, {
        diaSemana: 1,
        horaInicio: "11:59",
        horaFin: "13:00",
      }),
    ).toBe(true);
    expect(hayTramosSolapados([manana, tarde, otroDia])).toBe(false);
    expect(
      hayTramosSolapados([
        manana,
        { diaSemana: 1, horaInicio: "11:30", horaFin: "13:00" },
      ]),
    ).toBe(true);

    expect(
      esquemaSemanaTramos.safeParse([manana, tarde, otroDia]).success,
    ).toBe(true);
    expect(
      esquemaSemanaTramos.safeParse([
        manana,
        { diaSemana: 1, horaInicio: "11:00", horaFin: "12:30" },
      ]).success,
    ).toBe(false);
    expect(esquemaTramosDia.safeParse([manana, tarde]).success).toBe(true);
    expect(
      esquemaTramosDia.safeParse([
        manana,
        { diaSemana: 1, horaInicio: "10:00", horaFin: "11:00" },
      ]).success,
    ).toBe(false);
  });

  it("exige UUID válido al eliminar tramos y bloqueos", () => {
    expect(esquemaEliminarTramo.safeParse({ id: ID_REGISTRO }).success).toBe(
      true,
    );
    expect(esquemaEliminarTramo.safeParse({ id: "no-es-uuid" }).success).toBe(
      false,
    );
    expect(esquemaEliminarBloqueo.safeParse({ id: ID_REGISTRO }).success).toBe(
      true,
    );
    expect(esquemaEliminarBloqueo.safeParse({ id: "no-es-uuid" }).success).toBe(
      false,
    );
  });
});

describe("validación de bloqueos o descansos", () => {
  const base = {
    miembroId: ID_MIEMBRO,
    inicioLocal: "2030-05-10T09:00",
    finLocal: "2030-05-10T11:30",
  };

  it("acepta un bloqueo válido y normaliza el motivo", () => {
    const sinMotivo = esquemaNuevoBloqueo.safeParse(base);
    expect(sinMotivo.success).toBe(true);
    if (sinMotivo.success) {
      expect(sinMotivo.data.motivo).toBeNull();
      expect(sinMotivo.data.inicioLocal).toBe("2030-05-10T09:00");
    }

    const conMotivo = esquemaNuevoBloqueo.safeParse({
      ...base,
      motivo: "  Almuerzo  ",
    });
    expect(conMotivo.success).toBe(true);
    if (conMotivo.success) {
      expect(conMotivo.data.motivo).toBe("Almuerzo");
    }

    const vacio = esquemaNuevoBloqueo.safeParse({ ...base, motivo: "   " });
    expect(vacio.success).toBe(true);
    if (vacio.success) {
      expect(vacio.data.motivo).toBeNull();
    }

    expect(
      esquemaBloqueoFormulario.safeParse({
        inicioLocal: "2030-05-10T09:00",
        finLocal: "2030-05-10T11:30",
        motivo: "",
      }).success,
    ).toBe(true);
  });

  it("rechaza fechas inválidas y rangos donde el fin no es posterior", () => {
    for (const [inicioLocal, finLocal] of [
      ["2030-05-10T09:00", "2030-05-10T09:00"],
      ["2030-05-10T11:00", "2030-05-10T09:00"],
      ["2030-02-30T09:00", "2030-03-01T10:00"],
      ["2030-05-10T09:00", "2030-05-10T24:00"],
    ]) {
      expect(
        esquemaNuevoBloqueo.safeParse({ ...base, inicioLocal, finLocal })
          .success,
        `rango inválido: ${inicioLocal} a ${finLocal}`,
      ).toBe(false);
      expect(
        esquemaBloqueoFormulario.safeParse({ inicioLocal, finLocal }).success,
      ).toBe(false);
    }
  });

  it("limita el motivo a 120 caracteres", () => {
    expect(
      esquemaNuevoBloqueo.safeParse({
        ...base,
        motivo: "M".repeat(BLOQUEO_MOTIVO_MAX),
      }).success,
    ).toBe(true);
    expect(
      esquemaNuevoBloqueo.safeParse({
        ...base,
        motivo: "M".repeat(BLOQUEO_MOTIVO_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      esquemaBloqueoFormulario.safeParse({
        inicioLocal: base.inicioLocal,
        finLocal: base.finLocal,
        motivo: "M".repeat(BLOQUEO_MOTIVO_MAX + 1),
      }).success,
    ).toBe(false);
  });
});
