import type { NextRequest } from "next/server";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import { obtenerContextoNegocio } from "@/features/negocio/queries";
import { consultarAgenda } from "@/features/agenda/queries";
import { esquemaConsultaAgenda } from "@/features/agenda/schemas";

const CABECERAS = { "Cache-Control": "no-store" };

/**
 * Agenda del panel autenticado para una fecha y vista (dia o semana). La
 * sesion se valida con `getUser()`; los datos se leen con RLS y el negocio
 * derivado de la sesion. Sin sesion responde 401 y sin negocio 403.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const parametros = request.nextUrl.searchParams;
  const validado = esquemaConsultaAgenda.safeParse({
    fecha: parametros.get("fecha") ?? undefined,
    vista: parametros.get("vista") ?? undefined,
  });
  if (!validado.success) {
    return Response.json(
      { ok: false, error: "consulta_invalida" },
      { status: 400, headers: CABECERAS },
    );
  }

  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    return Response.json(
      { ok: false, error: "no_autenticado" },
      { status: 401, headers: CABECERAS },
    );
  }
  const contexto = await obtenerContextoNegocio(usuario.id);
  if (!contexto || contexto.eliminarDespuesDe) {
    return Response.json(
      { ok: false, error: "sin_negocio" },
      { status: 403, headers: CABECERAS },
    );
  }

  const agenda = await consultarAgenda(
    usuario.id,
    contexto,
    validado.data.fecha,
    validado.data.vista,
  );
  return Response.json(agenda, { headers: CABECERAS });
}
