import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { MarcaFormulario } from "@/features/negocio/components/MarcaFormulario";
import { EliminarNegocio } from "@/features/negocio/components/EliminarNegocio";
import {
  contarCitasFuturas,
  requerirContextoNegocio,
} from "@/features/negocio/queries";
import { PermisoAnalitica } from "@/features/analitica/components/PermisoAnalitica";
import { obtenerConfigAnalitica } from "@/features/analitica/config";
import { AvisosPush } from "@/features/notificaciones/components/AvisosPush";
import { obtenerDerechos } from "@/features/suscripcion/derechos";
import { businesses } from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import { obtenerClavePublicaPush } from "@/lib/push";

async function ContenidoAjustes() {
  const sesion = await requerirContextoNegocio();
  const { usuario, contexto } = sesion;
  if (contexto.rol !== "owner") {
    redirect("/agenda");
  }
  const [{ derechos, color }, citasFuturas] = await Promise.all([
    conUsuario(usuario.id, async (db) => {
      const vigentes = await obtenerDerechos(db, contexto.negocioId);
      const [negocio] = await db
        .select({ color: businesses.colorMarca })
        .from(businesses)
        .where(eq(businesses.id, contexto.negocioId));
      return { derechos: vigentes, color: negocio?.color ?? null };
    }),
    contarCitasFuturas(sesion),
  ]);
  const clavePush = obtenerClavePublicaPush();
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
      {clavePush ? (
        <section className={tarjeta}>
          <h2 className="text-lg font-semibold">Avisos de citas</h2>
          <AvisosPush clavePublica={clavePush} />
        </section>
      ) : null}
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
      <section className={tarjeta}>
        <h2 className="text-lg font-semibold">Privacidad y datos</h2>
        <div className="flex flex-wrap gap-x-5">
          <Link href="/privacidad" className={enlace}>
            Política de privacidad
          </Link>
          <Link href="/terminos" className={enlace}>
            Términos de uso
          </Link>
        </div>
        {obtenerConfigAnalitica(usuario.id) ? (
          <PermisoAnalitica usuarioId={usuario.id} />
        ) : null}
        <EliminarNegocio slug={contexto.slug} citasFuturas={citasFuturas} />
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
