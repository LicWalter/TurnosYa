import {
  generarIcsCita,
  nombreArchivoIcs,
} from "@/features/reservas/calendario";
import { obtenerCitaPublicaParaCalendario } from "@/features/reservas/reserva";
import { normalizarTokenConfirmacion } from "@/features/reservas/schemas";

interface RutaCalendarioContexto {
  params: Promise<{ token: string }>;
}

/** Descarga el archivo `.ics` de la cita asociada al token opaco. */
export async function GET(
  _request: Request,
  { params }: RutaCalendarioContexto,
): Promise<Response> {
  const cabecerasNoStore = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
  const { token } = await params;
  const tokenNormalizado = normalizarTokenConfirmacion(token);
  if (!tokenNormalizado) {
    return Response.json(
      { error: "no_encontrado" },
      { status: 404, headers: cabecerasNoStore },
    );
  }

  const cita = await obtenerCitaPublicaParaCalendario(tokenNormalizado);
  if (!cita) {
    return Response.json(
      { error: "no_encontrado" },
      { status: 404, headers: cabecerasNoStore },
    );
  }

  let contenido: string;
  try {
    contenido = generarIcsCita(cita, { token: tokenNormalizado });
  } catch {
    return Response.json(
      { error: "calendario_no_disponible" },
      { status: 500, headers: cabecerasNoStore },
    );
  }

  return new Response(contenido, {
    status: 200,
    headers: {
      ...cabecerasNoStore,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombreArchivoIcs(cita.negocio.slug)}"`,
    },
  });
}
