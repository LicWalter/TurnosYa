import type { NextRequest } from "next/server";
import { esSlugPublicoValido } from "@/features/reservas/publico";
import {
  construirClaveLimite,
  obtenerIpCliente,
} from "@/features/reservas/rate-limit";
import { crearReservaPublica } from "@/features/reservas/reserva";
import { esquemaCrearReserva } from "@/features/reservas/schemas";

interface RutaReservaContexto {
  params: Promise<{ slug: string }>;
}

const CABECERAS_BASE = { "Cache-Control": "no-store" };

function respuestaError(
  codigo: string,
  mensaje: string,
  estadoHttp: number,
  extras?: { reintentarEnSegundos?: number },
): Response {
  const cabeceras: Record<string, string> = { ...CABECERAS_BASE };
  if (estadoHttp === 429) {
    const segundos = extras?.reintentarEnSegundos;
    cabeceras["Retry-After"] = String(
      segundos && segundos > 0 ? Math.ceil(segundos) : 60,
    );
  }
  return Response.json(
    {
      ok: false,
      codigo,
      mensaje,
      ...(extras?.reintentarEnSegundos
        ? { reintentarEnSegundos: extras.reintentarEnSegundos }
        : {}),
    },
    { status: estadoHttp, headers: cabeceras },
  );
}

/** Crea una cita pública a través de la RPC transaccional `crear_reserva_publica`. */
export async function POST(
  request: NextRequest,
  { params }: RutaReservaContexto,
): Promise<Response> {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    return respuestaError(
      "negocio_no_encontrado",
      "No encontramos este negocio.",
      404,
    );
  }

  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return respuestaError(
      "solicitud_invalida",
      "Revisa los datos de la reserva e inténtalo de nuevo.",
      400,
    );
  }

  const validado = esquemaCrearReserva.safeParse(cuerpo);
  if (!validado.success) {
    return respuestaError(
      "solicitud_invalida",
      "Revisa los datos de la reserva e inténtalo de nuevo.",
      400,
    );
  }

  const ip = obtenerIpCliente(request.headers);
  const claveLimite = construirClaveLimite(slug, ip);
  const resultado = await crearReservaPublica(slug, validado.data, claveLimite);

  if (!resultado.ok) {
    return respuestaError(
      resultado.codigo,
      resultado.mensaje,
      resultado.estadoHttp,
      { reintentarEnSegundos: resultado.reintentarEnSegundos },
    );
  }

  return Response.json(resultado, {
    status: resultado.repetida ? 200 : 201,
    headers: CABECERAS_BASE,
  });
}
