import type { Metadata } from "next";
import { EnlaceAccion } from "@/features/marketing/components/EnlaceAccion";
import { TablaPlanes } from "@/features/marketing/components/TablaPlanes";
import { obtenerConfigPagos } from "@/lib/pagos";

export const metadata: Metadata = {
  title: "Precios de TurnoYa",
  description:
    "Plan Gratis con 30 citas al mes, y planes Básico y Pro para equipos.",
};

export default function PreciosPage() {
  return (
    <div className="pt-8 lg:pt-14">
      <h1 className="text-4xl font-bold tracking-[-0.03em]">Precios</h1>
      <p className="mt-3 mb-8 max-w-prose text-lg text-[#41635b]">
        {obtenerConfigPagos()
          ? "Puedes empezar en Gratis y quedarte ahí. Básico y Pro se prueban 14 días sin tarjeta y se cancelan cuando quieras."
          : "Puedes empezar en Gratis y quedarte ahí. Los planes pagos aún no se contratan en línea; sus precios son los previstos y pueden cambiar antes de abrirlos."}
      </p>
      <TablaPlanes />
      <dl className="mt-12 grid max-w-3xl gap-6">
        <div>
          <dt className="font-semibold">¿Quién cuenta como profesional?</dt>
          <dd className="mt-1 text-[#41635b]">
            Cada persona activa que atiende citas, incluido tú si atiendes.
            Quien solo administra no ocupa cupo.
          </dd>
        </div>
        <div>
          <dt className="font-semibold">¿Qué pasa al llegar a 30 citas?</dt>
          <dd className="mt-1 text-[#41635b]">
            En Gratis, tu página deja de recibir reservas hasta el mes
            siguiente. Las canceladas no cuentan y tus citas ya agendadas siguen
            igual.
          </dd>
        </div>
      </dl>
      <div className="mt-10">
        <EnlaceAccion href="/registro">Crear mi negocio gratis</EnlaceAccion>
      </div>
    </div>
  );
}
