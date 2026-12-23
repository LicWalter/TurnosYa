export function CargandoPanel() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 text-sm text-muted-foreground"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="size-4 animate-pulse rounded-full bg-[#087c60] motion-reduce:animate-none"
        />
        Cargando tu panel…
      </div>
    </div>
  );
}

export function CargandoSeccion() {
  return (
    <div role="status" aria-live="polite" className="grid gap-4">
      <div className="h-7 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="h-4 w-64 max-w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="h-36 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      <span className="sr-only">Cargando sección…</span>
    </div>
  );
}
