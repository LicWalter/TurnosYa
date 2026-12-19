import { describe, expect, it } from "vitest";
import {
  esSlugReservado,
  normalizarSlug,
  SLUGS_RESERVADOS,
} from "@/config/slugs";
import {
  esquemaInicioSesion,
  esquemaNegocio,
  esquemaRegistro,
  rutaInternaSegura,
} from "@/lib/validaciones";

describe("slugs", () => {
  it("normaliza tildes, mayúsculas, espacios y símbolos", () => {
    expect(normalizarSlug("Peluquería Luna")).toBe("peluqueria-luna");
    expect(normalizarSlug("  Spa & Belleza 2026  ")).toBe("spa-belleza-2026");
    expect(normalizarSlug("---Estudio---")).toBe("estudio");
    expect(normalizarSlug("Añá")).toBe("ana");
  });

  it("limita el slug a 48 caracteres y no deja guion final", () => {
    const resultado = normalizarSlug(`${"a".repeat(47)} b`);
    expect(resultado.length).toBeLessThanOrEqual(48);
    expect(resultado.endsWith("-")).toBe(false);
    expect(resultado).toBe("a".repeat(47));
  });

  it("detecta la lista única de slugs reservados", () => {
    expect(SLUGS_RESERVADOS).toContain("login");
    expect(SLUGS_RESERVADOS).toContain("registro");
    expect(SLUGS_RESERVADOS).toContain("onboarding");
    expect(SLUGS_RESERVADOS).toContain("agenda");
    expect(SLUGS_RESERVADOS).toContain("reservar");
    expect(SLUGS_RESERVADOS).toContain("api");
    expect(esSlugReservado("login")).toBe(true);
    expect(esSlugReservado("peluqueria-luna")).toBe(false);
    expect(esSlugReservado("LOGIN")).toBe(false);
  });
});

describe("validaciones de formularios", () => {
  it("acepta un negocio válido y normaliza el slug", () => {
    const resultado = esquemaNegocio.safeParse({
      nombre: "Peluquería Luna",
      slug: "Peluquería Luna",
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data).toEqual({
        nombre: "Peluquería Luna",
        slug: "peluqueria-luna",
      });
    }
  });

  it("rechaza nombres fuera de rango y slugs inválidos o reservados", () => {
    expect(
      esquemaNegocio.safeParse({ nombre: "A", slug: "peluqueria" }).success,
    ).toBe(false);
    expect(
      esquemaNegocio.safeParse({
        nombre: "P".repeat(81),
        slug: "peluqueria",
      }).success,
    ).toBe(false);
    expect(
      esquemaNegocio.safeParse({ nombre: "Negocio", slug: "ab" }).success,
    ).toBe(false);
    expect(
      esquemaNegocio.safeParse({ nombre: "Negocio", slug: "con espacio" })
        .success,
    ).toBe(true);
    expect(
      esquemaNegocio.safeParse({ nombre: "Negocio", slug: "guion--doble" })
        .success,
    ).toBe(true);
    expect(
      esquemaNegocio.safeParse({ nombre: "Negocio", slug: "login" }).success,
    ).toBe(false);
    const largo = esquemaNegocio.safeParse({
      nombre: "Negocio",
      slug: "a".repeat(49),
    });
    expect(largo.success).toBe(true);
    if (largo.success) {
      expect(largo.data.slug).toHaveLength(48);
    }
    expect(
      esquemaNegocio.safeParse({
        nombre: "Negocio",
        slug: "a".repeat(121),
      }).success,
    ).toBe(false);
  });

  it("valida registro y normaliza el correo", () => {
    const valido = esquemaRegistro.safeParse({
      nombre: "Ana Pérez",
      email: "  Ana@Ejemplo.COM ",
      password: "secreto123",
    });
    expect(valido.success).toBe(true);
    if (valido.success) {
      expect(valido.data.email).toBe("ana@ejemplo.com");
    }

    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "correo-invalido",
        password: "secreto123",
      }).success,
    ).toBe(false);
    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "ana@ejemplo.com",
        password: "corta1",
      }).success,
    ).toBe(false);
    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "ana@ejemplo.com",
        password: "solamenteletras",
      }).success,
    ).toBe(false);
    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "ana@ejemplo.com",
        password: "12345678",
      }).success,
    ).toBe(false);
    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "ana@ejemplo.com",
        password: `${"a".repeat(73)}1`,
      }).success,
    ).toBe(false);
    // 72 caracteres con letras y números es el máximo permitido.
    expect(
      esquemaRegistro.safeParse({
        nombre: "Ana",
        email: "ana@ejemplo.com",
        password: `${"a".repeat(71)}1`,
      }).success,
    ).toBe(true);
  });

  it("valida inicio de sesión", () => {
    expect(
      esquemaInicioSesion.safeParse({
        email: "ana@ejemplo.com",
        password: "secreto123",
      }).success,
    ).toBe(true);
    expect(
      esquemaInicioSesion.safeParse({ email: "ana@ejemplo.com", password: "" })
        .success,
    ).toBe(false);
    expect(
      esquemaInicioSesion.safeParse({ email: "no-es-correo", password: "x" })
        .success,
    ).toBe(false);
  });
});

describe("rutas internas seguras", () => {
  it("acepta rutas internas y rechaza destinos externos o peligrosos", () => {
    expect(rutaInternaSegura("/agenda")).toBe("/agenda");
    expect(rutaInternaSegura("/clientes?ver=1")).toBe("/clientes?ver=1");
    expect(rutaInternaSegura("https://evil.example")).toBe("/onboarding");
    expect(rutaInternaSegura("//evil.example")).toBe("/onboarding");
    expect(rutaInternaSegura("/\\evil.example")).toBe("/onboarding");
    expect(rutaInternaSegura("agenda")).toBe("/onboarding");
    expect(rutaInternaSegura("/agenda\n")).toBe("/agenda");
    expect(rutaInternaSegura("/agenda\r\nmal")).toBe("/onboarding");
    expect(rutaInternaSegura("/agenda\u0000")).toBe("/onboarding");
    expect(rutaInternaSegura(undefined, "/login")).toBe("/login");
    expect(rutaInternaSegura(123)).toBe("/onboarding");
  });
});
