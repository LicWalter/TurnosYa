import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { PlaceholderSeccion } from "@/components/layout/PlaceholderSeccion";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoAjustes() {
  await requerirContextoNegocio();
  return (
    <PlaceholderSeccion
      titulo="Ajustes"
      descripcion="Aquí configurarás los datos, la marca y las preferencias de tu negocio."
    />
  );
}

export default function AjustesPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoAjustes />
    </Suspense>
  );
}
