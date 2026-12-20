import { NextRequest } from "next/server";
import {
  esSlugPublicoValido,
  obtenerDisponibilidadPublica,
} from "@/features/reservas/publico";
import { esquemaConsultaDisponibilidad } from "@/features/reservas/schemas";

interface RutaDisponibilidadContexto {
  params: Promise<{ slug: string }>;
}

export async function GET(
  request: NextRequest,
  { params }: RutaDisponibilidadContexto,
): Promise<Response> {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    return Response.json({ error: "no_encontrado" }, { status: 404 });
  }

  const parametros = request.nextUrl.searchParams;
  const miembroId = parametros.get("miembroId") ?? undefined;
  const validado = esquemaConsultaDisponibilidad.safeParse({
    servicioId: parametros.get("servicioId") ?? undefined,
    miembroId: miembroId && miembroId.length > 0 ? miembroId : undefined,
    desde: parametros.get("desde") ?? undefined,
    hasta: parametros.get("hasta") ?? undefined,
  });
  if (!validado.success) {
    return Response.json(
      {
        error: "consulta_invalida",
        mensaje: "Revisa el servicio y las fechas seleccionadas.",
      },
      { status: 400 },
    );
  }

  const datos = await obtenerDisponibilidadPublica(slug, validado.data);
  if (!datos) {
    return Response.json({ error: "no_encontrado" }, { status: 404 });
  }

  return Response.json(datos, {
    headers: { "Cache-Control": "no-store" },
  });
}
