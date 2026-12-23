import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { Button } from "@/components/ui/button";
import { FormularioCerrarSesion } from "@/features/auth/components/FormularioCerrarSesion";
import { requerirUsuarioActual } from "@/features/auth/queries";
import { ConservarNegocio } from "@/features/negocio/components/ConservarNegocio";
import { obtenerContextoNegocio } from "@/features/negocio/queries";
import { fechaLocalBogota, formatearFechaLocalLegible } from "@/lib/fechas";

export const metadata: Metadata = { title: "Negocio cerrado · TurnoYa" };

async function ContenidoCuenta() {
  const usuario = await requerirUsuarioActual();
  const contexto = await obtenerContextoNegocio(usuario.id);
  if (!contexto?.eliminarDespuesDe) {
    redirect("/agenda");
  }
  const fecha = formatearFechaLocalLegible(
    fechaLocalBogota(contexto.eliminarDespuesDe),
  );
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">
        {contexto.nombreNegocio} está cerrado
      </h1>
      {contexto.rol === "owner" ? (
        <>
          <p>
            Sus datos y tu cuenta se borran el {fecha}. Hasta entonces puedes
            conservarlo; las citas canceladas no vuelven.
          </p>
          <ConservarNegocio />
        </>
      ) : (
        <p>
          El dueño pidió eliminarlo y se borrará el {fecha}. Si crees que es un
          error, habla con esa persona.
        </p>
      )}
      <FormularioCerrarSesion>
        <Button type="submit" variant="outline" className="min-h-11 px-4">
          Cerrar sesión
        </Button>
      </FormularioCerrarSesion>
    </div>
  );
}

export default function CuentaPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-12">
      <Suspense fallback={<CargandoSeccion />}>
        <ContenidoCuenta />
      </Suspense>
    </main>
  );
}
