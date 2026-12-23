import { afterEach, describe, expect, it, vi } from "vitest";
import {
  construirCorreoDueno,
  type NotificacionReclamada,
} from "@/features/notificaciones/procesar";
import { construirEnlaceGestion } from "@/features/reservas/enlace";
import { esquemaAccionGestion } from "@/features/reservas/gestion";
import { construirClaveLimite } from "@/features/reservas/rate-limit";

const TOKEN = "ab".repeat(32);
const AVISO: NotificacionReclamada = {
  id: "11111111-1111-4111-8111-111111111111",
  tipo: "reprogramada",
  intentos: 1,
  inicio: new Date("2030-04-02T15:00:00.000Z"),
  inicio_anterior: new Date("2030-04-01T15:00:00.000Z"),
  negocio_nombre: "Estudio Bella",
  dueno_correo: " Duena@Ejemplo.TEST ",
  cliente_nombre: "Ana",
  servicio_nombre: "Corte",
  profesional_nombre: "Laura",
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("enlace de gestión", () => {
  it("usa APP_URL y se omite si no es una URL http(s)", () => {
    vi.stubEnv("APP_URL", "https://turnoya.test/");
    expect(construirEnlaceGestion("mi-negocio", TOKEN)).toBe(
      `https://turnoya.test/mi-negocio/cita/${TOKEN}`,
    );
    for (const valor of ["", "no-es-url", "javascript:alert(1)"]) {
      vi.stubEnv("APP_URL", valor);
      expect(construirEnlaceGestion("mi-negocio", TOKEN)).toBeNull();
    }
  });
});

describe("acciones del enlace", () => {
  it("exige una acción conocida y una hora con zona explícita", () => {
    const valida = (valor: unknown) =>
      esquemaAccionGestion.safeParse(valor).success;
    expect(valida({ accion: "cancelar", token: TOKEN })).toBe(true);
    const mover = { accion: "reprogramar", token: TOKEN };
    expect(valida({ ...mover, inicio: "2030-04-01T15:00:00.000Z" })).toBe(true);
    expect(valida({ ...mover, inicio: "2030-04-01T15:00:00" })).toBe(false);
    expect(valida(mover)).toBe(false);
    expect(valida({ accion: "borrar", token: TOKEN })).toBe(false);
  });

  it("separa el límite de intentos del de las reservas", () => {
    expect(construirClaveLimite("a", "1.1.1.1", "gestion")).not.toBe(
      construirClaveLimite("a", "1.1.1.1"),
    );
  });
});

describe("correo al dueño", () => {
  it("muestra la hora anterior y la nueva en hora de Colombia", () => {
    const correo = construirCorreoDueno(AVISO);
    expect(correo?.para).toBe("duena@ejemplo.test");
    expect(correo?.texto).toContain("Antes: 01/04/2030, 10:00");
    expect(correo?.texto).toContain("Ahora: 02/04/2030, 10:00");
  });

  it("no se construye sin correo del dueño", () => {
    expect(construirCorreoDueno({ ...AVISO, dueno_correo: null })).toBeNull();
  });
});
