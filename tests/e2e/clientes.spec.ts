import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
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

function formatearTelefonoVisible(telefono: string): string {
  return `${telefono.slice(0, 3)} ${telefono.slice(3, 6)} ${telefono.slice(6)}`;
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

async function crearContexto(browser: Browser): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL;
  return browser.newContext({
    baseURL,
    viewport: { width: 360, height: 800 },
    locale: "es-CO",
  });
}

async function iniciarSesion(page: Page, email: string): Promise<void> {
  await page.goto("/login?next=/agenda");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/agenda", {
    timeout: 20_000,
  });
}

async function sinScrollHorizontal(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      window.innerWidth === 360,
  );
}

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("clientes e historial", () => {
  test("una reserva pública crea el cliente y el dueño lo busca, ve el historial y guarda notas a 360 px", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const sufijo = sufijoUnico();
    const email = `e2e-clientes-${sufijo}@turnoya.co`;
    correosCreados.push(email);
    const userId = await crearUsuarioE2E({
      email,
      password: PASSWORD,
      nombre: "Dueña Clientes",
      confirmado: true,
    });
    const nombreNegocio = `Estudio Clientes ${sufijo}`;
    const slug = `estudio-clientes-${sufijo}`;
    const nombreServicio = `Corte Clientes ${sufijo}`;
    const nombreProfesional = "Ana Clientes";
    const { serviceId } = await sembrarNegocioReservableE2E({
      userId,
      nombreNegocio,
      slug,
      nombreProfesional,
      nombreServicio,
      duracionMin: 30,
    });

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

    const nombreCliente = `Cliente Clientes ${sufijo}`;
    const telefonoCliente = telefonoUnico();
    const telefonoVisible = formatearTelefonoVisible(telefonoCliente);
    const correoCliente = `cliente-clientes-${sufijo}@ejemplo.test`;
    const notaCliente = "Prefiere cita por la tarde. Cliente de prueba E2E.";

    const contextoPublico = await crearContexto(browser);
    const contextoDueno = await crearContexto(browser);
    try {
      // Reserva pública real: crea el cliente con el teléfono normalizado.
      const pagePublico = await contextoPublico.newPage();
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
      await pagePublico.getByLabel("Teléfono celular").fill(telefonoCliente);
      await pagePublico
        .getByLabel("Correo electrónico (opcional)")
        .fill(correoCliente);
      await pagePublico
        .getByLabel(/Autorizo el tratamiento de mis datos personales/)
        .check();
      await pagePublico.getByRole("button", { name: "Confirmar cita" }).click();
      await expect(pagePublico).toHaveURL(
        new RegExp(`/${slug}/confirmacion/[0-9a-f]{64}$`),
        { timeout: 15_000 },
      );

      // El dueño inicia sesión y busca al cliente por nombre y por teléfono.
      const pageDueno = await contextoDueno.newPage();
      await iniciarSesion(pageDueno, email);
      const respuestaLista = await pageDueno.goto("/clientes");
      expect(respuestaLista?.status()).toBe(200);
      await expect(
        pageDueno.getByRole("heading", { name: "Clientes", level: 1 }),
      ).toBeVisible();
      expect(await sinScrollHorizontal(pageDueno)).toBe(true);

      await pageDueno.getByLabel("Nombre o teléfono").fill(nombreCliente);
      await pageDueno
        .getByRole("button", { name: "Buscar", exact: true })
        .click();
      await expect(pageDueno.getByTestId("resumen-clientes")).toContainText(
        "1 cliente encontrado",
      );
      const tarjetaCliente = pageDueno.getByTestId("cliente");
      await expect(tarjetaCliente).toHaveCount(1);
      await expect(tarjetaCliente).toContainText(nombreCliente);
      await expect(tarjetaCliente).toContainText(telefonoVisible);
      await expect(tarjetaCliente).toContainText(correoCliente);
      await expect(tarjetaCliente).toContainText("1 cita");

      await pageDueno.getByLabel("Nombre o teléfono").fill(telefonoVisible);
      await pageDueno
        .getByRole("button", { name: "Buscar", exact: true })
        .click();
      await expect(pageDueno.getByTestId("cliente")).toHaveCount(1);
      await expect(pageDueno.getByTestId("cliente")).toContainText(
        nombreCliente,
      );

      // Detalle: contacto, historial y notas privadas.
      await pageDueno
        .getByRole("link", { name: `Ver historial de ${nombreCliente}` })
        .click();
      await expect(pageDueno).toHaveURL(/\/clientes\/[0-9a-f-]{36}$/);
      const urlDetalle = pageDueno.url();
      await expect(pageDueno.getByTestId("detalle-cliente")).toBeVisible();
      await expect(pageDueno.getByTestId("cliente-nombre")).toHaveText(
        nombreCliente,
      );
      await expect(pageDueno.getByTestId("cliente-telefono")).toHaveText(
        `+57 ${telefonoVisible}`,
      );
      await expect(pageDueno.getByTestId("cliente-correo")).toHaveText(
        correoCliente,
      );
      expect(await sinScrollHorizontal(pageDueno)).toBe(true);

      await expect(pageDueno.getByTestId("historial-citas")).toBeVisible();
      const citaHistorial = pageDueno.getByTestId("historial-cita");
      await expect(citaHistorial).toHaveCount(1);
      await expect(citaHistorial).toHaveAttribute("data-estado", "confirmada");
      await expect(citaHistorial).toContainText(nombreServicio);
      await expect(citaHistorial).toContainText(nombreProfesional);
      await expect(citaHistorial).toContainText("Confirmada");
      await expect(citaHistorial).toContainText("50.000");

      const campoNotas = pageDueno.getByLabel("Notas del cliente");
      await campoNotas.fill(notaCliente);
      await pageDueno.getByRole("button", { name: "Guardar notas" }).click();
      await expect(pageDueno.getByText("Notas guardadas.")).toBeVisible();

      await pageDueno.reload();
      await expect(pageDueno.getByTestId("cliente-nombre")).toHaveText(
        nombreCliente,
      );
      await expect(pageDueno.getByLabel("Notas del cliente")).toHaveValue(
        notaCliente,
      );
      expect(await sinScrollHorizontal(pageDueno)).toBe(true);
      expect(new URL(pageDueno.url()).pathname).toBe(
        new URL(urlDetalle).pathname,
      );
    } finally {
      await contextoPublico.close();
      await contextoDueno.close();
    }
  });

  test("un staff y otro negocio no acceden a los clientes ni a su historial", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const sufijo = sufijoUnico();
    const emailDuenoA = `e2e-clientes-a-${sufijo}@turnoya.co`;
    const emailStaff = `e2e-clientes-staff-${sufijo}@turnoya.co`;
    const emailDuenoB = `e2e-clientes-b-${sufijo}@turnoya.co`;
    correosCreados.push(emailDuenoA, emailStaff, emailDuenoB);

    const userIdDuenoA = await crearUsuarioE2E({
      email: emailDuenoA,
      password: PASSWORD,
      nombre: "Dueño A Clientes",
      confirmado: true,
    });
    const userIdStaff = await crearUsuarioE2E({
      email: emailStaff,
      password: PASSWORD,
      nombre: "Staff Clientes",
      confirmado: true,
    });
    const userIdDuenoB = await crearUsuarioE2E({
      email: emailDuenoB,
      password: PASSWORD,
      nombre: "Dueño B Clientes",
      confirmado: true,
    });

    const {
      businessId: negocioA,
      serviceId: servicioA,
      memberId: miembroA,
    } = await sembrarNegocioReservableE2E({
      userId: userIdDuenoA,
      nombreNegocio: `Negocio A Clientes ${sufijo}`,
      slug: `negocio-a-clientes-${sufijo}`,
      nombreProfesional: "Profesional A",
      nombreServicio: `Servicio A ${sufijo}`,
    });
    await crearMiembroStaffE2E({
      businessId: negocioA,
      userId: userIdStaff,
      nombre: "Staff Clientes",
    });
    const {
      businessId: negocioB,
      serviceId: servicioB,
      memberId: miembroB,
    } = await sembrarNegocioReservableE2E({
      userId: userIdDuenoB,
      nombreNegocio: `Negocio B Clientes ${sufijo}`,
      slug: `negocio-b-clientes-${sufijo}`,
      nombreProfesional: "Profesional B",
      nombreServicio: `Servicio B ${sufijo}`,
    });

    const nombreClienteA = `Cliente Privado A ${sufijo}`;
    const telefonoClienteA = telefonoUnico();
    const { clienteId: clienteA } = await insertarCitaE2E({
      businessId: negocioA,
      memberId: miembroA,
      serviceId: servicioA,
      clienteNombre: nombreClienteA,
      clienteTelefono: `+57${telefonoClienteA}`,
      servicioNombre: `Servicio A ${sufijo}`,
      inicio: "2031-04-10T15:00:00Z",
      fin: "2031-04-10T15:30:00Z",
    });

    const nombreClienteB = `Cliente Visible B ${sufijo}`;
    const telefonoClienteB = telefonoUnico();
    await insertarCitaE2E({
      businessId: negocioB,
      memberId: miembroB,
      serviceId: servicioB,
      clienteNombre: nombreClienteB,
      clienteTelefono: `+57${telefonoClienteB}`,
      servicioNombre: `Servicio B ${sufijo}`,
      inicio: "2031-04-10T15:00:00Z",
      fin: "2031-04-10T15:30:00Z",
    });

    const contextoStaff = await crearContexto(browser);
    const contextoDuenoB = await crearContexto(browser);
    try {
      const pageStaff = await contextoStaff.newPage();
      await iniciarSesion(pageStaff, emailStaff);

      await pageStaff.goto("/clientes");
      await expect(pageStaff).toHaveURL((url) => url.pathname === "/agenda", {
        timeout: 15_000,
      });
      expect(await pageStaff.locator("body").innerText()).not.toContain(
        nombreClienteA,
      );

      await pageStaff.goto(`/clientes/${clienteA}`);
      await expect(pageStaff).toHaveURL((url) => url.pathname === "/agenda", {
        timeout: 15_000,
      });
      const textoStaff = await pageStaff.locator("body").innerText();
      expect(textoStaff).not.toContain(nombreClienteA);
      expect(textoStaff).not.toContain(telefonoClienteA);

      const pageDuenoB = await contextoDuenoB.newPage();
      await iniciarSesion(pageDuenoB, emailDuenoB);

      await pageDuenoB.goto(`/clientes/${clienteA}`);
      await expect(
        pageDuenoB.getByRole("heading", { name: "No encontramos esta página" }),
      ).toBeVisible();
      const textoDetalleAjeno = await pageDuenoB.locator("body").innerText();
      expect(textoDetalleAjeno).not.toContain(nombreClienteA);
      expect(textoDetalleAjeno).not.toContain(telefonoClienteA);

      const respuestaListaB = await pageDuenoB.goto("/clientes");
      expect(respuestaListaB?.status()).toBe(200);
      await expect(pageDuenoB.getByTestId("lista-clientes")).toContainText(
        nombreClienteB,
      );
      const tarjetasAjenas = pageDuenoB
        .getByTestId("cliente")
        .filter({ hasText: nombreClienteA });
      await expect(tarjetasAjenas).toHaveCount(0);
      const textoListaB = await pageDuenoB.locator("body").innerText();
      expect(textoListaB).not.toContain(nombreClienteA);
      expect(textoListaB).not.toContain(telefonoClienteA);
    } finally {
      await contextoStaff.close();
      await contextoDuenoB.close();
    }
  });
});
