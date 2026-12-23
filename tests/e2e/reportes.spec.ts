import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  fijarPlanE2E,
  limpiarDatosE2E,
  sembrarCitasCerradasE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test("el dueño en Pro ve cifras, gráfico y clientes; en Básico ve el aviso de plan", async ({
  page,
}, testInfo) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const email = `e2e-reportes-${sufijo}@turnoya.co`;
  const password = "ClaveSegura123";
  correosCreados.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password,
    nombre: "Dueña Reportes",
    confirmado: true,
  });
  const negocio = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Reportes ${sufijo}`,
    slug: `reportes-e2e-${sufijo}`,
    nombreProfesional: "Ana Reportes",
    nombreServicio: "Corte E2E",
  });
  await sembrarCitasCerradasE2E(negocio);
  await fijarPlanE2E(negocio.businessId, "basico");

  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);

  await page.goto("/reportes");
  await expect(
    page.getByRole("heading", { name: "Los reportes están en el plan Pro" }),
  ).toBeVisible();

  await fijarPlanE2E(negocio.businessId, "pro");
  await page.goto("/reportes?periodo=90-dias");
  // 16 atendidas: 30.000 cada una más 1.000 por día de antigüedad (suma 150).
  // Días con inasistencia: 4, 9, 14 y 19 (suman 46 de 190).
  await expect(page.getByText("$ 624.000").first()).toBeVisible();
  await expect(page.getByText(/^20\s?%$/)).toBeVisible();
  await expect(page.getByText("4 de 20 citas")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Ingresos por semana" }),
  ).toBeVisible();
  await expect(page.getByTestId("barra")).toHaveCount(13);

  const grafico = page.getByRole("group", { name: /Ingresos por semana/ });
  await grafico.focus();
  await page.keyboard.press("End");
  await expect(page.getByText("Toca una barra para ver su valor.")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("barra").last().locator("div")).toHaveCSS(
    "transform",
    "none",
  );
  await grafico.screenshot({ path: testInfo.outputPath("grafico.png") });
  await page.getByText("Ver como tabla").click();
  await expect(
    page.getByRole("table", { name: "Ingresos por semana" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);

  await page.getByRole("link", { name: "Este mes" }).click();
  await expect(page).toHaveURL(/periodo=mes$/);
  await expect(
    page.getByRole("link", { name: "Este mes", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: /Cliente Secreto E2E/ }).click();
  await expect(page).toHaveURL(/\/clientes\/[0-9a-f-]{36}$/);
});
