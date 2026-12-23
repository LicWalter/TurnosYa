import { describe, expect, it } from "vitest";
import {
  calcularDisponibilidad,
  calcularDisponibilidadCualquiera,
  calcularHuecosDia,
  calcularHuecosProfesionalEnRango,
  cargaMinutosDia,
  type ProfesionalDisponibilidad,
} from "@/features/reservas/disponibilidad";
import {
  fechaHoraLocalBogotaAUtc,
  fechaUtcAInputLocalBogota,
  sumarDiasFechaLocal,
} from "@/lib/fechas";

const SERVICIO_ID = "11111111-1111-4111-8111-111111111111";
const SERVICIO_OTRO = "22222222-2222-4222-8222-222222222222";
const LUNES = "2026-12-21";

function instante(local: string): Date {
  const fecha = fechaHoraLocalBogotaAUtc(local);
  if (!fecha) {
    throw new Error(`Fecha de prueba inválida: ${local}`);
  }
  return fecha;
}

function horas(huecos: readonly { inicio: Date }[]): string[] {
  return huecos.map((hueco) =>
    fechaUtcAInputLocalBogota(hueco.inicio).slice(11),
  );
}

function crearProfesional(
  cambios: Partial<ProfesionalDisponibilidad> = {},
): ProfesionalDisponibilidad {
  return {
    id: "aaa",
    nombre: "Ana",
    activo: true,
    esAtendible: true,
    serviciosIds: [SERVICIO_ID],
    tramos: [{ diaSemana: 1, horaInicio: "09:00", horaFin: "11:00" }],
    bloqueos: [],
    citas: [],
    ...cambios,
  };
}

const OPCIONES = {
  ahora: instante(`${LUNES}T08:00`),
  pasoMinutos: 15,
  antelacionMinimaMinutos: 0,
  maximoDiasAdelanto: 60,
};

describe("motor de disponibilidad: huecos del día", () => {
  it("calcula el primer y el último hueco de un tramo", () => {
    const huecos = calcularHuecosDia(
      crearProfesional(),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(horas(huecos)).toEqual([
      "09:00",
      "09:15",
      "09:30",
      "09:45",
      "10:00",
      "10:15",
      "10:30",
    ]);
    expect(fechaUtcAInputLocalBogota(huecos.at(-1)!.fin).slice(11)).toBe(
      "11:00",
    );
  });

  it("respeta el paso de 15 minutos y duraciones de 30, 45 y 60", () => {
    const profesional = crearProfesional();
    const treinta = calcularHuecosDia(
      profesional,
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    const cuarentaYCinco = calcularHuecosDia(
      profesional,
      { id: SERVICIO_ID, duracionMin: 45 },
      LUNES,
      OPCIONES,
    );
    const sesenta = calcularHuecosDia(
      profesional,
      { id: SERVICIO_ID, duracionMin: 60 },
      LUNES,
      OPCIONES,
    );

    expect(horas(treinta)).toContain("09:15");
    expect(horas(cuarentaYCinco)).toEqual([
      "09:00",
      "09:15",
      "09:30",
      "09:45",
      "10:00",
      "10:15",
    ]);
    expect(horas(sesenta)).toEqual([
      "09:00",
      "09:15",
      "09:30",
      "09:45",
      "10:00",
    ]);
  });

  it("no ofrece huecos si el servicio no cabe en el tramo", () => {
    expect(
      calcularHuecosDia(
        crearProfesional(),
        { id: SERVICIO_ID, duracionMin: 121 },
        LUNES,
        OPCIONES,
      ),
    ).toEqual([]);
  });

  it("combina dos tramos del mismo día", () => {
    const huecos = calcularHuecosDia(
      crearProfesional({
        tramos: [
          { diaSemana: 1, horaInicio: "09:00", horaFin: "10:00" },
          { diaSemana: 1, horaInicio: "14:00", horaFin: "15:00" },
        ],
      }),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(horas(huecos)).toEqual([
      "09:00",
      "09:15",
      "09:30",
      "14:00",
      "14:15",
      "14:30",
    ]);
  });

  it("excluye bloqueos totales y parciales", () => {
    const total = calcularHuecosDia(
      crearProfesional({
        bloqueos: [
          {
            inicio: instante(`${LUNES}T09:00`),
            fin: instante(`${LUNES}T11:00`),
          },
        ],
      }),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(total).toEqual([]);

    const parcial = calcularHuecosDia(
      crearProfesional({
        bloqueos: [
          {
            inicio: instante(`${LUNES}T09:45`),
            fin: instante(`${LUNES}T10:15`),
          },
        ],
      }),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(horas(parcial)).toEqual(["09:00", "09:15", "10:15", "10:30"]);
  });

  it("permite una cita adyacente y excluye una cita solapada", () => {
    const adyacente = calcularHuecosDia(
      crearProfesional({
        citas: [
          {
            inicio: instante(`${LUNES}T09:00`),
            fin: instante(`${LUNES}T09:30`),
          },
        ],
      }),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(horas(adyacente)).not.toContain("09:00");
    expect(horas(adyacente)).toContain("09:30");

    const solapada = calcularHuecosDia(
      crearProfesional({
        citas: [
          {
            inicio: instante(`${LUNES}T09:10`),
            fin: instante(`${LUNES}T09:20`),
          },
        ],
      }),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      OPCIONES,
    );
    expect(horas(solapada)).toEqual([
      "09:30",
      "09:45",
      "10:00",
      "10:15",
      "10:30",
    ]);
  });

  it("aplica la hora actual y la antelación mínima", () => {
    const huecos = calcularHuecosDia(
      crearProfesional(),
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      {
        ...OPCIONES,
        ahora: instante(`${LUNES}T08:50`),
        antelacionMinimaMinutos: 30,
      },
    );
    expect(horas(huecos)[0]).toBe("09:30");
  });

  it("limita el rango a 60 días y descarta fechas pasadas", () => {
    const profesional = crearProfesional({
      tramos: Array.from({ length: 7 }, (_, diaSemana) => ({
        diaSemana,
        horaInicio: "09:00",
        horaFin: "11:00",
      })),
    });
    const limite = sumarDiasFechaLocal(LUNES, 60);
    const fuera = sumarDiasFechaLocal(LUNES, 61);
    expect(limite).not.toBeNull();
    expect(fuera).not.toBeNull();
    expect(
      calcularHuecosDia(
        profesional,
        { id: SERVICIO_ID, duracionMin: 30 },
        limite!,
        OPCIONES,
      ),
    ).not.toHaveLength(0);
    expect(
      calcularHuecosDia(
        profesional,
        { id: SERVICIO_ID, duracionMin: 30 },
        fuera!,
        OPCIONES,
      ),
    ).toEqual([]);
    expect(
      calcularHuecosDia(
        profesional,
        { id: SERVICIO_ID, duracionMin: 30 },
        "2026-12-20",
        OPCIONES,
      ),
    ).toEqual([]);
  });

  it("descarta servicios no asignados y profesionales inactivos o no atendibles", () => {
    expect(
      calcularHuecosDia(
        crearProfesional(),
        { id: SERVICIO_OTRO, duracionMin: 30 },
        LUNES,
        OPCIONES,
      ),
    ).toEqual([]);
    expect(
      calcularHuecosDia(
        crearProfesional({ activo: false }),
        { id: SERVICIO_ID, duracionMin: 30 },
        LUNES,
        OPCIONES,
      ),
    ).toEqual([]);
    expect(
      calcularHuecosDia(
        crearProfesional({ esAtendible: false }),
        { id: SERVICIO_ID, duracionMin: 30 },
        LUNES,
        OPCIONES,
      ),
    ).toEqual([]);
  });

  it("funciona cerca de la medianoche y en el cambio de mes", () => {
    const profesional = crearProfesional({
      tramos: [{ diaSemana: 5, horaInicio: "00:00", horaFin: "02:00" }],
    });
    // 2027-01-01 es viernes; el rango cruza de diciembre a enero.
    const huecos = calcularHuecosDia(
      profesional,
      { id: SERVICIO_ID, duracionMin: 30 },
      "2027-01-01",
      {
        ...OPCIONES,
        ahora: instante("2027-01-01T00:10"),
        antelacionMinimaMinutos: 30,
      },
    );
    expect(horas(huecos)[0]).toBe("00:45");
    expect(horas(huecos).at(-1)).toBe("01:30");
  });
});

describe("motor de disponibilidad: rangos y «cualquiera»", () => {
  it("devuelve solo días con huecos y recorta el rango", () => {
    const profesional = crearProfesional({
      tramos: Array.from({ length: 7 }, (_, diaSemana) => ({
        diaSemana,
        horaInicio: "09:00",
        horaFin: "11:00",
      })),
    });
    const dias = calcularHuecosProfesionalEnRango(
      profesional,
      { id: SERVICIO_ID, duracionMin: 30 },
      "2026-12-21",
      "2026-12-23",
      OPCIONES,
    );
    expect(dias.map((dia) => dia.fecha)).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]);

    const recortado = calcularHuecosProfesionalEnRango(
      profesional,
      { id: SERVICIO_ID, duracionMin: 30 },
      "2026-12-01",
      "2027-03-01",
      OPCIONES,
    );
    expect(recortado[0]?.fecha).toBe(LUNES);
    expect(recortado.at(-1)?.fecha).toBe(sumarDiasFechaLocal(LUNES, 60));
  });

  it("calcula la carga del día en minutos", () => {
    const profesional = crearProfesional({
      citas: [
        {
          inicio: instante(`${LUNES}T09:00`),
          fin: instante(`${LUNES}T09:45`),
        },
        {
          inicio: instante(`${LUNES}T10:00`),
          fin: instante(`${LUNES}T10:30`),
        },
      ],
    });
    expect(cargaMinutosDia(profesional, LUNES)).toBe(75);
    expect(cargaMinutosDia(profesional, "2026-12-22")).toBe(0);
  });

  it("elige al profesional con menor carga y desempata por id", () => {
    const ana = crearProfesional({
      id: "bbb",
      nombre: "Ana",
      citas: [
        {
          inicio: instante(`${LUNES}T15:00`),
          fin: instante(`${LUNES}T16:00`),
        },
      ],
    });
    const beto = crearProfesional({
      id: "aaa",
      nombre: "Beto",
      citas: [
        {
          inicio: instante(`${LUNES}T15:00`),
          fin: instante(`${LUNES}T15:30`),
        },
      ],
    });
    const carla = crearProfesional({
      id: "ccc",
      nombre: "Carla",
      citas: [
        {
          inicio: instante(`${LUNES}T15:00`),
          fin: instante(`${LUNES}T15:30`),
        },
      ],
    });

    const dias = calcularDisponibilidadCualquiera(
      [ana, beto, carla],
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      LUNES,
      OPCIONES,
    );
    expect(dias).toHaveLength(1);
    expect(dias[0]?.huecos).not.toHaveLength(0);
    expect(new Set(dias[0]?.huecos.map((hueco) => hueco.memberId))).toEqual(
      new Set(["aaa"]),
    );
  });

  it("no devuelve dos huecos a la misma hora y respeta la disponibilidad real", () => {
    const ana = crearProfesional({ id: "aaa" });
    const beto = crearProfesional({
      id: "bbb",
      citas: [
        {
          inicio: instante(`${LUNES}T09:00`),
          fin: instante(`${LUNES}T10:00`),
        },
      ],
    });
    const dias = calcularDisponibilidadCualquiera(
      [ana, beto],
      { id: SERVICIO_ID, duracionMin: 30 },
      LUNES,
      LUNES,
      OPCIONES,
    );
    const inicios =
      dias[0]?.huecos.map((hueco) => hueco.inicio.getTime()) ?? [];
    expect(new Set(inicios).size).toBe(inicios.length);
    const aLasNueve = dias[0]?.huecos.find(
      (hueco) => horas([hueco])[0] === "09:00",
    );
    expect(aLasNueve?.memberId).toBe("aaa");
  });

  it("con miembroId calcula solo ese profesional", () => {
    const ana = crearProfesional({ id: "aaa" });
    const beto = crearProfesional({ id: "bbb", nombre: "Beto" });
    const dias = calcularDisponibilidad({
      profesionales: [ana, beto],
      servicio: { id: SERVICIO_ID, duracionMin: 30 },
      desde: LUNES,
      hasta: LUNES,
      miembroId: "bbb",
      opciones: OPCIONES,
    });
    expect(dias[0]?.huecos.every((hueco) => hueco.memberId === "bbb")).toBe(
      true,
    );
    expect(
      calcularDisponibilidad({
        profesionales: [ana, beto],
        servicio: { id: SERVICIO_ID, duracionMin: 30 },
        desde: LUNES,
        hasta: LUNES,
        miembroId: "no-existe",
        opciones: OPCIONES,
      }),
    ).toEqual([]);
  });
});
