import type { MetadataRoute } from "next";

/** Deja fuera el panel y las páginas con enlace personal de una cita. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/agenda",
        "/ajustes",
        "/clientes",
        "/equipo",
        "/onboarding",
        "/reportes",
        "/servicios",
        "/*/cita/",
        "/*/confirmacion/",
      ],
    },
  };
}
