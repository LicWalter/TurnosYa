import type { Metadata } from "next";
import { MensajeNoEncontrada } from "@/components/layout/MensajeNoEncontrada";

export const metadata: Metadata = { title: "Página no encontrada · TurnoYa" };

export default function NoEncontrada() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-5 py-12">
      <MensajeNoEncontrada />
    </main>
  );
}
