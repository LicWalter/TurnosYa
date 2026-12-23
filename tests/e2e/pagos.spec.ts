import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  fijarPlanE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "./soporte";

const correos: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correos);
  await cerrarConexionE2E();
});

test("el dueño prueba Pro, paga con una tarjeta simulada y cancela", async ({
  page,
}) => {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  const email = `e2e-pagos-${sufijo}@turnoya.co`;
  const password = "ClaveSegura123";
  correos.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password,
    nombre: "Dueña Pagos",
    confirmado: true,
  });
  const { businessId } = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Pagos ${sufijo}`,
    slug: `pagos-e2e-${sufijo}`,
    nombreProfesional: "Ana Pagos",
    nombreServicio: "Corte",
  });
  await fijarPlanE2E(businessId, "gratis");

  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);

  await page.goto("/ajustes/plan");
  await page.getByText(/^Pro, \$ ?45\.000 al mes$/).click();
  await page.getByRole("button", { name: "Probar Pro 14 días gratis" }).click();
  await expect(page.getByRole("heading", { name: "Plan Pro" })).toBeVisible();
  await expect(page.getByText(/Tu prueba termina el/)).toBeVisible();

  // Con la prueba en curso la tarjeta queda guardada sin cobrar.
  const agregar = async (plan: string, boton: string) => {
    const bloque = page.locator("details", {
      has: page.locator("summary", { hasText: new RegExp(`^${plan}[:,]`) }),
    });
    if ((await bloque.getAttribute("open")) === null) {
      await bloque.locator("summary").click();
    }
    await expect(bloque.getByRole("button", { name: boton })).toHaveCount(0);
    await bloque.getByLabel(/reglamento de Wompi/).check();
    await bloque.getByLabel(/tratar mis datos/).check();
    await bloque.getByRole("button", { name: boton }).click();
  };
  await agregar("Pro", "Simular tarjeta aprobada");
  await expect(page.getByText(/Tarjeta guardada/)).toBeVisible();
  await expect(page.getByText(/cobraremos \$ ?45\.000/)).toBeVisible();

  await page.getByRole("button", { name: "Cancelar suscripción" }).click();
  await page.getByRole("button", { name: "Sí, cancelar" }).click();
  await expect(page.getByText(/Cancelaste la renovación/)).toBeVisible();

  // Sin periodo vigente cobra de inmediato.
  await fijarPlanE2E(businessId, "gratis");
  await page.goto("/ajustes/plan");
  await agregar("Básico", "Simular tarjeta rechazada");
  await expect(page.getByText(/banco no aprobó el pago/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Plan Gratis" }),
  ).toBeVisible();
  await agregar("Básico", "Simular tarjeta aprobada");
  await expect(page.getByText(/Pago aprobado/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Plan Básico" }),
  ).toBeVisible();
  await expect(page.getByText(/· Aprobado/)).toBeVisible();
  await expect(page.getByText(/Empieza en tu próxima renovación/)).toHaveCount(
    1,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
});
