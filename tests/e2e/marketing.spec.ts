import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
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

async function sinDesborde(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
}

test("la landing y los precios enlazan a rutas que existen", async ({
  page,
}) => {
  const visitadas = new Set<string>();
  for (const ruta of ["/", "/precios"]) {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    const enlaces = page.locator("header a, main a, footer a");
    for (const enlace of await enlaces.all()) {
      visitadas.add((await enlace.getAttribute("href")) ?? "");
      const caja = await enlace.boundingBox();
      expect(caja?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
  expect([...visitadas]).toEqual(
    expect.arrayContaining(["/registro", "/precios", "/login"]),
  );
  for (const destino of visitadas) {
    expect((await page.request.get(destino)).status(), destino).toBe(200);
  }
  await page.goto("/");
  await page.getByRole("link", { name: "Crear mi negocio gratis" }).click();
  await expect(page).toHaveURL(/\/registro$/);
});

test("un enlace inexistente explica qué hacer", async ({ page }) => {
  await page.goto(`/no-existe-${randomUUID().slice(0, 8)}`);
  await expect(
    page.getByRole("heading", { name: "No encontramos esta página" }),
  ).toBeVisible();
});

test("una cuenta nueva ve la guía y el paso de compartir cuando ya es reservable", async ({
  page,
}) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const password = "ClaveSegura123";
  const nueva = `e2e-guia-nueva-${sufijo}@turnoya.co`;
  const lista = `e2e-guia-lista-${sufijo}@turnoya.co`;
  correosCreados.push(nueva, lista);
  await crearUsuarioE2E({
    email: nueva,
    password,
    nombre: "Dueña Nueva",
    confirmado: true,
  });
  const userId = await crearUsuarioE2E({
    email: lista,
    password,
    nombre: "Dueña Lista",
    confirmado: true,
  });
  await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Listo ${sufijo}`,
    slug: `listo-e2e-${sufijo}`,
    nombreProfesional: "Ana Lista",
    nombreServicio: "Corte E2E",
  });

  const entrar = async (email: string) => {
    await page.goto("/login");
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
  };

  await entrar(nueva);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Nombre del negocio").fill(`Estudio Nuevo ${sufijo}`);
  await page.getByLabel("Enlace de tu negocio").fill(`nuevo-e2e-${sufijo}`);
  await page.getByLabel(/Acepto los/).check();
  await page
    .getByRole("button", { name: "Crear negocio y entrar al panel" })
    .click();
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByText("0 de 4 pasos listos")).toBeVisible();
  await page.getByRole("link", { name: "Hacer este paso" }).click();
  await expect(page).toHaveURL(/\/servicios$/);

  await page.context().clearCookies();
  await entrar(lista);
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByText("3 de 4 pasos listos")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copiar enlace" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir mi página" }),
  ).toHaveAttribute("href", `/listo-e2e-${sufijo}`);
  expect(await sinDesborde(page)).toBe(true);
});
