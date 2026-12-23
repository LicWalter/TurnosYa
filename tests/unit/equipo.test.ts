import { describe, expect, it } from "vitest";
import { DERECHOS_POR_PLAN } from "@/config/planes";
import {
  contarProfesionales,
  derivarDerechos,
  esPlanMvp,
  esProfesionalActivo,
  puedeAgregarProfesional,
  type MiembroParaLimite,
} from "@/features/suscripcion/derechos";
import {
  esquemaAceptarInvitacion,
  esquemaActualizacionMiembro,
  esquemaCancelarInvitacion,
  esquemaInvitacion,
  MAX_SERVICIOS_ASIGNABLES,
} from "@/features/equipo/schemas";

const ID_VALIDO = "11111111-1111-4111-8111-111111111111";
const ID_SERVICIO_A = "22222222-2222-4222-8222-222222222222";
const ID_SERVICIO_B = "33333333-3333-4333-8333-333333333333";

describe("derechos y límite de profesionales por plan", () => {
  it("Gratis permite 1, Básico 2 y Pro 8 profesionales activos", () => {
    expect(derivarDerechos("gratis").maxProfesionales).toBe(1);
    expect(derivarDerechos("basico").maxProfesionales).toBe(2);
    expect(derivarDerechos("pro").maxProfesionales).toBe(8);
    expect(DERECHOS_POR_PLAN.gratis.maxProfesionales).toBe(1);
    expect(DERECHOS_POR_PLAN.basico.maxProfesionales).toBe(2);
    expect(DERECHOS_POR_PLAN.pro.maxProfesionales).toBe(8);
  });

  it("reconoce solo los planes del MVP", () => {
    expect(esPlanMvp("gratis")).toBe(true);
    expect(esPlanMvp("basico")).toBe(true);
    expect(esPlanMvp("pro")).toBe(true);
    expect(esPlanMvp("platino")).toBe(false);
    expect(esPlanMvp("")).toBe(false);
  });

  it("solo cuenta como profesional a un miembro con cuenta, activo y atendible", () => {
    const dueno: MiembroParaLimite = {
      userId: "u-owner",
      activo: true,
      esAtendible: true,
    };
    const staffAtendible: MiembroParaLimite = {
      userId: "u-staff",
      activo: true,
      esAtendible: true,
    };
    const staffNoAtendible: MiembroParaLimite = {
      userId: "u-staff-2",
      activo: true,
      esAtendible: false,
    };
    const staffInactivo: MiembroParaLimite = {
      userId: "u-staff-3",
      activo: false,
      esAtendible: true,
    };
    const invitacionPendiente: MiembroParaLimite = {
      userId: null,
      activo: true,
      esAtendible: true,
    };
    const invitacionInactiva: MiembroParaLimite = {
      userId: null,
      activo: false,
      esAtendible: true,
    };

    expect(esProfesionalActivo(dueno)).toBe(true);
    expect(esProfesionalActivo(staffAtendible)).toBe(true);
    expect(esProfesionalActivo(staffNoAtendible)).toBe(false);
    expect(esProfesionalActivo(staffInactivo)).toBe(false);
    expect(esProfesionalActivo(invitacionPendiente)).toBe(false);
    expect(esProfesionalActivo(invitacionInactiva)).toBe(false);

    expect(
      contarProfesionales([
        dueno,
        staffAtendible,
        staffNoAtendible,
        staffInactivo,
        invitacionPendiente,
        invitacionInactiva,
      ]),
    ).toBe(2);
    expect(contarProfesionales([])).toBe(0);
  });

  it("no permite agregar un profesional cuando el negocio ya está en el límite", () => {
    expect(puedeAgregarProfesional(derivarDerechos("gratis"), 0)).toBe(true);
    expect(puedeAgregarProfesional(derivarDerechos("gratis"), 1)).toBe(false);
    expect(puedeAgregarProfesional(derivarDerechos("basico"), 1)).toBe(true);
    expect(puedeAgregarProfesional(derivarDerechos("basico"), 2)).toBe(false);
    expect(puedeAgregarProfesional(derivarDerechos("pro"), 7)).toBe(true);
    expect(puedeAgregarProfesional(derivarDerechos("pro"), 8)).toBe(false);
  });
});

describe("esquemas del equipo e invitaciones", () => {
  it("normaliza nombre y correo de la invitación", () => {
    const resultado = esquemaInvitacion.safeParse({
      nombre: "  Laura Gómez  ",
      correo: "  Laura.Gomez@Correo.COM ",
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data).toEqual({
        nombre: "Laura Gómez",
        correo: "laura.gomez@correo.com",
      });
    }
  });

  it("rechaza invitaciones con nombre o correo inválidos", () => {
    const base = { nombre: "Laura Gómez", correo: "laura@correo.com" };
    for (const nombre of ["", "  ", "A", "N".repeat(81), null, 123]) {
      expect(
        esquemaInvitacion.safeParse({ ...base, nombre }).success,
        `nombre inválido: ${JSON.stringify(nombre)}`,
      ).toBe(false);
    }
    for (const correo of [
      "",
      "laura",
      "laura@",
      "@correo.com",
      "laura@correo",
      "laura @correo.com",
      "laura\n@correo.com",
      "laura@correo.com\nx",
      "a".repeat(245) + "@correo.com",
      null,
      123,
    ]) {
      expect(
        esquemaInvitacion.safeParse({ ...base, correo }).success,
        `correo inválido: ${JSON.stringify(correo)}`,
      ).toBe(false);
    }
  });

  it("actualiza miembros con booleanos, UUID válido y servicios únicos", () => {
    const resultado = esquemaActualizacionMiembro.safeParse({
      id: ID_VALIDO,
      nombre: "  Laura Gómez  ",
      activo: true,
      esAtendible: false,
      serviceIds: [ID_SERVICIO_A, ID_SERVICIO_B, ID_SERVICIO_A],
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data).toEqual({
        id: ID_VALIDO,
        nombre: "Laura Gómez",
        activo: true,
        esAtendible: false,
        serviceIds: [ID_SERVICIO_A, ID_SERVICIO_B],
      });
    }

    const base = {
      id: ID_VALIDO,
      nombre: "Laura Gómez",
      activo: true,
      esAtendible: true,
      serviceIds: [],
    };
    expect(
      esquemaActualizacionMiembro.safeParse({ ...base, id: "no-uuid" }).success,
    ).toBe(false);
    expect(
      esquemaActualizacionMiembro.safeParse({ ...base, activo: "true" })
        .success,
    ).toBe(false);
    expect(
      esquemaActualizacionMiembro.safeParse({ ...base, esAtendible: 1 })
        .success,
    ).toBe(false);
    expect(
      esquemaActualizacionMiembro.safeParse({
        ...base,
        serviceIds: ["no-uuid"],
      }).success,
    ).toBe(false);
    expect(
      esquemaActualizacionMiembro.safeParse({
        ...base,
        serviceIds: Array.from(
          { length: MAX_SERVICIOS_ASIGNABLES + 1 },
          (_, indice) =>
            `00000000-0000-4000-8000-${String(indice).padStart(12, "0")}`,
        ),
      }).success,
    ).toBe(false);
  });

  it("valida el UUID al cancelar una invitación", () => {
    expect(esquemaCancelarInvitacion.safeParse({ id: ID_VALIDO }).success).toBe(
      true,
    );
    expect(esquemaCancelarInvitacion.safeParse({ id: "x" }).success).toBe(
      false,
    );
    expect(esquemaCancelarInvitacion.safeParse({}).success).toBe(false);
  });

  it("exige contraseña segura y confirmación coincidente al aceptar", () => {
    const valido = {
      memberId: ID_VALIDO,
      password: "ClaveSegura123",
      confirmacionPassword: "ClaveSegura123",
    };
    expect(esquemaAceptarInvitacion.safeParse(valido).success).toBe(true);

    const distinta = esquemaAceptarInvitacion.safeParse({
      ...valido,
      confirmacionPassword: "OtraClave123",
    });
    expect(distinta.success).toBe(false);
    if (!distinta.success) {
      expect(distinta.error.flatten().fieldErrors.confirmacionPassword).toEqual(
        ["Las contraseñas no coinciden."],
      );
    }

    for (const password of [
      "Corta1",
      "sinNumeros",
      "12345678",
      "N".repeat(73) + "1",
      "",
    ]) {
      expect(
        esquemaAceptarInvitacion.safeParse({
          ...valido,
          password,
          confirmacionPassword: password,
        }).success,
        `contraseña inválida: ${password}`,
      ).toBe(false);
    }

    expect(
      esquemaAceptarInvitacion.safeParse({
        ...valido,
        memberId: "no-uuid",
      }).success,
    ).toBe(false);
  });
});
