import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { cerrarConexionE2E, crearUsuarioE2E, limpiarDatosE2E } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const correosCreados: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("servicios del negocio", () => {
  test("el dueño crea, edita y desactiva un servicio a 360 px", async ({
    page,
  }) => {
    const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
    const datos = {
      email: `e2e-servicios-${runId}-${sufijo}@turnoya.co`,
      password: "ClaveSegura123",
      nombre: "Dueña Servicios",
      nombreNegocio: `Estudio Servicios ${sufijo}`,
      slug: `estudio-servicios-${sufijo}`,
    };
    correosCreados.push(datos.email);
    await crearUsuarioE2E({
      email: datos.email,
      password: datos.password,
      nombre: datos.nombre,
      confirmado: true,
    });

    // Inicia sesión y crea el negocio para llegar al panel.
    await page.goto("/login");
    await page.getByLabel("Correo electrónico").fill(datos.email);
    await page.getByLabel("Contraseña", { exact: true }).fill(datos.password);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page).toHaveURL(/\/onboarding$/);

    await page.getByLabel("Nombre del negocio").fill(datos.nombreNegocio);
    await page.getByLabel("Enlace de tu negocio").fill(datos.slug);
    await page.getByLabel(/Acepto los/).check();
    await page
      .getByRole("button", { name: "Crear negocio y entrar al panel" })
      .click();
    await expect(page).toHaveURL(/\/agenda$/);

    // Navegación móvil a Servicios.
    await page
      .getByRole("link", { name: "Servicios", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/servicios$/);
    await expect(
      page.getByRole("heading", { name: "Servicios", exact: true }),
    ).toBeVisible();

    // Abre la hoja de creación y valida en el navegador.
    await page.getByRole("button", { name: "Nuevo servicio" }).click();
    const dialogo = page.getByRole("dialog");
    await expect(dialogo.getByText("Nuevo servicio")).toBeVisible();
    await dialogo.getByRole("button", { name: "Crear servicio" }).click();
    await expect(
      dialogo.getByText("Escribe un nombre de al menos 2 caracteres."),
    ).toBeVisible();

    await dialogo.getByLabel("Nombre del servicio").fill("Corte clásico");
    await dialogo.getByLabel("Duración (minutos)").fill("45");
    await dialogo.getByLabel("Precio (COP)").fill("50000");
    await dialogo.getByRole("button", { name: "Crear servicio" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    let tarjeta = page
      .getByRole("listitem")
      .filter({ hasText: "Corte clásico" });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText("45 min");
    await expect(tarjeta).toContainText("$ 50.000");
    await expect(tarjeta).toContainText("Activo");
    await expect(page.getByText("Servicio creado.")).toBeVisible();

    // Edita el servicio.
    await tarjeta.getByRole("button", { name: "Editar" }).click();
    const dialogoEdicion = page.getByRole("dialog");
    await expect(dialogoEdicion.getByText("Editar servicio")).toBeVisible();
    await expect(dialogoEdicion.getByLabel("Nombre del servicio")).toHaveValue(
      "Corte clásico",
    );
    await expect(dialogoEdicion.getByLabel("Duración (minutos)")).toHaveValue(
      "45",
    );
    await expect(dialogoEdicion.getByLabel("Precio (COP)")).toHaveValue(
      "50000",
    );

    await dialogoEdicion
      .getByLabel("Nombre del servicio")
      .fill("Corte premium");
    await dialogoEdicion.getByLabel("Duración (minutos)").fill("60");
    await dialogoEdicion.getByLabel("Precio (COP)").fill("75000");
    await dialogoEdicion
      .getByRole("button", { name: "Guardar cambios" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    tarjeta = page.getByRole("listitem").filter({ hasText: "Corte premium" });
    await expect(tarjeta).toBeVisible();
    await expect(page.getByText("Corte clásico")).toHaveCount(0);
    await expect(tarjeta).toContainText("60 min");
    await expect(tarjeta).toContainText("$ 75.000");

    // Desactiva el servicio con el interruptor.
    const interruptor = tarjeta.getByRole("switch", {
      name: "Cambiar estado de Corte premium",
    });
    await expect(interruptor).toBeChecked();
    await interruptor.click();
    await expect(tarjeta).toContainText("Inactivo");
    await expect(interruptor).not.toBeChecked();
    await expect(page.getByText("Servicio desactivado.")).toBeVisible();

    // Recarga y confirma persistencia.
    await page.reload();
    tarjeta = page.getByRole("listitem").filter({ hasText: "Corte premium" });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText("Inactivo");
    await expect(tarjeta).toContainText("60 min");
    await expect(tarjeta).toContainText("$ 75.000");
    await expect(
      tarjeta.getByRole("switch", { name: "Cambiar estado de Corte premium" }),
    ).not.toBeChecked();

    const sinScrollHorizontal = await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth + 1 &&
        window.innerWidth === 360,
    );
    expect(sinScrollHorizontal).toBe(true);
  });
});
