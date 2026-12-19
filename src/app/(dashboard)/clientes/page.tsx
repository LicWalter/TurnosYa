import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { PlaceholderSeccion } from "@/components/layout/PlaceholderSeccion";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoClientes() {
  await requerirContextoNegocio();
  return (
    <PlaceholderSeccion
      titulo="Clientes"
      descripcion="Aquí consultarás a tus clientes, su historial de citas y tus notas."
    />
  );
}

export default function ClientesPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoClientes />
    </Suspense>
  );
}
