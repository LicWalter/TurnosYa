import Link from "next/link";
import { GraficoBarrasDiferido } from "@/components/charts/GraficoBarrasDiferido";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import { topeEje, type Reporte, type TramoIngresos } from "../agregaciones";

function dinero(centavos: number): string {
  return formatearPrecioCop(precioCentavosACop(centavos));
}

function diaCorto(fecha: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${fecha}T00:00:00.000Z`));
}

function etiquetaTramo({ desde, hasta }: TramoIngresos): string {
  return desde === hasta
    ? diaCorto(desde)
    : `${diaCorto(desde)} a ${diaCorto(hasta)}`;
}

function citas(cantidad: number): string {
  return cantidad === 1 ? "1 cita" : `${cantidad} citas`;
}

function Cifra({
  etiqueta,
  valor,
  detalle,
}: {
  etiqueta: string;
  valor: string;
  detalle?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <dt className="text-sm text-muted-foreground">{etiqueta}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">{valor}</dd>
      {detalle ? (
        <dd className="mt-1 text-sm text-muted-foreground">{detalle}</dd>
      ) : null}
    </div>
  );
}

const TARJETA =
  "grid gap-3 rounded-xl border border-border bg-background p-4 sm:p-5";

export function PanelReporte({ reporte }: { reporte: Reporte }) {
  const cerradas = reporte.atendidas + reporte.inasistencias;
  if (cerradas === 0) {
    return (
      <p className={TARJETA}>
        No hay citas cerradas en este periodo. Marca tus citas como atendidas en
        la agenda para ver aquí tus ingresos.
      </p>
    );
  }
  const tope = topeEje(Math.max(...reporte.serie.map((t) => t.centavos)));
  const maximoServicio = reporte.servicios[0]?.centavos ?? 0;
  const porSemana = reporte.serie[0].desde !== reporte.serie[0].hasta;

  return (
    <div className="grid gap-5">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Cifra etiqueta="Ingresos" valor={dinero(reporte.ingresosCentavos)} />
        <Cifra etiqueta="Citas atendidas" valor={String(reporte.atendidas)} />
        <Cifra
          etiqueta="Inasistencia"
          valor={new Intl.NumberFormat("es-CO", {
            style: "percent",
            maximumFractionDigits: 1,
          }).format(reporte.tasaInasistencia ?? 0)}
          detalle={`${reporte.inasistencias} de ${citas(cerradas)}`}
        />
      </dl>

      {tope > 0 ? (
        <section className={TARJETA}>
          <h2 className="text-lg font-semibold">
            Ingresos por {porSemana ? "semana" : "día"}
          </h2>
          <GraficoBarrasDiferido
            titulo={`Ingresos por ${porSemana ? "semana" : "día"}`}
            columnaCategoria={porSemana ? "Semana" : "Día"}
            columnaValor="Ingresos"
            tope={tope}
            textoTope={dinero(tope)}
            barras={reporte.serie.map((tramo) => ({
              clave: tramo.desde,
              corta: diaCorto(tramo.desde),
              larga: etiquetaTramo(tramo),
              valor: tramo.centavos,
              texto: dinero(tramo.centavos),
            }))}
          />
        </section>
      ) : null}

      {reporte.servicios.length > 0 ? (
        <section className={TARJETA}>
          <h2 className="text-lg font-semibold">Ingresos por servicio</h2>
          <ul className="grid gap-4">
            {reporte.servicios.map((servicio) => (
              <li key={servicio.id} className="grid gap-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{servicio.nombre}</span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {dinero(servicio.centavos)}
                  </span>
                </div>
                <div aria-hidden="true" className="h-2">
                  <div
                    className="h-full rounded-r bg-[#087c60]"
                    style={{
                      width: `${maximoServicio > 0 ? (servicio.centavos / maximoServicio) * 100 : 0}%`,
                    }}
                  />
                </div>
                <span className="text-muted-foreground">
                  {citas(servicio.citas)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {reporte.clientes.length > 0 ? (
        <section className={TARJETA}>
          <h2 className="text-lg font-semibold">Clientes frecuentes</h2>
          <ol className="divide-y divide-border">
            {reporte.clientes.map((cliente) => (
              <li key={cliente.id}>
                <Link
                  href={`/clientes/${cliente.id}`}
                  className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="min-w-0 break-words underline underline-offset-4">
                    {cliente.nombre}
                  </span>
                  <span className="shrink-0 text-right text-muted-foreground tabular-nums">
                    {citas(cliente.citas)} · {dinero(cliente.centavos)}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
