"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopiarEnlace({ slug }: { slug: string }) {
  const [estado, setEstado] = useState<"inicial" | "copiado" | "error">(
    "inicial",
  );

  async function copiar() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/${slug}`);
      setEstado("copiado");
    } catch {
      setEstado("error");
    }
  }

  return (
    <div className="mt-2 grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11 px-4" onClick={copiar}>
          Copiar enlace
        </Button>
        <a
          href={`/${slug}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-medium"
        >
          Abrir mi página
        </a>
      </div>
      <p role="status" className="text-sm break-all">
        {estado === "copiado" ? "Enlace copiado." : null}
        {estado === "error"
          ? `No pudimos copiarlo. Tu página es /${slug}.`
          : null}
      </p>
    </div>
  );
}
