import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Página no encontrada · TurnoYa" };

export default function NoEncontrada() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-5 py-12">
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
    </main>
  );
}
