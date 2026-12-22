import { ChevronDown } from "lucide-react";
import {
  DERECHOS_POR_PLAN,
  DIAS_GRACIA,
  type EstadoSuscripcion,
  type Plan,
} from "@/config/planes";
import { PRECIO_MENSUAL_COP } from "@/config/precios";
import { formatearPrecioCop } from "@/features/servicios/precio";
import { formatearFechaHoraBogota } from "@/lib/fechas";
import {
  crearAdaptadorPagos,
  obtenerConfigPagos,
  TOKEN_PRUEBA_APROBADO,
  TOKEN_PRUEBA_RECHAZADO,
} from "@/lib/pagos";
import type { SuscripcionVigente } from "../../derechos";
import type { EstadoPagos } from "../queries";
import { BotonPrueba, CancelarPlan } from "./AccionesPlan";
import { FormularioTarjeta } from "./FormularioTarjeta";

const AVISOS: Record<string, string> = {
  aprobado: "Pago aprobado. Tu plan ya está activo.",
  programado: "Tarjeta guardada. Cobraremos al terminar el periodo actual.",
  pendiente:
    "Estamos confirmando el pago. Recarga esta página en unos minutos.",
  rechazado: "El banco no aprobó el pago. Prueba con otra tarjeta.",
  tarjeta_rechazada: "No pudimos guardar la tarjeta. Revisa los datos.",
  error: "No pudimos completar el pago. Inténtalo de nuevo.",
};

const ESTADO_PAGO: Record<string, string> = {
  pendiente: "En proceso",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
  error: "Con error",
  anulado: "Devuelto",
};

const PLANES_PAGOS = ["basico", "pro"] as const;

/** Qué pasará con el plan, en una frase. */
export function describirRenovacion(
  { plan, estado, periodoActualFin }: SuscripcionVigente,
  {
    tieneTarjeta,
    planSiguiente,
  }: Pick<EstadoPagos, "tieneTarjeta" | "planSiguiente">,
): string | null {
  if (plan === "gratis" || !periodoActualFin || estado === "vencida") {
    return null;
  }
  const fecha = formatearFechaHoraBogota(periodoActualFin);
  if (estado === "cancelada") {
    return `Cancelaste la renovación. Tu plan llega hasta el ${fecha}.`;
  }
  if (estado === "gracia") {
    return `No pudimos cobrar la renovación. Lo intentamos una vez al día y tu plan sigue ${DIAS_GRACIA} días después del ${fecha}. Puedes cambiar la tarjeta aquí.`;
  }
  if (!tieneTarjeta) {
    return `Tu prueba termina el ${fecha}. Agrega una tarjeta para seguir; si no, pasas a Gratis sin perder datos.`;
  }
  const siguiente = (planSiguiente ?? plan) as Plan;
  return `El ${fecha} cobraremos ${formatearPrecioCop(PRECIO_MENSUAL_COP[siguiente])} por un mes de ${DERECHOS_POR_PLAN[siguiente].etiqueta}.`;
}

const RENOVABLES: readonly EstadoSuscripcion[] = ["prueba", "activa", "gracia"];

export async function PanelPago({
  suscripcion,
  estado,
  aviso,
}: {
  suscripcion: SuscripcionVigente;
  estado: EstadoPagos;
  aviso?: string;
}) {
  const config = obtenerConfigPagos();
  if (!config) {
    return (
      <p className="text-sm text-muted-foreground">
        El cambio de plan en línea aún no está disponible.
      </p>
    );
  }
  const aceptacion = await crearAdaptadorPagos(config).obtenerAceptacion();
  const renovacion = describirRenovacion(suscripcion, estado);
  const cancelable =
    suscripcion.plan !== "gratis" &&
    suscripcion.periodoActualFin !== null &&
    RENOVABLES.includes(suscripcion.estado);
  const textoAviso =
    aviso && Object.hasOwn(AVISOS, aviso) ? AVISOS[aviso] : null;

  return (
    <section
      className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:p-5"
      aria-labelledby="pago-plan"
    >
      <h2 id="pago-plan" className="text-lg font-semibold">
        Cambiar o pagar tu plan
      </h2>
      {textoAviso ? (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          {textoAviso}
        </p>
      ) : null}
      {renovacion ? <p className="text-sm">{renovacion}</p> : null}

      {PLANES_PAGOS.map((plan) => {
        const { etiqueta } = DERECHOS_POR_PLAN[plan];
        const precio = formatearPrecioCop(PRECIO_MENSUAL_COP[plan]);
        const actual = suscripcion.plan === plan && cancelable;
        return (
          <details
            key={plan}
            className="group rounded-lg border border-border p-3"
          >
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-medium">
              {actual
                ? `${etiqueta}: ${estado.tieneTarjeta ? "cambiar tarjeta" : "agregar tarjeta"}`
                : `${etiqueta}, ${precio} al mes`}
              <ChevronDown
                className="size-5 shrink-0 group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-3 grid gap-4">
              {estado.pruebaDisponible ? (
                <>
                  <BotonPrueba plan={plan} etiqueta={etiqueta} />
                  <p className="text-sm text-muted-foreground">
                    Sin tarjeta y una sola vez. También puedes pagar desde hoy:
                  </p>
                </>
              ) : null}
              <p className="text-sm">
                {precio} al mes con tarjeta. Se renueva cada mes hasta que lo
                canceles aquí mismo.
                {suscripcion.estado === "activa" && cancelable && !actual
                  ? " Empieza en tu próxima renovación; hasta entonces sigues con tu plan actual."
                  : ""}
              </p>
              {aceptacion ? (
                <FormularioTarjeta
                  plan={plan}
                  etiquetaBoton={`Tarjeta para ${etiqueta}`}
                  llavePublica={config.llavePublica}
                  aceptacion={aceptacion}
                  tokensPrueba={
                    config.modoPrueba
                      ? {
                          aprobado: TOKEN_PRUEBA_APROBADO,
                          rechazado: TOKEN_PRUEBA_RECHAZADO,
                        }
                      : null
                  }
                />
              ) : (
                <p role="alert" className="text-sm">
                  Wompi no responde en este momento. Inténtalo más tarde.
                </p>
              )}
            </div>
          </details>
        );
      })}

      {cancelable && suscripcion.periodoActualFin ? (
        <CancelarPlan
          hasta={
            suscripcion.estado === "gracia"
              ? "Tu plan termina hoy."
              : `Tu plan sigue hasta el ${formatearFechaHoraBogota(suscripcion.periodoActualFin)}.`
          }
        />
      ) : null}

      {estado.pagos.length > 0 ? (
        <div>
          <h3 className="font-medium">Pagos</h3>
          <ul className="mt-2 divide-y divide-border text-sm">
            {estado.pagos.map((pago) => (
              <li
                key={pago.id}
                className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2"
              >
                <span>
                  {DERECHOS_POR_PLAN[pago.plan as Plan].etiqueta} ·{" "}
                  {formatearFechaHoraBogota(pago.creadoEn)}
                </span>
                <span>
                  {formatearPrecioCop(pago.montoCentavos / 100)} ·{" "}
                  {ESTADO_PAGO[pago.estado] ?? pago.estado}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
