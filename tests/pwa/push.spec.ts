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
const email = `e2e-push-${sufijo}@turnoya.co`;

test.afterAll(async () => {
  await limpiarDatosE2E([email]);
  await cerrarConexionE2E();
});

test("el dueño activa los avisos, recibe uno y se anulan al salir", async ({
  page,
  context,
  baseURL,
}) => {
  const userId = await crearUsuarioE2E({
    email,
    password: "ClaveSegura123",
    nombre: "Dueño Push",
    confirmado: true,
  });
  const { businessId } = await sembrarNegocioReservableE2E({
    userId,
    nombreNegocio: `Estudio Push ${sufijo}`,
    slug: `push-${sufijo}`,
    nombreProfesional: "Ana",
    nombreServicio: "Corte",
  });
  await fijarPlanE2E(businessId, "gratis");
  await context.grantPermissions(["notifications"]);
  // Chromium de pruebas no tiene servicio de push: se simula solo el alta.
  await page.addInitScript(() => {
    const clave = "prueba:push";
    const suscripcion = () => {
      const endpoint = sessionStorage.getItem(clave);
      return endpoint
        ? {
            endpoint,
            toJSON: () => ({
              endpoint,
              keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
            }),
            unsubscribe: async () => {
              sessionStorage.removeItem(clave);
              return true;
            },
          }
        : null;
    };
    PushManager.prototype.getSubscription = async () =>
      suscripcion() as unknown as PushSubscription | null;
    PushManager.prototype.subscribe = async () => {
      sessionStorage.setItem(
        clave,
        `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
      );
      return suscripcion() as unknown as PushSubscription;
    };
  });
  const cdp = await context.newCDPSession(page);
  let registro = "";
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    registro = registrations[0]?.registrationId ?? registro;
  });
  await cdp.send("ServiceWorker.enable");

  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill("ClaveSegura123");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/agenda$/);

  await page.goto("/ajustes");
  await page.getByRole("button", { name: "Activar avisos" }).click();
  await expect(page.getByText("Activados en este dispositivo")).toBeVisible();
  await page.screenshot({ path: "test-results/push.png" });

  await expect.poll(() => registro).not.toBe("");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!,
    registrationId: registro,
    data: JSON.stringify({
      etiqueta: "e1",
      titulo: "Nueva reserva",
      cuerpo: "Corte con Ana",
    }),
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { getNotifications } = ServiceWorkerRegistration.prototype;
        const avisos = await getNotifications.call(
          await navigator.serviceWorker.ready,
        );
        return avisos.map((aviso) => `${aviso.title}: ${aviso.body}`);
      }),
    )
    .toEqual(["Nueva reserva: Corte con Ana"]);

  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("prueba:push")))
    .toBeNull();
});
