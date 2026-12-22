"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPagina({ retry }: { retry: () => void }) {
  return (
    <div
      role="alert"
      className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-start justify-center gap-3 px-5 py-12"
    >
      <h1 className="text-2xl font-semibold tracking-tight">
        No pudimos cargar esta página
      </h1>
      <p className="text-muted-foreground">
        Revisa tu conexión y vuelve a intentar. Tus datos no se perdieron.
      </p>
      <Button type="button" className="min-h-11 px-4" onClick={retry}>
        Intentar de nuevo
      </Button>
    </div>
  );
}
