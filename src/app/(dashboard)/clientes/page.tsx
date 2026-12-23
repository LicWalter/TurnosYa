import { Suspense } from "react";
import { redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { ListaClientes } from "@/features/clientes/components/ListaClientes";
import { consultarClientes } from "@/features/clientes/queries";
import {
  BUSQUEDA_CLIENTE_MAX,
  esquemaBusquedaClientes,
} from "@/features/clientes/schemas";
import { requerirContextoNegocio } from "@/features/negocio/queries";

interface ClientesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function ContenidoClientes({ searchParams }: ClientesPageProps) {
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    redirect("/agenda");
  }

  const parametros = await searchParams;
  const qParam =
    typeof parametros.q === "string"
      ? parametros.q.slice(0, BUSQUEDA_CLIENTE_MAX)
      : "";
  const validado = esquemaBusquedaClientes.safeParse({ q: qParam });
  const busqueda = validado.success ? (validado.data.q ?? "") : "";
  const clientes = await consultarClientes(usuario.id, contexto, busqueda);

  return <ListaClientes clientes={clientes} busqueda={busqueda} />;
}

export default function ClientesPage({ searchParams }: ClientesPageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoClientes searchParams={searchParams} />
    </Suspense>
  );
}
