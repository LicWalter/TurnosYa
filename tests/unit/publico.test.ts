import { describe, expect, it } from "vitest";
import { esSlugPublicoValido } from "@/features/reservas/publico";

describe("slug público", () => {
  it("acepta slugs normalizados de negocios", () => {
    expect(esSlugPublicoValido("estudio-belleza")).toBe(true);
    expect(esSlugPublicoValido("turnoya-2026")).toBe(true);
    expect(esSlugPublicoValido("abc")).toBe(true);
  });

  it("rechaza slugs reservados, cortos o sin normalizar", () => {
    for (const invalido of [
      "",
      "ab",
      "agenda",
      "login",
      "reservar",
      "servicios",
      "api",
      "Estudio",
      "estudio belleza",
      "estudio-belleza ",
      "estudio--belleza",
      "-estudio",
      "estudio-",
      "a".repeat(49),
    ]) {
      expect(esSlugPublicoValido(invalido), invalido).toBe(false);
    }
  });
});
