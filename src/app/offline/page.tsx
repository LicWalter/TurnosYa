import type { Metadata } from "next";
import { AgendaSinConexion } from "@/features/agenda/components/AgendaSinConexion";

export const metadata: Metadata = {
  title: "Sin conexión · TurnoYa",
  robots: { index: false },
};

export default function OfflinePage() {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-8">
      <AgendaSinConexion />
    </main>
  );
}
