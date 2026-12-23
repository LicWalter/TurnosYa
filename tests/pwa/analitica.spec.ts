import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  fijarPlanE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "../e2e/soporte";

const sufijo = randomUUID().slice(0, 8);
const email = `e2e-uso-${sufijo}@turnoya.co`;
const slug = `uso-${sufijo}`;

test.afterAll(async () => {
  await limpiarDatosE2E([email]);
  await cerrarConexionE2E();
});

test("PostHog solo recibe secciones y solo mientras el dueño acepta", async ({
  page,
}) => {
  const userId = await crearUsuarioE2E({
    email,
    password: "ClaveSegura123",
    nombre: "Dueño Uso",
    confirmado: true,
  });
  const { businessId } = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Uso ${sufijo}`,
    slug,
    nombreProfesional: "Ana",
    nombreServicio: "Corte",
  });
  await fijarPlanE2E(businessId, "gratis");

  const enviados: string[] = [];
  await page.route("https://posthog.test/**", async (ruta) => {
    const { url, cuerpo } = {
      url: ruta.request().url(),
      cuerpo: ruta.request().postData() ?? "",
    };
    enviados.push(`${url} ${decodeURIComponent(cuerpo)}`);
    await ruta.fulfill({
      json: { status: 1 },
      headers: { "access-control-allow-origin": "*" },
    });
  });

  await page.goto(`/${slug}`);
  await expect(page.getByText("Corte").first()).toBeVisible();
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill("ClaveSegura123");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  const pregunta = page.getByRole("region", {
    name: "¿Nos ayudas a mejorar TurnoYa?",
  });
  await expect(pregunta).toBeVisible();
  await page.screenshot({ path: "test-results/analitica.png" });
  expect(enviados).toEqual([]);

  await pregunta.getByRole("button", { name: "Sí, acepto" }).click();
  await expect(pregunta).toHaveCount(0);
  await expect
    .poll(() => enviados.join("\n"), { timeout: 15_000 })
    .toContain('"seccion":"agenda"');
  expect(enviados.join("\n")).not.toMatch(
    new RegExp(`${sufijo}|${userId}|${businessId}|current_url|localhost`),
  );

  await page.goto("/ajustes");
  await expect
    .poll(() => enviados.join("\n"), { timeout: 15_000 })
    .toContain('"seccion":"ajustes"');
  await page.getByRole("checkbox", { name: /Contar qué secciones/ }).uncheck();
  const antes = enviados.length;
  await page.goto("/servicios");
  await expect(page.getByText("Corte").first()).toBeVisible();
  // PostHog agrupa los envíos cada 3 s: se espera más que eso.
  await page.waitForTimeout(4_000);
  expect(enviados.length).toBe(antes);
});
