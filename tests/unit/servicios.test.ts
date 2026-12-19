import { describe, expect, it } from "vitest";
import {
  formatearPrecioCop,
  precioCentavosACop,
  precioCopACentavos,
} from "@/features/servicios/precio";
import {
  esquemaEstadoServicio,
  esquemaServicio,
  esquemaServicioEdicion,
  PRECIO_COP_MAX,
  SERVICIO_DURACION_MAX,
  SERVICIO_NOMBRE_MAX,
} from "@/features/servicios/schemas";

const ID_VALIDO = "11111111-1111-4111-8111-111111111111";

describe("esquema de servicio", () => {
  it("acepta nombre, duración y precio válidos y recorta el nombre", () => {
    const resultado = esquemaServicio.safeParse({
      nombre: "  Corte clásico  ",
      duracionMin: 45,
      precioCop: 50000,
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data).toEqual({
        nombre: "Corte clásico",
        duracionMin: 45,
        precioCop: 50000,
      });
    }
  });

  it("acepta precio 0 y los máximos técnicos", () => {
    expect(
      esquemaServicio.safeParse({
        nombre: "Ab",
        duracionMin: SERVICIO_DURACION_MAX,
        precioCop: 0,
      }).success,
    ).toBe(true);
    expect(
      esquemaServicio.safeParse({
        nombre: "N".repeat(SERVICIO_NOMBRE_MAX),
        duracionMin: 15,
        precioCop: PRECIO_COP_MAX,
      }).success,
    ).toBe(true);
  });

  it("rechaza nombres vacíos, cortos o demasiado largos", () => {
    const base = { duracionMin: 30, precioCop: 1000 };
    for (const nombre of ["", "   ", "A", "N".repeat(81), null, 123]) {
      expect(
        esquemaServicio.safeParse({ ...base, nombre }).success,
        `nombre inválido: ${JSON.stringify(nombre)}`,
      ).toBe(false);
    }
  });

  it("rechaza duración cero, negativa, decimal, no numérica o fuera de rango", () => {
    const base = { nombre: "Corte", precioCop: 1000 };
    for (const duracionMin of [
      0,
      -30,
      30.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "30",
      null,
      SERVICIO_DURACION_MAX + 1,
    ]) {
      expect(
        esquemaServicio.safeParse({ ...base, duracionMin }).success,
        `duración inválida: ${String(duracionMin)}`,
      ).toBe(false);
    }
  });

  it("rechaza precio negativo, decimal, no numérico o fuera de rango", () => {
    const base = { nombre: "Corte", duracionMin: 30 };
    for (const precioCop of [
      -1,
      10.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "5000",
      null,
      PRECIO_COP_MAX + 1,
    ]) {
      expect(
        esquemaServicio.safeParse({ ...base, precioCop }).success,
        `precio inválido: ${String(precioCop)}`,
      ).toBe(false);
    }
  });

  it("exige un UUID válido al editar o cambiar el estado", () => {
    expect(
      esquemaServicioEdicion.safeParse({
        id: ID_VALIDO,
        nombre: "Corte",
        duracionMin: 30,
        precioCop: 0,
      }).success,
    ).toBe(true);
    expect(
      esquemaServicioEdicion.safeParse({
        id: "no-es-uuid",
        nombre: "Corte",
        duracionMin: 30,
        precioCop: 0,
      }).success,
    ).toBe(false);
    expect(
      esquemaEstadoServicio.safeParse({ id: ID_VALIDO, activo: false }).success,
    ).toBe(true);
    expect(
      esquemaEstadoServicio.safeParse({ id: "no-es-uuid", activo: true })
        .success,
    ).toBe(false);
    expect(
      esquemaEstadoServicio.safeParse({ id: ID_VALIDO, activo: "true" })
        .success,
    ).toBe(false);
  });
});

describe("conversión y formato de precio COP", () => {
  it("convierte pesos enteros a centavos sin decimales flotantes", () => {
    expect(precioCopACentavos(0)).toBe(0);
    expect(precioCopACentavos(50000)).toBe(5_000_000);
    expect(precioCopACentavos(PRECIO_COP_MAX)).toBeLessThanOrEqual(
      2_147_483_647,
    );
  });

  it("convierte centavos a pesos y formatea en es-CO", () => {
    expect(precioCentavosACop(5_000_000)).toBe(50000);
    expect(precioCentavosACop(0)).toBe(0);
    expect(formatearPrecioCop(50000)).toBe("$ 50.000");
    expect(formatearPrecioCop(0)).toBe("$ 0");
  });
});
