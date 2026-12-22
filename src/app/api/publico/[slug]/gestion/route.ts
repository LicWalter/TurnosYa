import type { NextRequest } from "next/server";
import {
  errorGestion,
  esquemaAccionGestion,
  gestionarCita,
  type ResultadoGestion,
} from "@/features/reservas/gestion";
import {
  construirClaveLimite,
  obtenerIpCliente,
} from "@/features/reservas/rate-limit";

function responder(resultado: ResultadoGestion): Response {
  const cabeceras: Record<string, string> = { "Cache-Control": "no-store" };
  if (resultado.ok) {
    return Response.json(resultado, { headers: cabeceras });
  }
  const { estadoHttp, ...cuerpo } = resultado;
  if (estadoHttp === 429) {
    cabeceras["Retry-After"] = String(resultado.reintentarEnSegundos ?? 60);
  }
  return Response.json(cuerpo, { status: estadoHttp, headers: cabeceras });
}

/**
 * Cancela o reprograma una cita con el token del enlace. El token viaja en el
 * cuerpo para que no quede en los registros de acceso.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return responder(errorGestion("datos_invalidos"));
  }
  const validado = esquemaAccionGestion.safeParse(cuerpo);
  if (!validado.success) {
    return responder(errorGestion("datos_invalidos"));
  }
  const clave = construirClaveLimite(
    slug,
    obtenerIpCliente(request.headers),
    "gestion",
  );
  return responder(await gestionarCita(slug, validado.data, clave));
}
