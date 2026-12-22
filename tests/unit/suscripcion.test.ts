import { describe, expect, it } from "vitest";
import { ESTADOS_SUSCRIPCION, PLANES_MVP } from "@/config/planes";
import { esquemaColorMarca, textoSobreColor } from "@/features/negocio/marca";
import { caracteristicasPlan } from "@/features/suscripcion/components/ResumenPlan";
import {
  calcularPlanEfectivo,
  derivarDerechos,
  esEstadoSuscripcion,
  puedeAgregarProfesional,
} from "@/features/suscripcion/derechos";
import { rangoMesBogota } from "@/lib/fechas";

const FIN = new Date("2026-12-10T05:00:00.000Z");
const DIA = 86_400_000;
const despues = (ms: number) => new Date(FIN.getTime() + ms);

describe("plan efectivo", () => {
  it.each(["prueba", "cancelada"] as const)(
    "%s conserva el plan solo hasta el fin del periodo",
    (estado) => {
      const suscripcion = {
        plan: "pro" as const,
        estado,
        periodoActualFin: FIN,
      };
      expect(calcularPlanEfectivo(suscripcion, despues(-1))).toBe("pro");
      expect(calcularPlanEfectivo(suscripcion, FIN)).toBe("gratis");
    },
  );

  it.each(["activa", "gracia"] as const)(
    "%s tiene 5 días más tras el fin del periodo",
    (estado) => {
      const suscripcion = {
        plan: "basico" as const,
        estado,
        periodoActualFin: FIN,
      };
      expect(calcularPlanEfectivo(suscripcion, despues(5 * DIA - 1))).toBe(
        "basico",
      );
      expect(calcularPlanEfectivo(suscripcion, despues(5 * DIA))).toBe(
        "gratis",
      );
    },
  );

  it("vencida equivale a Gratis y sin fecha solo la cancelada pierde el plan", () => {
    expect(
      calcularPlanEfectivo(
        { plan: "pro", estado: "vencida", periodoActualFin: despues(DIA) },
        FIN,
      ),
    ).toBe("gratis");
    const sinFecha = ESTADOS_SUSCRIPCION.map((estado) => [
      estado,
      calcularPlanEfectivo(
        { plan: "pro", estado, periodoActualFin: null },
        FIN,
      ),
    ]);
    expect(Object.fromEntries(sinFecha)).toEqual({
      prueba: "pro",
      activa: "pro",
      gracia: "pro",
      vencida: "gratis",
      cancelada: "gratis",
    });
  });

  it("solo reconoce los estados definidos", () => {
    expect(esEstadoSuscripcion("gracia")).toBe(true);
    expect(esEstadoSuscripcion("pausada")).toBe(false);
  });
});

describe("derechos por plan", () => {
  it("admite 1, 2 y 8 profesionales y rechaza el siguiente", () => {
    const maximos = { gratis: 1, basico: 2, pro: 8 };
    for (const plan of PLANES_MVP) {
      const derechos = derivarDerechos(plan);
      expect(puedeAgregarProfesional(derechos, maximos[plan] - 1)).toBe(true);
      expect(puedeAgregarProfesional(derechos, maximos[plan])).toBe(false);
    }
  });

  it("WhatsApp desde Básico; reportes y marca solo en Pro", () => {
    expect(caracteristicasPlan(derivarDerechos("gratis"))).toEqual([
      "1 profesional",
      "30 citas al mes",
      "Recordatorios por correo",
    ]);
    expect(caracteristicasPlan(derivarDerechos("basico"))).toEqual([
      "Hasta 2 profesionales",
      "Citas ilimitadas",
      "Recordatorios por WhatsApp y correo",
    ]);
    expect(caracteristicasPlan(derivarDerechos("pro"))).toEqual([
      "Hasta 8 profesionales",
      "Citas ilimitadas",
      "Recordatorios por WhatsApp y correo",
      "Reportes completos",
      "Color de tu marca",
    ]);
  });
});

describe("corte de mes en Bogotá", () => {
  it("cambia de mes a las 05:00 UTC, también en el cambio de año", () => {
    expect(rangoMesBogota(new Date("2027-01-01T04:59:59.999Z"))).toEqual({
      inicio: new Date("2026-12-01T05:00:00.000Z"),
      fin: new Date("2027-01-01T05:00:00.000Z"),
    });
    expect(rangoMesBogota(new Date("2027-01-01T05:00:00.000Z"))).toEqual({
      inicio: new Date("2027-01-01T05:00:00.000Z"),
      fin: new Date("2027-02-01T05:00:00.000Z"),
    });
  });
});

describe("color de marca", () => {
  it("normaliza y rechaza valores que no son un color hexadecimal", () => {
    expect(esquemaColorMarca.parse({ color: " #AABBCC " }).color).toBe(
      "#aabbcc",
    );
    expect(esquemaColorMarca.parse({ color: null }).color).toBeNull();
    for (const color of ["red", "#fff", "#12345g", "#123456;x"]) {
      expect(esquemaColorMarca.safeParse({ color }).success).toBe(false);
    }
  });

  it("elige el texto con más contraste", () => {
    expect(textoSobreColor("#087c60")).toBe("#ffffff");
    expect(textoSobreColor("#ffe066")).toBe("#000000");
    expect(textoSobreColor("#000000")).toBe("#ffffff");
    expect(textoSobreColor("#ffffff")).toBe("#000000");
  });
});
