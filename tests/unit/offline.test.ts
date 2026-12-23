import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RespuestaAgenda } from "@/features/agenda/types";
import {
  borrarCopiasAgenda,
  construirCopiaAgenda,
  guardarCopiaAgenda,
  leerCopiaAgenda,
} from "@/lib/offline/agendaCache";

// 23:00 del 22 en Colombia, ya 23 en UTC.
const AHORA = new Date("2026-12-23T04:00:00Z");

function crearAlmacen() {
  const datos = new Map<string, string>();
  return {
    datos,
    get length() {
      return datos.size;
    },
    key: (i: number) => [...datos.keys()][i] ?? null,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
  };
}

const cita = (inicio: string) => ({
  id: "cita-1",
  inicio,
  fin: inicio,
  estado: "confirmada" as const,
  servicioNombre: "Corte",
  duracionMin: 30,
  precioCentavos: 100,
  precioFinalCentavos: null,
  memberId: "m",
  profesionalNombre: "Ana",
  clienteNombre: "Luz",
  clienteTelefono: "+573001234567",
  origen: "panel" as const,
});
const agenda = {
  dias: ["2026-12-21", "2026-12-22"],
  citas: [cita("2026-12-21T15:00:00Z"), cita("2026-12-23T01:00:00Z")],
} as unknown as RespuestaAgenda;

let almacen: ReturnType<typeof crearAlmacen>;
beforeEach(() => {
  almacen = crearAlmacen();
  vi.stubGlobal("window", { localStorage: almacen });
});
afterEach(() => vi.unstubAllGlobals());

describe("copia sin conexión", () => {
  it("guarda solo hoy en Bogotá y sin ids ni precios", () => {
    const copia = construirCopiaAgenda(agenda, "Estudio", AHORA);
    expect(copia?.fecha).toBe("2026-12-22");
    expect(copia?.citas).toHaveLength(1);
    expect(JSON.stringify(copia)).not.toMatch(/cita-1|precio/);
    expect(
      construirCopiaAgenda({ ...agenda, dias: ["2026-12-21"] }, "E", AHORA),
    ).toBeNull();
  });

  it("una cuenta reemplaza a otra y borrar no toca otras claves", () => {
    const copia = construirCopiaAgenda(agenda, "Estudio", AHORA)!;
    almacen.setItem("otra", "x");
    guardarCopiaAgenda("a", copia);
    guardarCopiaAgenda("b", { ...copia, negocio: "Otro" });
    expect(leerCopiaAgenda(AHORA)?.negocio).toBe("Otro");
    expect(almacen.datos.size).toBe(2);
    borrarCopiasAgenda();
    expect([...almacen.datos.keys()]).toEqual(["otra"]);
  });

  it("elimina la de otro día y la ilegible", () => {
    guardarCopiaAgenda("a", construirCopiaAgenda(agenda, "E", AHORA)!);
    expect(leerCopiaAgenda(new Date("2026-12-23T05:00:00Z"))).toBeNull();
    almacen.setItem("turnoya:agenda:x", "{");
    expect(leerCopiaAgenda(AHORA)).toBeNull();
    expect(almacen.datos.size).toBe(0);
  });

  it("no falla si el almacenamiento está bloqueado", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("bloqueado");
      },
    });
    expect(leerCopiaAgenda(AHORA)).toBeNull();
    expect(() => borrarCopiasAgenda()).not.toThrow();
  });
});
