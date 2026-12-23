import { registrarFallo } from "@/lib/observabilidad/servidor";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import { obtenerContextoNegocio } from "@/features/negocio/queries";
import {
  esquemaPlanPago,
  suscribir,
} from "@/features/suscripcion/pagos/servicio";
import { crearAdaptadorPagos, obtenerConfigPagos } from "@/lib/pagos";
import { obtenerUrlApp } from "@/lib/supabase/config";

const esquema = z.object({
  plan: esquemaPlanPago,
  payment_source_token: z.string().min(1).max(200),
  aceptaTerminos: z.string().min(1).max(4000),
  aceptaDatos: z.string().min(1).max(4000),
});

function volver(ruta: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${obtenerUrlApp()}${ruta}`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Recibe el formulario que envía el widget de Wompi con la tarjeta ya
 * tokenizada: TurnoYa nunca ve el número. Al no ser una Server Action, el
 * origen se comprueba aquí.
 */
export async function POST(request: NextRequest): Promise<Response> {
  if (request.headers.get("origin") !== new URL(obtenerUrlApp()).origin) {
    return Response.json({ ok: false, error: "origen" }, { status: 403 });
  }
  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    return volver("/login");
  }
  const contexto = await obtenerContextoNegocio(usuario.id);
  if (!contexto || contexto.eliminarDespuesDe || contexto.rol !== "owner") {
    return volver("/agenda");
  }
  const config = obtenerConfigPagos();
  const formulario = await request.formData().catch(() => null);
  const datos = esquema.safeParse(
    formulario ? Object.fromEntries(formulario) : null,
  );
  if (!config || !datos.success || !usuario.email) {
    return volver("/ajustes/plan?pago=error");
  }
  let resultado: string;
  try {
    resultado = await suscribir(
      {
        negocioId: contexto.negocioId,
        correo: usuario.email,
        plan: datos.data.plan,
        token: datos.data.payment_source_token,
        aceptaTerminos: datos.data.aceptaTerminos,
        aceptaDatos: datos.data.aceptaDatos,
      },
      crearAdaptadorPagos(config),
    );
  } catch (error) {
    registrarFallo("pago_tarjeta", error);
    resultado = "error";
  }
  return volver(`/ajustes/plan?pago=${resultado}`);
}
