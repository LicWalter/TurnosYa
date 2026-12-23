import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PasoConfiguracion } from "../pasos";
import { CopiarEnlace } from "./CopiarEnlace";

export function GuiaInicio({
  pasos,
  slug,
}: {
  pasos: readonly PasoConfiguracion[];
  slug: string;
}) {
  const hechos = pasos.filter((paso) => paso.hecho).length;
  const siguiente = pasos.find((paso) => !paso.hecho)?.clave;
  return (
    <section
      aria-labelledby="guia-titulo"
      className="mb-4 rounded-xl border border-border bg-background p-4 sm:p-5"
    >
      <h2 id="guia-titulo" className="text-lg font-semibold">
        Deja listo tu negocio
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {hechos} de {pasos.length} pasos listos
      </p>
      <ol className="mt-3 divide-y divide-border">
        {pasos.map((paso) => (
          <li key={paso.clave} className="flex gap-3 py-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border",
                paso.hecho
                  ? "border-[#087c60] bg-[#087c60] text-white"
                  : "border-border",
              )}
            >
              {paso.hecho ? <Check className="size-4" /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {paso.titulo}
                {paso.hecho ? <span className="sr-only"> (listo)</span> : null}
              </p>
              {paso.clave === siguiente ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    {paso.detalle}
                  </p>
                  {paso.href ? (
                    <Link
                      href={paso.href}
                      className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
                    >
                      Hacer este paso
                    </Link>
                  ) : (
                    <CopiarEnlace slug={slug} />
                  )}
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
