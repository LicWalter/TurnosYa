import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  cerrarConexionE2E,
  confirmarCorreo,
  crearUsuarioE2E,
  limpiarDatosE2E,
} from "./soporte";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const correosCreados: string[] = [];

function datosUnicos(prefijo: string) {
  const sufijo = randomUUID().replaceAll("-", "").slice(0, 8);
  return {
    email: `e2e-${prefijo}-${runId}-${sufijo}@turnoya.co`,
    password: "ClaveSegura123",
    nombre: `Dueña ${prefijo} ${sufijo}`,
    nombreNegocio: `Peluquería ${prefijo} ${sufijo}`,
    slug: `peluqueria-${prefijo}-${sufijo}`,
  };
}

async function intentarLogin(
  page: Page,
  datos: Pick<ReturnType<typeof datosUnicos>, "email" | "password">,
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(datos.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(datos.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

async function registrarseEnBaseDeDatos(
  datos: ReturnType<typeof datosUnicos>,
  confirmado: boolean,
): Promise<void> {
  correosCreados.push(datos.email);
  await crearUsuarioE2E({
    email: datos.email,
    password: datos.password,
    nombre: datos.nombre,
    confirmado,
  });
}

test.afterAll(async () => {
  await limpiarDatosE2E(correosCreados);
  await cerrarConexionE2E();
});

test.describe("autenticación, onboarding y panel protegido", () => {
  let negocioCreado: { nombre: string; slug: string } | undefined;

  test("registra un dueño, crea su negocio, recarga autenticado y cierra sesión", async ({
    page,
  }) => {
    const datos = datosUnicos("duena");
    negocioCreado = {
      nombre: datos.nombreNegocio,
      slug: datos.slug,
    };

    // El formulario de registro valida en el navegador antes de llamar a Auth.
    await page.goto("/registro");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      page.getByText("Escribe un nombre de al menos 2 caracteres."),
    ).toBeVisible();
    await expect(page.getByText("Ingresa un correo válido.")).toBeVisible();

    // El alta del dueño se siembra en la base de desarrollo (ver soporte.ts).
    await registrarseEnBaseDeDatos(datos, false);

    // Sin confirmar el correo, Supabase Auth rechaza el inicio de sesión.
    await intentarLogin(page, datos);
    await expect(
      page.getByText(
        "Debes confirmar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.",
      ),
    ).toBeVisible();

    expect(await confirmarCorreo(datos.email)).toBe(1);

    await intentarLogin(page, datos);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(
      page.getByRole("heading", { name: "Configura tu negocio" }),
    ).toBeVisible();

    // Al escribir el nombre se propone un slug normalizado editable.
    await page.getByLabel("Nombre del negocio").fill(datos.nombreNegocio);
    await expect(page.getByLabel("Enlace de tu negocio")).toHaveValue(
      /^peluqueria-duena-[a-z0-9]+$/,
    );
    await page.getByLabel("Enlace de tu negocio").fill(datos.slug);
    await page.getByLabel(/Acepto los/).check();

    await page
      .getByRole("button", { name: "Crear negocio y entrar al panel" })
      .click();

    await expect(page).toHaveURL(/\/agenda$/);
    await expect(page.getByTestId("nombre-negocio")).toHaveText(
      datos.nombreNegocio,
    );
    await expect(page.getByTestId("slug-negocio")).toHaveText(`/${datos.slug}`);

    // Recargar conserva la sesión y el negocio.
    await page.reload();
    await expect(page).toHaveURL(/\/agenda$/);
    await expect(page.getByTestId("nombre-negocio")).toHaveText(
      datos.nombreNegocio,
    );

    // Navegación móvil a 360 px sin scroll horizontal.
    await expect(
      page.getByRole("navigation", { name: "Navegación del panel" }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Servicios", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/servicios$/);
    await expect(
      page.getByRole("heading", { name: "Servicios", exact: true }),
    ).toBeVisible();

    const sinScrollHorizontal = await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth + 1 &&
        window.innerWidth === 360,
    );
    expect(sinScrollHorizontal).toBe(true);

    await page.getByRole("button", { name: "Más" }).click();
    const hoja = page.getByRole("dialog");
    await expect(hoja.getByText("Más opciones")).toBeVisible();
    await hoja.getByRole("button", { name: "Cerrar sesión" }).click();

    await expect(page).toHaveURL(/\/login$/);

    // Tras cerrar sesión no se puede volver al panel.
    await page.goto("/agenda");
    await expect(page).toHaveURL(/\/login\?next=%2Fagenda/);
    await expect(page.getByTestId("nombre-negocio")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Inicia sesión" }),
    ).toBeVisible();
  });

  test("un usuario sin negocio es redirigido a onboarding y no ve el negocio ajeno", async ({
    page,
  }) => {
    const datos = datosUnicos("sin-negocio");
    await registrarseEnBaseDeDatos(datos, true);
    await intentarLogin(page, datos);

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(
      page.getByRole("heading", { name: "Configura tu negocio" }),
    ).toBeVisible();

    // Aunque navegue manualmente al panel, vuelve a onboarding.
    await page.goto("/agenda");
    await expect(page).toHaveURL(/\/onboarding$/);

    // El negocio del otro dueño no aparece en su sesión.
    if (negocioCreado) {
      await expect(page.getByText(negocioCreado.nombre)).toHaveCount(0);
      await expect(page.getByText(`/${negocioCreado.slug}`)).toHaveCount(0);
    }
  });
});
