import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DIAS_PARA_BORRAR, VERSION_POLITICA } from "@/config/legal";
import { esquemaAltaNegocio } from "@/lib/validaciones";

describe("aceptación de términos", () => {
  it("el alta del negocio la exige", () => {
    const base = { nombre: "Peluquería Luna", slug: "peluqueria-luna" };
    expect(
      esquemaAltaNegocio.safeParse({ ...base, aceptaTerminos: true }).success,
    ).toBe(true);
    for (const aceptaTerminos of [false, undefined, "true"]) {
      expect(
        esquemaAltaNegocio.safeParse({ ...base, aceptaTerminos }).success,
      ).toBe(false);
    }
  });

  it("la versión mostrada es una fecha y el plazo coincide con los textos", () => {
    expect(VERSION_POLITICA).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(DIAS_PARA_BORRAR).toBe(30);
    for (const pagina of ["privacidad", "terminos"]) {
      expect(
        readFileSync(`src/app/(marketing)/${pagina}/page.tsx`, "utf8"),
      ).toContain("{DIAS_PARA_BORRAR} días");
    }
  });
});
