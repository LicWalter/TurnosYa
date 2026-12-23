import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  fijarPlanE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test("el dueño elimina los datos de un cliente, cierra su negocio y lo conserva", async ({
  page,
}) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const email = `e2e-datos-${sufijo}@turnoya.co`;
  const password = "ClaveSegura123";
  correosCreados.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password,
    nombre: "Dueña Datos",
    confirmado: true,
  });
  const slug = `datos-e2e-${sufijo}`;
  const nombreNegocio = `Estudio Datos ${sufijo}`;
  const { businessId } = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio,
    slug,
    nombreProfesional: "Ana Datos",
    nombreServicio: "Corte E2E",
  });
  await fijarPlanE2E(businessId, "gratis");

  for (const ruta of ["/privacidad", "/terminos"]) {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  }

  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);

  await page.goto("/clientes");
  await page
    .getByRole("link", { name: "Ver historial de Cliente Secreto E2E" })
    .click();
  await page.getByRole("button", { name: "Eliminar datos" }).click();
  await page.getByRole("button", { name: "Sí, eliminar para siempre" }).click();
  await expect(
    page.getByText("Eliminaste los datos de este cliente"),
  ).toBeVisible();
  // Next conserva oculta la ruta anterior: se comprueba lo visible, también
  // al volver a la lista sin recargar.
  const nombreVisible = page
    .getByText("Cliente Secreto E2E")
    .filter({ visible: true });
  await expect(nombreVisible).toHaveCount(0);
  await page.getByRole("link", { name: "Volver a clientes" }).first().click();
  await expect(page).toHaveURL(/\/clientes$/);
  await expect(
    page.getByRole("heading", { name: "Aún no tienes clientes" }),
  ).toBeVisible();
  await expect(page.getByText("Cliente Secreto E2E")).toHaveCount(0);

  await page.goto("/ajustes");
  await page.getByRole("button", { name: "Eliminar mi negocio" }).click();
  await page.getByLabel(`Escribe ${slug} para confirmar`).fill("otro");
  await page.getByRole("button", { name: "Eliminar mi negocio" }).click();
  await expect(
    page.getByText(`Escribe ${slug} para confirmar.`, { exact: true }),
  ).toBeVisible();
  await page.getByLabel(`Escribe ${slug} para confirmar`).fill(slug);
  await page.getByRole("button", { name: "Eliminar mi negocio" }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(
    page.getByRole("heading", { name: `${nombreNegocio} está cerrado` }),
  ).toBeVisible();

  await page.goto("/agenda");
  await expect(page).toHaveURL(/\/cuenta$/);
  await page.goto(`/${slug}`);
  await expect(
    page.getByRole("heading", { name: "No encontramos esta página" }),
  ).toBeVisible();

  await page.goto("/cuenta");
  await page.getByRole("button", { name: "Conservar mi negocio" }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  await page.goto(`/${slug}`);
  await expect(
    page.getByRole("heading", { name: nombreNegocio, level: 1 }),
  ).toBeVisible();
});
