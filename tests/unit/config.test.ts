import { describe, expect, it } from "vitest";
import { DERECHOS_POR_PLAN, PLANES_MVP, type Plan } from "@/config/planes";
import { RESERVAS_MVP } from "@/config/reservas";

describe("configuración inicial de planes", () => {
  it("define los límites acordados por plan", () => {
    expect(PLANES_MVP).toEqual(["gratis", "basico", "pro"]);
    expect(DERECHOS_POR_PLAN.gratis).toMatchObject({
      maxProfesionales: 1,
      maxCitasMes: 30,
      canalesRecordatorio: ["correo"],
      reportesCompletos: false,
      marcaPersonalizada: false,
    });
    expect(DERECHOS_POR_PLAN.basico).toMatchObject({
      maxProfesionales: 2,
      maxCitasMes: null,
      canalesRecordatorio: ["correo", "whatsapp"],
      reportesCompletos: false,
      marcaPersonalizada: false,
    });
    expect(DERECHOS_POR_PLAN.pro).toMatchObject({
      maxProfesionales: 8,
      maxCitasMes: null,
      canalesRecordatorio: ["correo", "whatsapp"],
      reportesCompletos: true,
      marcaPersonalizada: true,
    });
  });

  it("cada plan tiene una entrada tipada y etiqueta visible", () => {
    for (const plan of PLANES_MVP) {
      const derechos = DERECHOS_POR_PLAN[plan as Plan];
      expect(derechos.plan).toBe(plan);
      expect(derechos.etiqueta.length).toBeGreaterThan(0);
    }
  });
});

describe("configuración inicial de reservas", () => {
  it("fija los valores del MVP para Colombia", () => {
    expect(RESERVAS_MVP).toEqual({
      zonaHoraria: "America/Bogota",
      moneda: "COP",
      prefijoTelefono: "+57",
      pasoMinutos: 15,
      antelacionMinimaMinutos: 30,
      maximoDiasAdelanto: 60,
      bufferMinutos: 0,
    });
  });
});
