import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  fijarPlanE2E,
  limpiarDatosE2E,
  llenarCupoE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test("Gratis bloquea la cita 31 con un mensaje claro y el panel muestra el plan y la marca según Pro", async ({
  page,
}) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const email = `e2e-plan-${sufijo}@turnoya.co`;
  const password = "ClaveSegura123";
  correosCreados.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password,
    nombre: "Dueña Plan",
    confirmado: true,
  });
  const slug = `plan-e2e-${sufijo}`;
  const negocio = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Plan ${sufijo}`,
    slug,
    nombreProfesional: "Ana Plan",
    nombreServicio: "Corte E2E",
  });
  await fijarPlanE2E(negocio.businessId, "gratis");
  await llenarCupoE2E(negocio, 30);

  await page.goto(`/${slug}/reservar`);
  await page.getByRole("button", { name: /Corte E2E/ }).click();
  await page.getByRole("button", { name: /Cualquiera/ }).click();
  await page
    .getByRole("button", { name: /horas? libres?/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^\d{2}:\d{2} con / })
    .first()
    .click();
  await page.getByLabel("Nombre completo").fill("Cliente Treinta y Uno");
  await page.getByLabel("Teléfono celular").fill("3001234567");
  await page
    .getByLabel(/Autorizo el tratamiento de mis datos personales/)
    .check();
  await page.getByRole("button", { name: "Confirmar cita" }).click();
  await expect(
    page.getByText(/alcanzó su límite de 30 citas este mes/),
  ).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);

  await page.goto("/ajustes/plan");
  await expect(
    page.getByRole("heading", { name: "Plan Gratis" }),
  ).toBeVisible();
  await expect(page.getByText("30 de 30")).toBeVisible();
  await expect(page.getByText("1 de 1")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);

  await page.goto("/ajustes");
  await expect(page.getByText(/incluido en el plan\s+Pro/)).toBeVisible();

  await fijarPlanE2E(negocio.businessId, "pro");
  await page.reload();
  await page.getByLabel(/Color de los botones/).fill("#123456");
  await page.getByRole("button", { name: "Guardar color" }).click();
  await expect(page.getByText("Color guardado.")).toBeVisible();
  await page.goto(`/${slug}`);
  await expect(page.getByRole("link", { name: "Reservar cita" })).toHaveCSS(
    "background-color",
    "rgb(18, 52, 86)",
  );
});
