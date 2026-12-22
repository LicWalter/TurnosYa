import { DERECHOS_POR_PLAN, PLANES_MVP } from "@/config/planes";
import { PRECIO_MENSUAL_COP } from "@/config/precios";
import { formatearPrecioCop } from "@/features/servicios/precio";
import { caracteristicasPlan } from "@/features/suscripcion/components/ResumenPlan";

export function TablaPlanes() {
  return (
    <ul className="grid gap-4 lg:grid-cols-3">
      {PLANES_MVP.map((plan) => (
        <li
          key={plan}
          className="rounded-2xl border border-[#d3e5dc] bg-white p-5"
        >
          <h2 className="text-lg font-semibold">
            {DERECHOS_POR_PLAN[plan].etiqueta}
          </h2>
          <p className="mt-2">
            <span className="text-3xl font-bold tracking-tight">
              {formatearPrecioCop(PRECIO_MENSUAL_COP[plan])}
            </span>{" "}
            <span className="text-sm text-[#41635b]">al mes</span>
          </p>
          <ul className="mt-4 grid gap-2 text-sm">
            {caracteristicasPlan(DERECHOS_POR_PLAN[plan]).map((texto) => (
              <li key={texto}>{texto}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
