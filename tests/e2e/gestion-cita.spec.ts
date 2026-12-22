import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test("el cliente cambia la hora y luego cancela; el dueño ve ambos avisos", async ({
  page,
}) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const email = `e2e-gestion-${sufijo}@turnoya.co`;
  const password = "ClaveSegura123";
  correosCreados.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password,
    nombre: "Dueña Gestión",
    confirmado: true,
  });
  const slug = `gestion-e2e-${sufijo}`;
  const { serviceId } = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Gestión ${sufijo}`,
    slug,
    nombreProfesional: "Ana Gestión",
    nombreServicio: "Corte E2E",
  });

  const manana = new Date(Date.now() + 86_400_000 - 5 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  const reserva = await page.request.post(`/api/publico/${slug}/reservas`, {
    data: {
      servicioId: serviceId,
      miembroId: null,
      inicio: `${manana}T14:00:00.000Z`,
      cliente: {
        nombre: "Cliente Enlace",
        telefono: "3001234567",
        correo: "",
        autorizaDatos: true,
        autorizaWhatsapp: false,
      },
      idempotencia: `e2e-${randomUUID()}`,
    },
  });
  expect(reserva.status()).toBe(201);
  const { tokenConfirmacion } = (await reserva.json()) as {
    tokenConfirmacion: string;
  };

  await page.goto(`/${slug}/confirmacion/${tokenConfirmacion}`);
  await page.getByRole("link", { name: "Cancelar o cambiar la hora" }).click();
  await expect(
    page.getByRole("heading", { name: "Tu cita", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("09:00 a 09:30").filter({ visible: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Cambiar la hora" }).click();
  await page
    .getByRole("listitem")
    .getByRole("button")
    .first()
    .click({ timeout: 15_000 });
  await page.getByRole("button", { name: "11:00", exact: true }).click();
  await page.getByRole("button", { name: "Cambiar mi cita" }).click();
  await expect(page.getByText(/Tu cita cambió de hora/)).toBeVisible();
  await expect(
    page.getByText("11:00 a 11:30").filter({ visible: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "Cancelar la cita" }).click();
  await page.getByRole("button", { name: "Sí, cancelar la cita" }).click();
  await expect(page.getByText(/Tu cita quedó cancelada/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Reservar otra cita" }),
  ).toBeVisible();

  await page.goto("/login");
  await page.getByLabel(/Correo/).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: /Iniciar sesión|Entrar/ }).click();
  await expect(page).toHaveURL(/\/agenda/, { timeout: 20_000 });
  const novedades = page.getByRole("region", {
    name: "Cambios de tus clientes",
  });
  await expect(novedades.getByText(/Cliente Enlace canceló/)).toBeVisible();
  await expect(novedades.getByText(/Cliente Enlace movió/)).toBeVisible();
  await novedades.getByRole("button", { name: "Marcar como vistos" }).click();
  await expect(novedades).toHaveCount(0);
});
