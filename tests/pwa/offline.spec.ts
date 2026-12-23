import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { fechaLocalBogota, fechaLocalHoraBogotaAUtc } from "@/lib/fechas";
import {
  cerrarConexionE2E,
  crearUsuarioE2E,
  insertarCitaE2E,
  limpiarDatosE2E,
  sembrarNegocioReservableE2E,
} from "../e2e/soporte";

const PASSWORD = "ClaveSegura123";
const correos: string[] = [];

test.afterAll(async () => {
  await limpiarDatosE2E(correos);
  await cerrarConexionE2E();
});

async function crearDueno(letra: string) {
  const sufijo = `${letra}-${randomUUID().slice(0, 8)}`;
  const email = `e2e-pwa-${sufijo}@turnoya.co`;
  correos.push(email);
  const userId = await crearUsuarioE2E({
    email,
    password: PASSWORD,
    nombre: `Dueño ${letra}`,
    confirmado: true,
  });
  const nombreNegocio = `Estudio PWA ${sufijo}`;
  const { businessId, serviceId, memberId } = await sembrarNegocioReservableE2E(
    {
      userId,
      nombreNegocio,
      slug: `pwa-${sufijo}`,
      nombreProfesional: `Profesional ${letra}`,
      nombreServicio: "Corte",
    },
  );
  const inicio = fechaLocalHoraBogotaAUtc(
    fechaLocalBogota(new Date()),
    "10:00",
  )!;
  const cliente = `Cliente PWA ${sufijo}`;
  await insertarCitaE2E({
    businessId,
    serviceId,
    memberId,
    clienteNombre: cliente,
    clienteTelefono: `+573${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`,
    servicioNombre: "Corte",
    inicio: inicio.toISOString(),
    fin: new Date(inicio.getTime() + 1_800_000).toISOString(),
  });
  return { email, cliente, nombreNegocio };
}

async function entrar(page: Page, email: string) {
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);
}

const copias = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((clave) => clave.startsWith("turnoya:"))
      .map((clave) => localStorage.getItem(clave) ?? ""),
  );

test("la agenda de hoy se lee sin conexión y no pasa a otra cuenta", async ({
  page,
  context,
}) => {
  const [a, b] = await Promise.all([crearDueno("a"), crearDueno("b")]);

  await page.goto("/login");
  await entrar(page, a.email);
  await expect(page.getByText(a.cliente)).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);

  // Chrome no pone más reparo que el modo incógnito de la prueba.
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send(
    "Page.getInstallabilityErrors",
  );
  expect(
    installabilityErrors
      .map((error) => error.errorId)
      .filter((id) => id !== "in-incognito"),
  ).toEqual([]);

  // En las cachés solo está /offline y archivos estáticos.
  const guardadas = await page.evaluate(async () => {
    const rutas: string[] = [];
    for (const nombre of await caches.keys()) {
      for (const peticion of await (await caches.open(nombre)).keys()) {
        rutas.push(new URL(peticion.url).pathname);
      }
    }
    return rutas;
  });
  expect(guardadas).toContain("/offline");
  expect(
    guardadas.filter(
      (ruta) => ruta !== "/offline" && !ruta.startsWith("/_next/static/"),
    ),
  ).toEqual([]);

  // Con la agenda abierta: aviso y botones de cambio desactivados.
  await context.setOffline(true);
  await expect(page.getByTestId("alerta-sin-conexion")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /atendida/i }).first(),
  ).toBeDisabled();

  // Al abrir la app sin red: copia de solo lectura, con su estilo.
  await page.goto("/agenda");
  await expect(page).toHaveURL(/\/offline\?desde=%2Fagenda$/);
  await expect(page.getByText(a.cliente)).toBeVisible();
  await expect(page.getByText("10:00 a 10:30")).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Volver a intentar" })).toHaveCSS(
    "min-height",
    "44px",
  );
  await page.screenshot({ path: "test-results/offline.png", fullPage: true });

  await context.setOffline(false);
  await page.getByRole("link", { name: "Volver a intentar" }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByText(a.cliente)).toBeVisible();

  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect.poll(() => copias(page)).toEqual([]);
  await context.setOffline(true);
  await page.goto("/agenda");
  await expect(page.getByText("Esta página necesita internet")).toBeVisible();
  await expect(page.getByText(a.cliente)).toHaveCount(0);
  await context.setOffline(false);

  // Misma pestaña, sin recargar entre cuentas: nada de A llega a B.
  await page.goto("/login");
  await entrar(page, a.email);
  await expect(page.getByText(a.cliente)).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await entrar(page, b.email);
  await expect(
    page.getByTestId("nombre-negocio").filter({ visible: true }),
  ).toHaveText(b.nombreNegocio);
  expect(
    await page.getByText(a.cliente).filter({ visible: true }).count(),
  ).toBe(0);
  await expect(page.getByText(b.cliente)).toBeVisible();
  const [copia, ...resto] = await copias(page);
  expect(resto).toEqual([]);
  expect(copia).toContain(b.cliente);
  expect(copia).not.toContain(a.cliente);
});

test("el panel es instalable y la página pública no lo ofrece", async ({
  page,
  request,
}) => {
  const respuesta = await request.get("/manifest.webmanifest");
  expect(respuesta.ok()).toBe(true);
  const manifiesto = (await respuesta.json()) as {
    display: string;
    start_url: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifiesto).toMatchObject({
    display: "standalone",
    start_url: "/agenda",
  });
  for (const icono of manifiesto.icons) {
    const imagen = await request.get(icono.src);
    expect(imagen.headers()["content-type"]).toBe("image/png");
  }
  await page.goto("/precios");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
});
