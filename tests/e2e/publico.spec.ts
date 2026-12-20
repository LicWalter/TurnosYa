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
  test("recorre servicio, profesional, día, hora y resumen sin iniciar sesión a 360 px", async ({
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

    // Paso 5: resumen, aún sin crear la cita.
    await expect(
      page.getByRole("heading", { name: "Resumen de tu cita" }),
    ).toBeVisible();
    await expect(page.getByText(nombreServicio).first()).toBeVisible();
    await expect(page.getByText(nombreProfesional).first()).toBeVisible();
    await expect(
      page.getByText(/Aún no se ha creado ninguna reserva/),
    ).toBeVisible();

    // Sin scroll horizontal a 360 px en cada paso final.
    const sinScrollHorizontal = await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth + 1 &&
        window.innerWidth === 360,
    );
    expect(sinScrollHorizontal).toBe(true);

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
