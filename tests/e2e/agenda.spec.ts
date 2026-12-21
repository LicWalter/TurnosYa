import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import {
  cerrarConexionE2E,
  crearMiembroStaffE2E,
  crearUsuarioE2E,
  insertarCitaE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const PASSWORD = "ClaveSegura123";
const correosCreados: string[] = [];

function sufijoUnico(): string {
  return randomUUID().replaceAll("-", "").slice(0, 8);
}

function telefonoUnico(): string {
  const digitos = randomUUID().replaceAll("-", "").replace(/\D/g, "");
  return `3${digitos}0000000`.slice(0, 10);
}

function hoyLocalBogota(): string {
  return new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
}

function sumarDias(fechaLocal: string, dias: number): string {
  const fecha = new Date(`${fechaLocal}T12:00:00.000Z`);
  return new Date(fecha.getTime() + dias * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function fechaLocalAUtcIso(fechaLocal: string, horaLocal: string): string {
  return new Date(`${fechaLocal}T${horaLocal}:00-05:00`).toISOString();
}

function etiquetaDia(fechaLocal: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${fechaLocal}T12:00:00.000Z`));
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function crearContexto(
  browser: Browser,
  opciones?: { reducedMotion?: "reduce" | "no-preference" },
): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL;
  return browser.newContext({
    baseURL,
    viewport: { width: 360, height: 800 },
    locale: "es-CO",
    ...(opciones?.reducedMotion
      ? { reducedMotion: opciones.reducedMotion }
      : {}),
  });
}

async function iniciarSesion(page: Page, email: string): Promise<void> {
  await page.goto("/login?next=/agenda");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  // Comprobar la ruta real: `/login?next=/agenda` también termina en
  // "/agenda" y no debe confundirse con una sesión iniciada.
  await expect(page).toHaveURL((url) => url.pathname === "/agenda", {
    timeout: 20_000,
  });
}

function tarjetaPorTexto(page: Page, texto: string) {
  return page
    .locator('[data-testid^="cita-"]')
    .filter({ hasText: texto })
    .first();
}

function esAccionDeServidor(route: Route): boolean {
  const request = route.request();
  return (
    request.method() === "POST" && Boolean(request.headers()["next-action"])
  );
}

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("agenda en tiempo real", () => {
  test("una reserva pública aparece sin recargar, se atiende de forma optimista y persiste", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const sufijo = sufijoUnico();
    const email = `e2e-agenda-${sufijo}@turnoya.co`;
    correosCreados.push(email);
    const userId = await crearUsuarioE2E({
      email,
      password: PASSWORD,
      nombre: "Dueña Agenda",
      confirmado: true,
    });
    const nombreNegocio = `Negocio Agenda ${sufijo}`;
    const slug = `negocio-agenda-${sufijo}`;
    const nombreServicio = `Servicio Agenda ${sufijo}`;
    const { serviceId } = await sembrarNegocioReservableE2E({
      userId,
      nombreNegocio,
      slug,
      nombreProfesional: "Ana Agenda",
      nombreServicio,
      duracionMin: 30,
    });

    // Se elige el primer día con huecos reales para que la agenda del dueño y
    // el wizard trabajen sobre la misma fecha local de Bogotá.
    const hoy = hoyLocalBogota();
    const hasta = sumarDias(hoy, 14);
    const respuestaDisponibilidad = await fetch(
      `${test.info().project.use.baseURL}/api/publico/${slug}/disponibilidad?servicioId=${serviceId}&desde=${hoy}&hasta=${hasta}`,
    );
    expect(respuestaDisponibilidad.status).toBe(200);
    const disponibilidad = (await respuestaDisponibilidad.json()) as {
      dias?: Array<{ fecha: string; huecos: unknown[] }>;
    };
    const diaElegido = disponibilidad.dias?.find(
      (dia) => dia.huecos.length > 0,
    );
    expect(diaElegido, "Debe existir al menos un día con huecos").toBeDefined();
    const fecha = diaElegido?.fecha ?? hoy;

    const contextoDueno = await crearContexto(browser);
    const contextoPublico = await crearContexto(browser);
    try {
      const pageDueno = await contextoDueno.newPage();
      await iniciarSesion(pageDueno, email);
      await pageDueno.goto(`/agenda?fecha=${fecha}&vista=dia`);
      await expect(pageDueno.getByTestId("fecha-actual")).toBeVisible();
      await expect(pageDueno.getByTestId("agenda-encabezado")).toHaveAttribute(
        "data-motion",
        "completa",
      );
      await expect(pageDueno.getByTestId("realtime-estado")).toHaveAttribute(
        "data-estado",
        "en_vivo",
        { timeout: 15_000 },
      );
      await expect(pageDueno.getByTestId(`sin-citas-${fecha}`)).toBeVisible();
      expect(
        await pageDueno.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);

      let navegacionesDueno = 0;
      pageDueno.on("framenavigated", (frame) => {
        if (frame === pageDueno.mainFrame()) {
          navegacionesDueno += 1;
        }
      });

      // --- Reserva pública en otro navegador ---
      const pagePublico = await contextoPublico.newPage();
      const nombreCliente = `Cliente Agenda ${sufijo}`;
      const telefono = telefonoUnico();
      await pagePublico.goto(`/${slug}`);
      await pagePublico.getByRole("link", { name: "Reservar cita" }).click();
      await pagePublico
        .getByRole("button", { name: new RegExp(escaparRegex(nombreServicio)) })
        .click();
      await pagePublico.getByRole("button", { name: /Cualquiera/ }).click();
      await expect(
        pagePublico.getByRole("heading", { name: "Elige un día" }),
      ).toBeVisible();

      const botonDia = pagePublico
        .getByRole("button", {
          name: new RegExp(escaparRegex(etiquetaDia(fecha))),
        })
        .first();
      await expect(botonDia).toBeVisible({ timeout: 15_000 });
      await botonDia.click();
      await expect(
        pagePublico.getByRole("heading", { name: "Elige una hora" }),
      ).toBeVisible();
      const botonHora = pagePublico
        .getByRole("button", { name: /^\d{2}:\d{2} con / })
        .first();
      await expect(botonHora).toBeVisible();
      await botonHora.click();
      await expect(
        pagePublico.getByRole("heading", { name: "Resumen de tu cita" }),
      ).toBeVisible();
      await pagePublico.getByLabel("Nombre completo").fill(nombreCliente);
      await pagePublico.getByLabel("Teléfono celular").fill(telefono);
      await pagePublico
        .getByLabel(/Autorizo el tratamiento de mis datos personales/)
        .check();
      await pagePublico.getByRole("button", { name: "Confirmar cita" }).click();
      await expect(pagePublico).toHaveURL(
        new RegExp(`/${slug}/confirmacion/[0-9a-f]{64}$`),
        { timeout: 15_000 },
      );

      // La agenda abierta del dueño muestra la cita nueva sin recargar.
      const tarjetaNueva = tarjetaPorTexto(pageDueno, nombreCliente);
      await expect(tarjetaNueva).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaNueva).toContainText(nombreServicio);
      await expect(tarjetaNueva).toHaveAttribute("data-estado", "confirmada");
      await expect(
        tarjetaNueva.locator('[data-testid^="estado-cita-"]'),
      ).toHaveText("Confirmada");
      expect(navegacionesDueno).toBe(0);

      // --- Actualización optimista de estado con el servidor retenido ---
      let liberarAccion: (() => void) | undefined;
      const bloqueoAccion = new Promise<void>((resolver) => {
        liberarAccion = resolver;
      });
      let marcarAccionIniciada: (() => void) | undefined;
      const accionIniciada = new Promise<void>((resolver) => {
        marcarAccionIniciada = resolver;
      });
      let marcarAccionTerminada: (() => void) | undefined;
      const accionTerminada = new Promise<void>((resolver) => {
        marcarAccionTerminada = resolver;
      });

      const manejadorExito = async (route: Route) => {
        if (!esAccionDeServidor(route)) {
          await route.continue();
          return;
        }
        marcarAccionIniciada?.();
        await bloqueoAccion;
        try {
          await route.continue();
        } finally {
          marcarAccionTerminada?.();
        }
      };
      await pageDueno.route("**/agenda**", manejadorExito);
      try {
        await tarjetaNueva.locator('[data-testid^="marcar-atendida-"]').click();
        await expect(tarjetaNueva).toHaveAttribute("data-estado", "atendida");
        await expect(
          accionIniciada.then(() => "iniciada"),
          "La acción del servidor debía quedar en curso",
        ).resolves.toBe("iniciada");
        await expect(
          tarjetaNueva.locator('[data-testid^="marcar-atendida-"]'),
        ).toHaveCount(0);
        await expect(
          tarjetaNueva.locator('[data-testid^="estado-cita-"]'),
        ).toHaveText("Atendida");
        // La UI ya cambió antes de que el servidor responda.
        expect(navegacionesDueno).toBe(0);
      } finally {
        liberarAccion?.();
      }
      await accionTerminada;
      await pageDueno.unroute("**/agenda**", manejadorExito);

      // Al recargar, el estado persistió en la base.
      await pageDueno.reload();
      const tarjetaPersistida = tarjetaPorTexto(pageDueno, nombreCliente);
      await expect(tarjetaPersistida).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaPersistida).toHaveAttribute(
        "data-estado",
        "atendida",
      );
      await expect(
        tarjetaPersistida.locator('[data-testid^="estado-cita-"]'),
      ).toHaveText("Atendida");
      await expect(tarjetaPersistida).toContainText("Precio final:");
    } finally {
      await contextoDueno.close();
      await contextoPublico.close();
    }
  });

  test("revierte la UI si falla el servidor y rechaza una transición inválida", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const sufijo = sufijoUnico();
    const email = `e2e-agenda-errores-${sufijo}@turnoya.co`;
    correosCreados.push(email);
    const userId = await crearUsuarioE2E({
      email,
      password: PASSWORD,
      nombre: "Dueño Errores",
      confirmado: true,
    });
    const nombreNegocio = `Negocio Errores ${sufijo}`;
    const slug = `negocio-errores-${sufijo}`;
    const { businessId, serviceId, memberId } =
      await sembrarNegocioReservableE2E({
        userId,
        nombreNegocio,
        slug,
        nombreProfesional: "Pedro Errores",
        nombreServicio: `Servicio Errores ${sufijo}`,
      });
    const fecha = "2031-07-15";
    const nombreRevertir = `Cliente Revertir ${sufijo}`;
    const nombreInvalida = `Cliente Inválida ${sufijo}`;
    await insertarCitaE2E({
      businessId,
      memberId,
      serviceId,
      clienteNombre: nombreRevertir,
      clienteTelefono: `+57${telefonoUnico()}`,
      servicioNombre: `Corte Revertir ${sufijo}`,
      inicio: fechaLocalAUtcIso(fecha, "16:00"),
      fin: fechaLocalAUtcIso(fecha, "16:30"),
    });
    await insertarCitaE2E({
      businessId,
      memberId,
      serviceId,
      clienteNombre: nombreInvalida,
      clienteTelefono: `+57${telefonoUnico()}`,
      servicioNombre: `Corte Inválido ${sufijo}`,
      inicio: fechaLocalAUtcIso(fecha, "17:00"),
      fin: fechaLocalAUtcIso(fecha, "17:30"),
    });

    const contextoA = await crearContexto(browser);
    const contextoB = await crearContexto(browser);
    try {
      const pageA = await contextoA.newPage();
      const pageB = await contextoB.newPage();

      // La página A no recibe Realtime: simula una pestaña con datos
      // desactualizados para probar el rechazo de una transición inválida.
      await pageA.routeWebSocket(/realtime/, (ws) => {
        ws.close();
      });

      await iniciarSesion(pageA, email);
      await iniciarSesion(pageB, email);
      await pageA.goto(`/agenda?fecha=${fecha}&vista=dia`);
      await pageB.goto(`/agenda?fecha=${fecha}&vista=dia`);

      const tarjetaRevertirA = tarjetaPorTexto(pageA, nombreRevertir);
      await expect(tarjetaRevertirA).toBeVisible({ timeout: 15_000 });
      const tarjetaInvalidaA = tarjetaPorTexto(pageA, nombreInvalida);
      await expect(tarjetaInvalidaA).toBeVisible();

      // --- Falla el servidor: la UI optimista debe revertir ---
      let liberarFallo: (() => void) | undefined;
      const bloqueoFallo = new Promise<void>((resolver) => {
        liberarFallo = resolver;
      });
      let marcarFalloIniciado: (() => void) | undefined;
      const falloIniciado = new Promise<void>((resolver) => {
        marcarFalloIniciado = resolver;
      });
      const manejadorFallo = async (route: Route) => {
        if (!esAccionDeServidor(route)) {
          await route.continue();
          return;
        }
        marcarFalloIniciado?.();
        await bloqueoFallo;
        await route.abort("failed");
      };
      await pageA.route("**/agenda**", manejadorFallo);
      try {
        await tarjetaRevertirA
          .locator('[data-testid^="marcar-atendida-"]')
          .click();
        await expect(tarjetaRevertirA).toHaveAttribute(
          "data-estado",
          "atendida",
        );
        await expect(
          falloIniciado.then(() => "iniciado"),
          "La acción del servidor debía quedar en curso",
        ).resolves.toBe("iniciado");
        await expect(
          tarjetaRevertirA.locator('[data-testid^="estado-cita-"]'),
        ).toHaveText("Atendida");
      } finally {
        liberarFallo?.();
      }
      await expect(tarjetaRevertirA).toHaveAttribute(
        "data-estado",
        "confirmada",
        { timeout: 15_000 },
      );
      await expect(
        tarjetaRevertirA.locator('[data-testid^="estado-cita-"]'),
      ).toHaveText("Confirmada");
      await expect(pageA.getByTestId("alerta-error-agenda")).toBeVisible();
      await expect(pageA.getByTestId("alerta-error-agenda")).toContainText(
        "No pudimos guardar el cambio",
      );
      await pageA.unroute("**/agenda**", manejadorFallo);

      // La base sigue con la cita confirmada.
      await pageA.reload();
      const tarjetaRevertirRecargada = tarjetaPorTexto(pageA, nombreRevertir);
      await expect(tarjetaRevertirRecargada).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaRevertirRecargada).toHaveAttribute(
        "data-estado",
        "confirmada",
      );

      // --- Transición inválida rechazada en el servidor ---
      const tarjetaInvalidaB = tarjetaPorTexto(pageB, nombreInvalida);
      await expect(tarjetaInvalidaB).toBeVisible({ timeout: 15_000 });
      await tarjetaInvalidaB.locator('[data-testid^="ver-detalle-"]').click();
      const dialogo = pageB.getByRole("dialog");
      await expect(dialogo).toBeVisible();
      await Promise.all([
        pageB.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            Boolean(response.request().headers()["next-action"]),
        ),
        dialogo.getByTestId("marcar-no-asistio").click(),
      ]);
      await expect(dialogo.getByTestId("estado-detalle")).toHaveText(
        "No asistió",
      );

      // La pestaña A sigue mostrando el estado viejo (Realtime bloqueado).
      await expect(tarjetaInvalidaA).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaInvalidaA).toHaveAttribute(
        "data-estado",
        "confirmada",
      );
      await Promise.all([
        pageA.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            Boolean(response.request().headers()["next-action"]),
        ),
        tarjetaInvalidaA.locator('[data-testid^="marcar-atendida-"]').click(),
      ]);

      await expect(pageA.getByTestId("alerta-error-agenda")).toBeVisible({
        timeout: 15_000,
      });
      await expect(pageA.getByTestId("alerta-error-agenda")).toContainText(
        "ya fue cerrada",
      );
      await expect(tarjetaInvalidaA).toHaveAttribute(
        "data-estado",
        "no_asistio",
        { timeout: 15_000 },
      );
      await expect(
        tarjetaInvalidaA.locator('[data-testid^="estado-cita-"]'),
      ).toHaveText("No asistió");

      // El estado real quedó persistido como no_asistio, no como atendida.
      await pageA.reload();
      const tarjetaFinal = tarjetaPorTexto(pageA, nombreInvalida);
      await expect(tarjetaFinal).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaFinal).toHaveAttribute("data-estado", "no_asistio");
    } finally {
      await contextoA.close();
      await contextoB.close();
    }
  });

  test("el staff solo ve sus citas, no recibe datos del cliente y respeta reduced motion", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const sufijo = sufijoUnico();
    const emailDueno = `e2e-agenda-dueno-${sufijo}@turnoya.co`;
    const emailStaff = `e2e-agenda-staff-${sufijo}@turnoya.co`;
    correosCreados.push(emailDueno, emailStaff);
    const userIdDueno = await crearUsuarioE2E({
      email: emailDueno,
      password: PASSWORD,
      nombre: "Dueño Staff",
      confirmado: true,
    });
    const userIdStaff = await crearUsuarioE2E({
      email: emailStaff,
      password: PASSWORD,
      nombre: "Staff Agenda",
      confirmado: true,
    });
    const nombreNegocio = `Negocio Staff ${sufijo}`;
    const slug = `negocio-staff-${sufijo}`;
    const { businessId, serviceId, memberId } =
      await sembrarNegocioReservableE2E({
        userId: userIdDueno,
        nombreNegocio,
        slug,
        nombreProfesional: "Dueño Profesional",
        nombreServicio: `Servicio Base ${sufijo}`,
      });
    const { memberId: staffMemberId } = await crearMiembroStaffE2E({
      businessId,
      userId: userIdStaff,
      nombre: "Staff Profesional",
    });

    const fecha = "2031-08-20";
    const clienteDueno = `Cliente Dueño ${sufijo}`;
    const clienteStaff = `Cliente Staff ${sufijo}`;
    const servicioDueno = `Servicio Dueño ${sufijo}`;
    const servicioStaff = `Servicio Staff ${sufijo}`;
    await insertarCitaE2E({
      businessId,
      memberId,
      serviceId,
      clienteNombre: clienteDueno,
      clienteTelefono: `+57${telefonoUnico()}`,
      servicioNombre: servicioDueno,
      inicio: fechaLocalAUtcIso(fecha, "10:00"),
      fin: fechaLocalAUtcIso(fecha, "10:30"),
    });
    const { citaId: citaStaffId } = await insertarCitaE2E({
      businessId,
      memberId: staffMemberId,
      serviceId,
      clienteNombre: clienteStaff,
      clienteTelefono: `+57${telefonoUnico()}`,
      servicioNombre: servicioStaff,
      inicio: fechaLocalAUtcIso(fecha, "11:00"),
      fin: fechaLocalAUtcIso(fecha, "11:30"),
    });

    const contextoStaff = await crearContexto(browser, {
      reducedMotion: "reduce",
    });
    try {
      const pageStaff = await contextoStaff.newPage();
      await iniciarSesion(pageStaff, emailStaff);
      await pageStaff.goto(`/agenda?fecha=${fecha}&vista=dia`);

      await expect(pageStaff.getByTestId("nombre-negocio")).toHaveText(
        nombreNegocio,
      );
      await expect(pageStaff.getByTestId("slug-negocio")).toHaveText(
        `/${slug}`,
      );
      await expect(
        pageStaff.getByRole("heading", { name: "Agenda" }),
      ).toBeVisible();

      const tarjetaPropia = tarjetaPorTexto(pageStaff, servicioStaff);
      await expect(tarjetaPropia).toBeVisible({ timeout: 15_000 });
      await expect(tarjetaPropia).toHaveAttribute("data-estado", "confirmada");
      // No ve la cita del dueño ni datos de clientes.
      await expect(tarjetaPorTexto(pageStaff, servicioDueno)).toHaveCount(0);
      await expect(tarjetaPorTexto(pageStaff, clienteStaff)).toHaveCount(0);
      await expect(pageStaff.getByText(clienteDueno)).toHaveCount(0);
      await expect(pageStaff.getByText(clienteStaff)).toHaveCount(0);
      await expect(pageStaff.locator('[data-testid^="cita-"]')).toHaveCount(1);

      // La API del panel también filtra por RLS y no devuelve PII al staff.
      const respuestaApi = await pageStaff.request.get(
        `/api/agenda/citas?fecha=${fecha}&vista=dia`,
      );
      expect(respuestaApi.status()).toBe(200);
      const textoApi = await respuestaApi.text();
      const cuerpoApi = JSON.parse(textoApi) as {
        citas: Array<{
          id: string;
          clienteNombre: string | null;
          clienteTelefono: string | null;
        }>;
      };
      expect(cuerpoApi.citas).toHaveLength(1);
      expect(cuerpoApi.citas[0]?.id).toBe(citaStaffId);
      expect(cuerpoApi.citas[0]?.clienteNombre).toBeNull();
      expect(cuerpoApi.citas[0]?.clienteTelefono).toBeNull();
      expect(textoApi).not.toContain(clienteDueno);
      expect(textoApi).not.toContain(clienteStaff);
      expect(textoApi).not.toContain(servicioDueno);

      // prefers-reduced-motion: sin animaciones y con las marcas de motion.
      await expect(pageStaff.getByTestId("agenda-encabezado")).toHaveAttribute(
        "data-motion",
        "reducida",
      );
      await expect(
        pageStaff.locator('[data-testid^="item-cita-"]').first(),
      ).toHaveAttribute("data-motion", "reducida");
      expect(
        await pageStaff.evaluate(
          () =>
            document
              .getAnimations()
              .filter((animacion) => animacion.playState === "running").length,
        ),
      ).toBe(0);

      // El staff puede atender su propia cita y el cambio persiste.
      let respuestaAccion: number | undefined;
      await Promise.all([
        pageStaff.waitForResponse((response) => {
          if (
            response.request().method() === "POST" &&
            Boolean(response.request().headers()["next-action"])
          ) {
            respuestaAccion = response.status();
            return true;
          }
          return false;
        }),
        tarjetaPropia.locator('[data-testid^="marcar-atendida-"]').click(),
      ]);
      expect(respuestaAccion).toBe(200);
      await expect(tarjetaPropia).toHaveAttribute("data-estado", "atendida", {
        timeout: 15_000,
      });

      const respuestaFinal = await pageStaff.request.get(
        `/api/agenda/citas?fecha=${fecha}&vista=dia`,
      );
      const cuerpoFinal = (await respuestaFinal.json()) as {
        citas: Array<{ id: string; estado: string }>;
      };
      expect(cuerpoFinal.citas).toEqual([
        expect.objectContaining({ id: citaStaffId, estado: "atendida" }),
      ]);
    } finally {
      await contextoStaff.close();
    }
  });
});
