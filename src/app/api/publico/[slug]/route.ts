import {
  esSlugPublicoValido,
  obtenerNegocioPublico,
} from "@/features/reservas/publico";

interface RutaPublicaContexto {
  params: Promise<{ slug: string }>;
}

export async function GET(
  _request: Request,
  { params }: RutaPublicaContexto,
): Promise<Response> {
  const { slug } = await params;
  if (!esSlugPublicoValido(slug)) {
    return Response.json({ error: "no_encontrado" }, { status: 404 });
  }

  const datos = await obtenerNegocioPublico(slug);
  if (!datos) {
    return Response.json({ error: "no_encontrado" }, { status: 404 });
  }

  return Response.json(datos, {
    headers: { "Cache-Control": "no-store" },
  });
}
