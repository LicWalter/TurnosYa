import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { cerrarConexionE2E, crearUsuarioE2E, limpiarDatosE2E } from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const correosCreados: string[] = [];

async function iniciarSesion(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

async function cerrarSesionDesdeMas(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Más" }).click();
  const hoja = page.getByRole("dialog");
  await expect(hoja.getByText("Más opciones")).toBeVisible();
  await hoja.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function sinScrollHorizontal(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      window.innerWidth === 360,
  );
}

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("equipo, invitaciones y acceso como staff", () => {
  test("el dueño libera cupo, invita, la invitada acepta y entra como staff", async ({
    page,
  }) => {
    // Varias sesiones con inicio de sesión en servidor de desarrollo.
    test.slow();
    const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
    const duena = {
      email: `e2e-equipo-duena-${runId}-${sufijo}@turnoya.co`,
      password: "ClaveSegura123",
      nombre: "Dueña Equipo",
      nombreNegocio: `Estudio Equipo ${sufijo}`,
      slug: `estudio-equipo-${sufijo}`,
    };
    const invitada = {
      email: `e2e-equipo-staff-${runId}-${sufijo}@turnoya.co`,
      passwordInicial: "ClaveInicial123",
      password: "ClaveStaff123",
      nombre: "Laura Gómez",
    };
    correosCreados.push(duena.email, invitada.email);

    await crearUsuarioE2E({
      email: duena.email,
      password: duena.password,
      nombre: duena.nombre,
      confirmado: true,
    });

    // La dueña inicia sesión, crea su negocio (plan Gratis) y llega al panel.
    await iniciarSesion(page, duena.email, duena.password);
    await expect(page).toHaveURL(/\/onboarding$/);
    await page.getByLabel("Nombre del negocio").fill(duena.nombreNegocio);
    await page.getByLabel("Enlace de tu negocio").fill(duena.slug);
    await page.getByLabel(/Acepto los/).check();
    await page
      .getByRole("button", { name: "Crear negocio y entrar al panel" })
      .click();
    await expect(page).toHaveURL(/\/agenda$/);

    // Abre Equipo desde la navegación móvil ("Más").
    await page.getByRole("button", { name: "Más" }).click();
    const menuMas = page.getByRole("dialog");
    await menuMas.getByRole("link", { name: "Equipo" }).click();
    await expect(page).toHaveURL(/\/equipo$/);
    await expect(
      page.getByRole("heading", { name: "Equipo", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("uso-profesionales")).toContainText(
      "1 de 1 profesional activo",
    );

    // Con el cupo Gratis lleno (la dueña atiende), el servidor rechaza invitar
    // aunque la acción se invoque desde el formulario.
    await page.getByRole("button", { name: "Invitar persona" }).click();
    const hojaInvitar = page.getByRole("dialog");
    await hojaInvitar.getByLabel("Nombre").fill("Persona Bloqueada");
    await hojaInvitar
      .getByLabel("Correo electrónico")
      .fill(`bloqueada-${runId}-${sufijo}@turnoya.co`);
    await hojaInvitar
      .getByRole("button", { name: "Enviar invitación" })
      .click();
    await expect(
      hojaInvitar.getByText(
        "Tu plan Gratis permite hasta 1 profesional activo.",
      ),
    ).toBeVisible();
    await hojaInvitar.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // La dueña deja de atender citas para liberar el único cupo del plan.
    const tarjetaDuenia = page
      .getByTestId("miembro")
      .filter({ hasText: duena.email });
    await tarjetaDuenia.getByRole("button", { name: "Editar" }).click();
    const hojaEdicion = page.getByRole("dialog");
    const atiende = hojaEdicion.getByRole("switch", { name: "Atiende citas" });
    await expect(atiende).toBeChecked();
    await atiende.click();
    await hojaEdicion.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Cambios guardados.")).toBeVisible();
    await expect(page.getByTestId("uso-profesionales")).toContainText(
      "0 de 1 profesional activo",
    );

    // Invita a Laura: en modo prueba no se envía correo real, pero la
    // invitación queda pendiente para su correo.
    await page.getByRole("button", { name: "Invitar persona" }).click();
    const hojaInvitacion = page.getByRole("dialog");
    await hojaInvitacion.getByLabel("Nombre").fill(invitada.nombre);
    await hojaInvitacion.getByLabel("Correo electrónico").fill(invitada.email);
    await hojaInvitacion
      .getByRole("button", { name: "Enviar invitación" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByText(
        "Invitación registrada en modo de prueba. No se envió ningún correo real.",
      ),
    ).toBeVisible();

    let tarjetaInvitada = page
      .getByTestId("miembro")
      .filter({ hasText: invitada.email });
    await expect(tarjetaInvitada).toBeVisible();
    await expect(tarjetaInvitada).toContainText("Invitación pendiente");
    await expect(tarjetaInvitada).toContainText(
      "Se asignan después de aceptar",
    );
    await expect(
      tarjetaInvitada.getByRole("button", { name: "Cancelar invitación" }),
    ).toBeVisible();

    // La invitación pendiente persiste al recargar.
    await page.reload();
    tarjetaInvitada = page
      .getByTestId("miembro")
      .filter({ hasText: invitada.email });
    await expect(tarjetaInvitada).toContainText("Invitación pendiente");
    await expect(page.getByTestId("uso-profesionales")).toContainText(
      "0 de 1 profesional activo",
    );
    await expect(await sinScrollHorizontal(page)).toBe(true);

    // La invitada ya existe en Auth (la siembra el test; en modo real la crea
    // la invitación) e inicia sesión sin negocio propio.
    await cerrarSesionDesdeMas(page);
    await crearUsuarioE2E({
      email: invitada.email,
      password: invitada.passwordInicial,
      nombre: invitada.nombre,
      confirmado: true,
    });
    await iniciarSesion(page, invitada.email, invitada.passwordInicial);
    await expect(page).toHaveURL(/\/onboarding$/);

    // Abre el enlace de la invitación y ve el negocio que la invitó.
    await page.goto("/aceptar-invitacion");
    await expect(
      page.getByRole("heading", { name: "Acepta tu invitación" }),
    ).toBeVisible();
    const pendiente = page
      .getByTestId("invitacion-pendiente")
      .filter({ hasText: duena.nombreNegocio });
    await expect(pendiente).toBeVisible();
    await expect(pendiente).toContainText("Te invitaron como profesional");
    await pendiente.getByRole("button", { name: "Aceptar invitación" }).click();

    const hojaAceptar = page.getByRole("dialog");
    await expect(
      hojaAceptar.getByText("Crea tu contraseña para unirte a"),
    ).toBeVisible();
    await hojaAceptar
      .getByLabel("Contraseña", { exact: true })
      .fill(invitada.password);
    await hojaAceptar
      .getByLabel("Repite la contraseña")
      .fill(invitada.password);
    await hojaAceptar
      .getByRole("button", { name: "Aceptar y entrar al panel" })
      .click();
    await expect(page).toHaveURL(/\/agenda$/);

    // Como staff, /equipo es solo lectura: ve su membresía pero no puede
    // invitar, editar ni cancelar.
    await page.goto("/equipo");
    await expect(page.getByTestId("equipo-staff")).toBeVisible();
    await expect(page.getByText("Vista de solo lectura")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: invitada.nombre }),
    ).toBeVisible();
    await expect(page.getByText(invitada.email)).toBeVisible();
    await expect(
      page.getByText("Aún no tienes servicios asignados."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Invitar persona" }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Editar" })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Cancelar invitación" }),
    ).toHaveCount(0);
    await expect(await sinScrollHorizontal(page)).toBe(true);

    // El staff solo ve en modo lectura sus propios horarios y bloqueos; los
    // de la dueña le devuelven 404 y no puede editarlos.
    await page
      .getByTestId("equipo-staff")
      .getByRole("link", { name: "Horarios y bloqueos" })
      .click();
    await expect(page).toHaveURL(/\/equipo\/[0-9a-f-]+\/horarios$/);
    await expect(
      page.getByRole("heading", { name: "Horarios y bloqueos" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Solo el dueño del negocio puede agregar o eliminar horarios y bloqueos del equipo.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Agregar tramo" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Agregar bloqueo" }),
    ).toHaveCount(0);
    await expect(await sinScrollHorizontal(page)).toBe(true);
    await page.goto("/equipo");
    await expect(page.getByTestId("equipo-staff")).toBeVisible();

    // En /servicios el staff tampoco tiene acciones de edición.
    await page.goto("/servicios");
    await expect(
      page.getByRole("heading", { name: "Servicios", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Nuevo servicio" }),
    ).toHaveCount(0);
    await expect(page.getByRole("switch")).toHaveCount(0);

    // La dueña vuelve a entrar: la invitación ya está aceptada y ocupa el cupo.
    await cerrarSesionDesdeMas(page);
    await iniciarSesion(page, duena.email, duena.password);
    await expect(page).toHaveURL(/\/agenda$/);

    await page.goto("/servicios");
    await page.getByRole("button", { name: "Nuevo servicio" }).click();
    const hojaServicio = page.getByRole("dialog");
    await hojaServicio.getByLabel("Nombre del servicio").fill("Corte express");
    await hojaServicio.getByLabel("Duración (minutos)").fill("30");
    await hojaServicio.getByLabel("Precio (COP)").fill("45000");
    await hojaServicio.getByRole("button", { name: "Crear servicio" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Corte express" }),
    ).toBeVisible();

    await page.goto("/equipo");
    await expect(page.getByTestId("uso-profesionales")).toContainText(
      "1 de 1 profesional activo",
    );
    tarjetaInvitada = page
      .getByTestId("miembro")
      .filter({ hasText: invitada.email });
    await expect(tarjetaInvitada).toContainText("Activo");
    await expect(tarjetaInvitada).toContainText("Profesional");
    await expect(tarjetaInvitada).toContainText(/Atiende citas:\s*Sí/);
    await tarjetaInvitada.getByRole("button", { name: "Editar" }).click();
    const hojaMiembro = page.getByRole("dialog");
    await hojaMiembro.getByRole("checkbox", { name: "Corte express" }).check();
    await hojaMiembro.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(tarjetaInvitada).toContainText("Corte express");

    // La invitada entra de nuevo con la contraseña que creó al aceptar y ve
    // el servicio asignado en su vista de solo lectura.
    await cerrarSesionDesdeMas(page);
    await iniciarSesion(page, invitada.email, invitada.password);
    await expect(page).toHaveURL(/\/agenda$/);
    await page.goto("/equipo");
    await expect(page.getByTestId("equipo-staff")).toContainText(
      "Corte express",
    );
    await expect(await sinScrollHorizontal(page)).toBe(true);
  });
});
