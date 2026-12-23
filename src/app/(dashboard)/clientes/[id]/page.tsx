import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { DetalleCliente } from "@/features/clientes/components/DetalleCliente";
import { consultarDetalleCliente } from "@/features/clientes/queries";
import { esquemaIdCliente } from "@/features/clientes/schemas";
import { requerirContextoNegocio } from "@/features/negocio/queries";

interface ClienteDetallePageProps {
  params: Promise<{ id: string }>;
}

async function ContenidoDetalleCliente({ params }: ClienteDetallePageProps) {
  const { id } = await params;
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    redirect("/agenda");
  }

  const validado = esquemaIdCliente.safeParse(id);
  if (!validado.success) {
    notFound();
  }

  const detalle = await consultarDetalleCliente(
    usuario.id,
    contexto,
    validado.data,
  );
  if (!detalle) {
    notFound();
  }

  return (
    <DetalleCliente cliente={detalle.cliente} historial={detalle.historial} />
  );
}

export default function ClienteDetallePage({
  params,
}: ClienteDetallePageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoDetalleCliente params={params} />
    </Suspense>
  );
}
