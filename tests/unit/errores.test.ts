import { describe, expect, it } from "vitest";
import { leerErrorBd } from "@/lib/db/errores";

describe("leerErrorBd", () => {
  it("prefiere el error real de Postgres sobre el envoltorio de Drizzle", () => {
    const error = new Error(
      "Failed query: select public.crear_negocio_inicial",
    ) as Error & {
      code?: string;
      cause?: unknown;
    };
    error.cause = Object.assign(new Error("slug_en_uso"), {
      code: "P0001",
      constraint: "businesses_slug_unique",
    });

    expect(leerErrorBd(error)).toEqual({
      code: "P0001",
      message: "slug_en_uso",
      constraint: "businesses_slug_unique",
    });
  });

  it("devuelve un objeto vacío si no recibe un error", () => {
    expect(leerErrorBd(undefined)).toEqual({});
    expect(leerErrorBd("texto")).toEqual({});
  });

  it("no se cuelga con cadenas profundas y conserva el último código", () => {
    let actual: Error & { code?: string; cause?: unknown } = Object.assign(
      new Error("nivel 8"),
      { code: "23505" },
    );
    for (let nivel = 7; nivel >= 1; nivel -= 1) {
      actual = Object.assign(new Error(`nivel ${nivel}`), {
        cause: actual,
      });
    }
    const datos = leerErrorBd(actual);
    expect(datos.code).toBe("23505");
    expect(datos.message).toBe("nivel 8");
  });
});
