/*
 * Service worker de TurnoYa, sin dependencias.
 *
 * Solo guarda /offline y los archivos estáticos que esa página necesita. No
 * guarda páginas del panel, respuestas RSC ni de API: la agenda de hoy vive
 * aparte, por usuario, en src/lib/offline/agendaCache.ts.
 */
const CACHE = "turnoya-offline-v1";
const PAGINA = "/offline";

/** Descarga la página y sus archivos; solo reemplaza la copia si todo llegó. */
async function guardarPagina() {
  const respuesta = await fetch(PAGINA, {
    credentials: "omit",
    cache: "no-cache",
  });
  if (!respuesta.ok || respuesta.redirected) {
    throw new Error("offline_no_disponible");
  }
  const html = await respuesta.clone().text();
  const archivos = [
    ...new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? []),
  ].map((ruta) => ruta.replaceAll("&amp;", "&"));
  const cache = await caches.open(CACHE);
  await Promise.all(
    archivos.map(async (ruta) => {
      if (!(await cache.match(ruta))) {
        await cache.add(new Request(ruta, { credentials: "omit" }));
      }
    }),
  );
  await cache.put(PAGINA, respuesta);

  const vigentes = new Set(
    [PAGINA, ...archivos].map(
      (ruta) => new URL(ruta, self.location.origin).href,
    ),
  );
  for (const peticion of await cache.keys()) {
    if (!vigentes.has(peticion.url)) {
      await cache.delete(peticion);
    }
  }
}

self.addEventListener("install", (evento) => {
  evento.waitUntil(guardarPagina().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      for (const nombre of await caches.keys()) {
        if (nombre.startsWith("turnoya-") && nombre !== CACHE) {
          await caches.delete(nombre);
        }
      }
      await self.clients.claim();
    })(),
  );
});

/** El panel lo pide al cargar, para seguir a cada despliegue. */
self.addEventListener("message", (evento) => {
  if (evento.data === "actualizar-offline") {
    evento.waitUntil(guardarPagina().catch(() => undefined));
  }
});

self.addEventListener("fetch", (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === "navigate") {
    evento.respondWith(
      fetch(request).catch(async () => {
        if (url.pathname === PAGINA) {
          const cache = await caches.open(CACHE);
          return (await cache.match(PAGINA)) ?? Response.error();
        }
        // Se redirige para que la dirección coincida con la página mostrada.
        const desde = encodeURIComponent(url.pathname + url.search);
        return Response.redirect(`${PAGINA}?desde=${desde}`, 302);
      }),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    evento.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(request))
        .then((guardado) => guardado ?? fetch(request)),
    );
  }
});

self.addEventListener("push", (evento) => {
  let aviso = {};
  try {
    aviso = evento.data?.json() ?? {};
  } catch {
    // Contenido ilegible: el navegador exige mostrar algo igualmente.
  }
  evento.waitUntil(
    self.registration.showNotification(aviso.titulo ?? "TurnoYa", {
      body: aviso.cuerpo ?? "Hay novedades en tu agenda.",
      tag: aviso.etiqueta,
      icon: "/icons/icono-192.png",
      lang: "es-CO",
    }),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: "window" });
      const agenda = ventanas.find(
        (ventana) => new URL(ventana.url).pathname === "/agenda",
      );
      await (agenda ? agenda.focus() : self.clients.openWindow("/agenda"));
    })(),
  );
});
