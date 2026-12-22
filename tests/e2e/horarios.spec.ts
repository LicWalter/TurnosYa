import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { cerrarConexionE2E, crearUsuarioE2E, limpiarDatosE2E } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const correosCreados: string[] = [];

async function sinScrollHorizontal(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      window.innerWidth === 360,
  );
}

async function agregarTramo(
  page: Page,
  diaTestId: string,
  horaInicio: string,
  horaFin: string,
): Promise<void> {
  await page
    .getByTestId(diaTestId)
    .getByRole("button", { name: "Agregar tramo" })
    .click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByText(/Agregar tramo del/)).toBeVisible();
  await dialogo.getByLabel("Hora de inicio").fill(horaInicio);
  await dialogo.getByLabel("Hora de fin").fill(horaFin);
  await dialogo.getByRole("button", { name: "Agregar tramo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("horarios semanales y bloqueos del profesional", () => {
  test("el dueño configura dos tramos en un día, agrega un bloqueo y lo elimina a 360 px", async ({
    page,
  }) => {
    const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
    const datos = {
      email: `e2e-horarios-${runId}-${sufijo}@turnoya.co`,
      password: "ClaveSegura123",
      nombre: "Dueña Horarios",
      nombreNegocio: `Estudio Horarios ${sufijo}`,
      slug: `estudio-horarios-${sufijo}`,
    };
    correosCreados.push(datos.email);

    await crearUsuarioE2E({
      email: datos.email,
      password: datos.password,
      nombre: datos.nombre,
      confirmado: true,
    });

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

    // Entra a Equipo y abre los horarios de su propia membresía.
    await page.goto("/equipo");
    const tarjetaDuenia = page
      .getByTestId("miembro")
      .filter({ hasText: datos.email });
    await tarjetaDuenia
      .getByRole("link", { name: "Horarios y bloqueos" })
      .click();
    await expect(page).toHaveURL(/\/equipo\/[0-9a-f-]+\/horarios$/);
    await expect(
      page.getByRole("heading", { name: "Horarios y bloqueos" }),
    ).toBeVisible();
    await expect(page.getByText("Vista de solo lectura")).toHaveCount(0);
    expect(await sinScrollHorizontal(page)).toBe(true);

    // Lunes (1): agrega dos tramos separados en el mismo día.
    await agregarTramo(page, "dia-1", "09:00", "12:00");
    await expect(page.getByText("Tramo agregado.")).toBeVisible();
    const lunes = page.getByTestId("dia-1");
    await expect(lunes.getByTestId("tramo")).toHaveCount(1);
    await expect(lunes.getByTestId("tramo").first()).toContainText(
      "09:00 a 12:00",
    );

    await agregarTramo(page, "dia-1", "14:00", "17:30");
    await expect(lunes.getByTestId("tramo")).toHaveCount(2);
    await expect(lunes.getByTestId("tramo").nth(0)).toContainText(
      "09:00 a 12:00",
    );
    await expect(lunes.getByTestId("tramo").nth(1)).toContainText(
      "14:00 a 17:30",
    );
    expect(await sinScrollHorizontal(page)).toBe(true);

    // Un tramo que se cruza con los existentes lo rechaza el servidor.
    await lunes.getByRole("button", { name: "Agregar tramo" }).click();
    const dialogoCruce = page.getByRole("dialog");
    await dialogoCruce.getByLabel("Hora de inicio").fill("11:00");
    await dialogoCruce.getByLabel("Hora de fin").fill("15:00");
    await dialogoCruce.getByRole("button", { name: "Agregar tramo" }).click();
    await expect(
      dialogoCruce.getByText(
        "Ese tramo se cruza con otro del mismo día. Ajusta las horas para que no se solapen.",
      ),
    ).toBeVisible();
    await dialogoCruce.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(lunes.getByTestId("tramo")).toHaveCount(2);

    // Agrega un bloqueo en hora local de Colombia; se ve en la misma hora
    // local aunque se guarde como instante UTC.
    await page.getByRole("button", { name: "Agregar bloqueo" }).click();
    const dialogoBloqueo = page.getByRole("dialog");
    await expect(
      dialogoBloqueo.getByRole("heading", { name: "Agregar bloqueo" }),
    ).toBeVisible();
    await dialogoBloqueo
      .getByLabel("Inicio del bloqueo")
      .fill("2030-05-10T09:00");
    await dialogoBloqueo.getByLabel("Fin del bloqueo").fill("2030-05-10T11:30");
    await dialogoBloqueo.getByLabel("Motivo (opcional)").fill("Almuerzo");
    await dialogoBloqueo
      .getByRole("button", { name: "Agregar bloqueo" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await expect(page.getByText("Bloqueo agregado.")).toBeVisible();
    let bloqueo = page.getByTestId("bloqueo");
    await expect(bloqueo).toHaveCount(1);
    await expect(bloqueo).toContainText("10/05/2030, 09:00 a 11:30");
    await expect(bloqueo).toContainText("Almuerzo");
    expect(await sinScrollHorizontal(page)).toBe(true);

    // Recarga y confirma que tramos y bloqueo persisten.
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Horarios y bloqueos" }),
    ).toBeVisible();
    await expect(page.getByTestId("dia-1").getByTestId("tramo")).toHaveCount(2);
    await expect(
      page.getByTestId("dia-1").getByTestId("tramo").nth(0),
    ).toContainText("09:00 a 12:00");
    await expect(
      page.getByTestId("dia-1").getByTestId("tramo").nth(1),
    ).toContainText("14:00 a 17:30");
    bloqueo = page.getByTestId("bloqueo");
    await expect(bloqueo).toContainText("10/05/2030, 09:00 a 11:30");
    await expect(bloqueo).toContainText("Almuerzo");

    // Elimina el bloqueo y confirma que no reaparece al recargar.
    await bloqueo.getByRole("button", { name: "Eliminar bloqueo" }).click();
    await expect(page.getByText("Bloqueo eliminado.")).toBeVisible();
    await expect(page.getByTestId("bloqueo")).toHaveCount(0);
    await expect(page.getByText("Sin bloqueos")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("bloqueo")).toHaveCount(0);
    await expect(page.getByText("Sin bloqueos")).toBeVisible();
    await expect(page.getByTestId("dia-1").getByTestId("tramo")).toHaveCount(2);
    expect(await sinScrollHorizontal(page)).toBe(true);
  });
});
