import type { ErrorEvent } from "@sentry/nextjs";
import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";
import { filtrarEvento } from "@/features/analitica/analitica";
import { limpiarEvento, limpiarTexto } from "@/lib/observabilidad/limpiar";

const TOKEN = "a1".repeat(32);

describe("datos que salen hacia Sentry", () => {
  it("oculta correos, teléfonos, tokens, parámetros y consultas", () => {
    const limpio = limpiarTexto(
      `Falló ana@correo.co +57 300 123 4567 3001234567 /estudio/cita/${TOKEN}?q=Ana\nparams: Ana Pérez,x`,
    );
    expect(limpio).not.toMatch(/ana|300|a1a1|Pérez/i);
    expect(limpio).toContain("/estudio/cita/[token]");
  });

  it("conserva lo que sirve para corregir", () => {
    const texto =
      'duplicate key value violates unique constraint "members_id" (23505) at src/lib/db/tenant.ts:42';
    expect(limpiarTexto(texto)).toBe(texto);
  });

  it("solo deja pasar los campos previstos", () => {
    const evento = {
      type: undefined,
      event_id: "e",
      message: "hola ana@correo.co",
      user: { email: "ana@correo.co", ip_address: "1.2.3.4" },
      request: { url: "https://x/secreto", cookies: { sb: "secreto" } },
      breadcrumbs: [{ message: "secreto" }],
      extra: { nombre: "secreto" },
      server_name: "secreto",
      tags: { codigo: "cron", otro: "secreto" },
      contexts: {
        nextjs: { router_path: "/[slug]", request_path: "/secreto" },
        response: { cuerpo: "secreto" },
      },
      exception: {
        values: [
          {
            type: "Error",
            value: "x ana@correo.co",
            stacktrace: {
              frames: [
                {
                  filename: "a.ts",
                  lineno: 3,
                  vars: { nombre: "secreto" },
                  context_line: "secreto",
                },
              ],
            },
          },
        ],
      },
    } as unknown as ErrorEvent;
    const limpio = limpiarEvento(evento);
    expect(JSON.stringify(limpio)).not.toMatch(/secreto|ana@|1\.2\.3\.4/);
    expect(limpio).toMatchObject({
      tags: { codigo: "cron" },
      contexts: { nextjs: { router_path: "/[slug]" } },
      exception: {
        values: [{ stacktrace: { frames: [{ filename: "a.ts", lineno: 3 }] } }],
      },
    });
  });
});

describe("datos que salen hacia PostHog", () => {
  const base = {
    uuid: "u",
    timestamp: new Date(0),
    properties: {
      token: "k",
      seccion: "clientes",
      $current_url: "https://x/clientes/1",
      $referrer: "https://x",
      nombre: "Ana",
    },
  };

  it("descarta eventos y propiedades no previstos", () => {
    expect(
      filtrarEvento({ ...base, event: "$pageview" } as CaptureResult),
    ).toBeNull();
    expect(
      filtrarEvento({ ...base, event: "seccion_vista" } as CaptureResult)
        ?.properties,
    ).toEqual({ token: "k", seccion: "clientes", $geoip_disable: true });
  });
});
