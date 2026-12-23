import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("página pública de reservas", () => {
  test("reserva una cita de principio a fin, muestra confirmación y descarga el .ics a 360 px", async ({
    page,
  }) => {
    const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
    const email = `e2e-publico-${runId}-${sufijo}@turnoya.co`;
    correosCreados.push(email);
    const userId = await crearUsuarioE2E({
      email,
      password: "ClaveSegura123",
      nombre: "Dueño Público",
      confirmado: true,
    });
    const nombreNegocio = `Estudio Público ${sufijo}`;
    const slug = `estudio-publico-${sufijo}`;
    const nombreServicio = "Corte público E2E";
    const nombreProfesional = "Ana Pública";
    const { serviceId } = await sembrarNegocioReservableE2E({
      userId,
      nombreNegocio,
      slug,
      nombreProfesional,
      nombreServicio,
      duracionMin: 30,
    });

    // La página pública se abre sin sesión.
    const respuestaPagina = await page.goto(`/${slug}`);
    expect(respuestaPagina?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: nombreNegocio, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: nombreServicio }),
    ).toBeVisible();

    // Inicia el wizard sin servicio preseleccionado.
    await page.getByRole("link", { name: "Reservar cita" }).click();
    await expect(page).toHaveURL(new RegExp(`/${slug}/reservar$`));
    await expect(
      page.getByRole("heading", { name: "¿Qué servicio quieres?" }),
    ).toBeVisible();

    // Paso 1: servicio.
    await page
      .getByRole("button", { name: new RegExp(nombreServicio) })
      .click();
    await expect(
      page.getByRole("heading", { name: "¿Con quién quieres tu cita?" }),
    ).toBeVisible();

    // Paso 2: profesional («Cualquiera»).
    await page.getByRole("button", { name: /Cualquiera/ }).click();
    await expect(
      page.getByRole("heading", { name: "Elige un día" }),
    ).toBeVisible();

    // Paso 3: día (espera la disponibilidad real de la API).
    const opcionDia = page
      .getByRole("button", { name: /horas? libres?/ })
      .first();
    await expect(opcionDia).toBeVisible({ timeout: 15_000 });
    await opcionDia.click();
    await expect(
      page.getByRole("heading", { name: "Elige una hora" }),
    ).toBeVisible();

    // Paso 4: hora.
    const opcionHora = page
      .getByRole("button", { name: /^\d{2}:\d{2} con / })
      .first();
    await expect(opcionHora).toBeVisible();
    await opcionHora.click();

    // Paso 5: resumen y datos del cliente.
    await expect(
      page.getByRole("heading", { name: "Resumen de tu cita" }),
    ).toBeVisible();
    await expect(page.getByText(nombreServicio).first()).toBeVisible();
    await expect(page.getByText(nombreProfesional).first()).toBeVisible();

    const nombreCliente = "Cliente E2E Secreto";
    const telefonoVisible = "300 123 4567";
    const correoCliente = `cliente-${sufijo}@ejemplo.test`;

    const botonConfirmar = page.getByRole("button", {
      name: "Confirmar cita",
    });
    await expect(botonConfirmar).toBeVisible();

    // La autorización de datos es obligatoria y se valida en el cliente.
    await page.getByLabel("Nombre completo").fill(nombreCliente);
    await page.getByLabel("Teléfono celular").fill(telefonoVisible);
    await page.getByLabel("Correo electrónico (opcional)").fill(correoCliente);
    await botonConfirmar.click();
    await expect(
      page.getByText(/Debes autorizar el uso de tus datos/),
    ).toBeVisible();

    await page
      .getByLabel(/Autorizo el tratamiento de mis datos personales/)
      .check();

    const sinScrollHorizontal = async () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth + 1 &&
          window.innerWidth === 360,
      );
    expect(await sinScrollHorizontal()).toBe(true);

    await botonConfirmar.click();

    // Redirige a la página de confirmación con token opaco.
    await expect(page).toHaveURL(
      new RegExp(`/${slug}/confirmacion/[0-9a-f]{64}$`),
      { timeout: 15_000 },
    );
    const urlConfirmacion = new URL(page.url());
    const token = urlConfirmacion.pathname.split("/").pop() ?? "";
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    await expect(
      page.getByRole("heading", { name: "Tu cita está confirmada" }),
    ).toBeVisible();
    await expect(page.getByText(nombreNegocio).first()).toBeVisible();
    await expect(page.getByText(nombreServicio).first()).toBeVisible();
    await expect(page.getByText(nombreProfesional).first()).toBeVisible();
    await expect(page.getByText("Confirmada").first()).toBeVisible();

    // La confirmación no muestra datos personales del cliente.
    const contenidoConfirmacion = await page.locator("body").innerText();
    expect(contenidoConfirmacion).not.toContain(nombreCliente);
    expect(contenidoConfirmacion).not.toContain("3001234567");
    expect(contenidoConfirmacion).not.toContain(correoCliente);

    expect(await sinScrollHorizontal()).toBe(true);

    // Descarga el archivo .ics con cabeceras y contenido correctos.
    const enlaceCalendario = page.getByRole("link", {
      name: "Agregar al calendario (.ics)",
    });
    await expect(enlaceCalendario).toBeVisible();
    expect(await enlaceCalendario.getAttribute("href")).toBe(
      `/api/citas/${token}/calendario`,
    );
    const respuestaCalendario = await page.request.get(
      `/api/citas/${token}/calendario`,
    );
    expect(respuestaCalendario.status()).toBe(200);
    expect(respuestaCalendario.headers()["content-type"]).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(respuestaCalendario.headers()["content-disposition"]).toMatch(
      /^attachment; filename="cita-.+\.ics"$/,
    );
    expect(respuestaCalendario.headers()["cache-control"]).toBe("no-store");
    const contenidoIcs = await respuestaCalendario.text();
    expect(contenidoIcs).toContain("BEGIN:VCALENDAR\r\n");
    expect(contenidoIcs).toContain("BEGIN:VEVENT\r\n");
    expect(contenidoIcs).toContain("DTSTART:");
    expect(contenidoIcs).toContain("DTEND:");
    expect(contenidoIcs).toContain("STATUS:CONFIRMED");
    expect(contenidoIcs).toContain(nombreServicio);
    expect(contenidoIcs).toContain(nombreNegocio);
    expect(contenidoIcs).not.toContain(token);
    expect(contenidoIcs).not.toContain(nombreCliente);
    expect(contenidoIcs).not.toContain("3001234567");
    expect(contenidoIcs).not.toContain(correoCliente);

    // El token de otro negocio o inválido no abre la confirmación.
    const tokenInvalido = await page.goto(`/${slug}/confirmacion/123`);
    expect(tokenInvalido?.status()).toBe(404);
    const calendarioInvalido = await page.request.get(
      "/api/citas/invalido/calendario",
    );
    expect(calendarioInvalido.status()).toBe(404);

    // La respuesta pública de disponibilidad no trae PII de clientes.
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const hasta = new Date(ahora.getTime() + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const respuestaApi = await page.request.get(
      `/api/publico/${slug}/disponibilidad?servicioId=${serviceId}&desde=${desde}&hasta=${hasta}`,
    );
    expect(respuestaApi.status()).toBe(200);
    const cuerpo = await respuestaApi.text();
    expect(cuerpo).not.toContain("Cliente Secreto E2E");
    expect(cuerpo).not.toContain("+573009998877");
    expect(cuerpo).not.toContain(nombreCliente);
    expect(cuerpo).not.toContain("3001234567");
    expect(cuerpo).not.toContain("telefono");
    expect(cuerpo).not.toContain("correo");
    expect(cuerpo).not.toContain("customer");

    // Slug reservado e inexistente devuelven 404.
    const reservado = await page.goto("/panel");
    expect(reservado?.status()).toBe(404);
    const inexistente = await page.goto(`/no-existe-${sufijo}`);
    expect(inexistente?.status()).toBe(404);
  });
});
