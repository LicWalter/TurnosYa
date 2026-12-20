import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { GestionHorarios } from "@/features/horarios/components/GestionHorarios";
import { obtenerResumenHorarios } from "@/features/horarios/queries";
import { esquemaMiembroId } from "@/features/horarios/schemas";

interface HorariosPageProps {
  params: Promise<{ memberId: string }>;
}

async function ContenidoHorarios({ params }: HorariosPageProps) {
  const { memberId } = await params;
  const validado = esquemaMiembroId.safeParse(memberId);
  if (!validado.success) {
    notFound();
  }

  const resumen = await obtenerResumenHorarios(validado.data);
  if (!resumen) {
    notFound();
  }

  return <GestionHorarios resumenInicial={resumen} />;
}

export default function HorariosPage({ params }: HorariosPageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoHorarios params={params} />
    </Suspense>
  );
}
