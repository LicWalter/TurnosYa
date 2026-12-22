import {
  DERECHOS_POR_PLAN,
  PLANES_MVP,
  type DerechosPlan,
  type EstadoSuscripcion,
} from "@/config/planes";
import { formatearFechaHoraBogota } from "@/lib/fechas";
import { cn } from "@/lib/utils";
import type { UsoPlan } from "../queries";

const ETIQUETA_ESTADO: Record<EstadoSuscripcion, string> = {
  prueba: "En prueba",
  activa: "Activa",
  gracia: "Pago pendiente",
  vencida: "Vencida",
  cancelada: "Cancelada",
};

function Medidor({
  etiqueta,
  usado,
  maximo,
}: {
  etiqueta: string;
  usado: number;
  maximo: number | null;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span>{etiqueta}</span>
        <span className="font-medium">
          {maximo === null ? `${usado} · sin límite` : `${usado} de ${maximo}`}
        </span>
      </div>
      {maximo === null ? null : (
        <div
          role="meter"
          aria-label={etiqueta}
          aria-valuemin={0}
          aria-valuemax={maximo}
          aria-valuenow={Math.min(usado, maximo)}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              "h-full rounded-full",
              usado >= maximo ? "bg-destructive" : "bg-[#087c60]",
            )}
            style={{ width: `${Math.min(100, (usado / maximo) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function caracteristicasPlan(derechos: DerechosPlan): string[] {
  return [
    derechos.maxProfesionales === 1
      ? "1 profesional"
      : `Hasta ${derechos.maxProfesionales} profesionales`,
    derechos.maxCitasMes === null
      ? "Citas ilimitadas"
      : `${derechos.maxCitasMes} citas al mes`,
    derechos.canalesRecordatorio.includes("whatsapp")
      ? "Recordatorios por WhatsApp y correo"
      : "Recordatorios por correo",
    ...(derechos.reportesCompletos ? ["Reportes completos"] : []),
    ...(derechos.marcaPersonalizada ? ["Color de tu marca"] : []),
  ];
}

export function ResumenPlan({ uso }: { uso: UsoPlan }) {
  const { suscripcion, derechos, profesionales, citasMes } = uso;
  const contratado = DERECHOS_POR_PLAN[suscripcion.plan];
  const degradado = contratado.plan !== derechos.plan;
  return (
    <div className="grid gap-5">
      <section className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:p-5">
        <div>
          <h2 className="text-lg font-semibold">Plan {derechos.etiqueta}</h2>
          {suscripcion.plan === "gratis" ? null : (
            <p className="mt-1 text-sm text-muted-foreground">
              {ETIQUETA_ESTADO[suscripcion.estado]}
              {suscripcion.periodoActualFin
                ? ` · periodo hasta ${formatearFechaHoraBogota(suscripcion.periodoActualFin)}`
                : ""}
            </p>
          )}
          {degradado ? (
            <p role="status" className="mt-2 text-sm">
              Tu plan {contratado.etiqueta} ya no está vigente, así que aplican
              los límites de {derechos.etiqueta}. No borramos nada de tu
              negocio.
            </p>
          ) : null}
        </div>
        <Medidor
          etiqueta="Profesionales activos"
          usado={profesionales}
          maximo={derechos.maxProfesionales}
        />
        <Medidor
          etiqueta="Citas de este mes"
          usado={citasMes}
          maximo={derechos.maxCitasMes}
        />
      </section>
      <section className="grid gap-3" aria-labelledby="comparar-planes">
        <h2 id="comparar-planes" className="text-lg font-semibold">
          Compara los planes
        </h2>
        <ul className="grid gap-3 lg:grid-cols-3">
          {PLANES_MVP.map((plan) => (
            <li
              key={plan}
              className="rounded-xl border border-border bg-background p-4"
            >
              <h3 className="font-semibold">
                {DERECHOS_POR_PLAN[plan].etiqueta}
                {plan === derechos.plan ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    Tu plan
                  </span>
                ) : null}
              </h3>
              <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
                {caracteristicasPlan(DERECHOS_POR_PLAN[plan]).map((texto) => (
                  <li key={texto}>{texto}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          El cambio de plan en línea aún no está disponible.
        </p>
      </section>
    </div>
  );
}
