import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { MarcaFormulario } from "@/features/negocio/components/MarcaFormulario";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { obtenerDerechos } from "@/features/suscripcion/derechos";
import { businesses } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";

async function ContenidoAjustes() {
  const { usuario, contexto } = await requerirContextoNegocio();
  if (contexto.rol !== "owner") {
    redirect("/agenda");
  }
  const { derechos, color } = await conUsuario(usuario.id, async (db) => {
    const vigentes = await obtenerDerechos(db, contexto.negocioId);
    const [negocio] = await db
      .select({ color: businesses.colorMarca })
      .from(businesses)
      .where(eq(businesses.id, contexto.negocioId));
    return { derechos: vigentes, color: negocio?.color ?? null };
  });
  const tarjeta =
    "grid gap-3 rounded-xl border border-border bg-background p-4 sm:p-5";
  const enlace =
    "inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4";

  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Ajustes</h1>
      <section className={tarjeta}>
        <h2 className="text-lg font-semibold">Tu plan: {derechos.etiqueta}</h2>
        <Link href="/ajustes/plan" className={enlace}>
          Ver plan y uso
        </Link>
      </section>
      <section className={tarjeta}>
        <h2 className="text-lg font-semibold">Marca</h2>
        {derechos.marcaPersonalizada ? (
          <MarcaFormulario color={color} />
        ) : (
          <p className="text-sm text-muted-foreground">
            El color de tu marca en la página pública está incluido en el plan
            Pro.
          </p>
        )}
      </section>
    </div>
  );
}

export default function AjustesPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoAjustes />
    </Suspense>
  );
}
