"use client";

import { useQuery } from "@tanstack/react-query";
import type { RespuestaDisponibilidadPublica } from "../types";

export interface ParametrosDisponibilidadPublica {
  slug: string;
  servicioId: string | null;
  miembroId: string | null;
  desde: string;
  hasta: string;
}

async function consultarDisponibilidad(
  parametros: ParametrosDisponibilidadPublica,
  signal: AbortSignal,
): Promise<RespuestaDisponibilidadPublica> {
  const busqueda = new URLSearchParams({
    servicioId: parametros.servicioId ?? "",
    desde: parametros.desde,
    hasta: parametros.hasta,
  });
  if (parametros.miembroId) {
    busqueda.set("miembroId", parametros.miembroId);
  }

  const respuesta = await fetch(
    `/api/publico/${encodeURIComponent(parametros.slug)}/disponibilidad?${busqueda.toString()}`,
    { signal },
  );
  if (!respuesta.ok) {
    if (respuesta.status === 404) {
      throw new Error("El servicio ya no está disponible.");
    }
    if (respuesta.status === 400) {
      throw new Error("Revisa las fechas seleccionadas.");
    }
    throw new Error("No pudimos cargar los horarios. Intenta de nuevo.");
  }
  return (await respuesta.json()) as RespuestaDisponibilidadPublica;
}

/**
 * Consulta la disponibilidad pública de un servicio en un rango de fechas
 * locales. La clave incluye servicio, profesional y rango para reutilizar la
 * caché solo cuando la consulta es idéntica.
 */
export function useDisponibilidad(
  parametros: ParametrosDisponibilidadPublica,
  habilitado: boolean,
) {
  return useQuery({
    queryKey: [
      "disponibilidad-publica",
      parametros.slug,
      parametros.servicioId,
      parametros.miembroId,
      parametros.desde,
      parametros.hasta,
    ],
    enabled: habilitado && Boolean(parametros.servicioId),
    queryFn: ({ signal }) => consultarDisponibilidad(parametros, signal),
  });
}
