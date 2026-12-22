import Link from "next/link";

export function MensajeNoEncontrada() {
  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">
        No encontramos esta página
      </h1>
      <p className="text-muted-foreground">
        Revisa que el enlace esté completo. Si te lo compartió un negocio,
        pídele que te lo envíe de nuevo.
      </p>
      <Link
        href="/"
        className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
      >
        Ir al inicio
      </Link>
    </div>
  );
}
