import Link from "next/link";
import {
  ArrowLeft,
  History,
  Mail,
  Phone,
  StickyNote,
  UserRound,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  CLASE_ESTADO_AGENDA,
  ETIQUETA_ESTADO_AGENDA,
} from "@/features/agenda/estado";
import {
  formatearFechaHoraBogota,
  formatearRangoHorarioBogota,
} from "@/lib/fechas";
import { cn } from "@/lib/utils";
import {
  formatearTelefonoCliente,
  precioVisibleCitaHistorial,
  textoCantidadCitas,
} from "../formato";
import type { ClienteDetalle, CitaHistorial } from "../types";
import { EliminarDatosCliente } from "./EliminarDatosCliente";
import { FormularioNotasCliente } from "./FormularioNotasCliente";

interface DetalleClienteProps {
  cliente: ClienteDetalle;
  historial: CitaHistorial[];
}

/** Detalle de un cliente con contacto, notas privadas e historial de citas. */
export function DetalleCliente({ cliente, historial }: DetalleClienteProps) {
  const telefonoVisible = cliente.telefono
    ? formatearTelefonoCliente(cliente.telefono)
    : "";
  const registrado = formatearFechaHoraBogota(new Date(cliente.creadoEn));

  return (
    <div className="grid gap-5" data-testid="detalle-cliente">
      <div className="min-w-0">
        <Link
          href="/clientes"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[#075c47] underline-offset-4 hover:underline dark:text-[#8fe0c8]"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver a clientes
        </Link>
        <h1
          className="mt-1 text-2xl font-semibold tracking-tight break-words"
          data-testid="cliente-nombre"
        >
          {cliente.nombre}
        </h1>
      </div>

      {cliente.anonimizado ? (
        <Alert>
          <AlertTitle>Eliminaste los datos de este cliente</AlertTitle>
          <AlertDescription>
            Solo quedan sus citas, sin nombre ni contacto.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Datos de contacto</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <p className="flex min-w-0 items-start gap-2 break-words">
                <Phone className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span data-testid="cliente-telefono">{telefonoVisible}</span>
              </p>
              <p className="flex min-w-0 items-start gap-2 break-all">
                <Mail className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span data-testid="cliente-correo">
                  {cliente.correo ?? "Sin correo registrado"}
                </span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                  Datos personales:{" "}
                  {cliente.autorizaDatos ? "Autoriza" : "No autoriza"}
                </span>
                <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                  WhatsApp:{" "}
                  {cliente.autorizaWhatsapp ? "Autoriza" : "No autoriza"}
                </span>
              </div>
              {registrado ? (
                <p className="text-xs text-muted-foreground">
                  Registrado en tu negocio: {registrado}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <StickyNote className="size-4 shrink-0" aria-hidden="true" />
                  Notas privadas
                </h2>
              </CardTitle>
              <CardDescription>
                Guarda preferencias o detalles de atención. Estas notas solo las
                ves tú y no aparecen en la página pública.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormularioNotasCliente
                clienteId={cliente.id}
                notasIniciales={cliente.notas}
              />
            </CardContent>
          </Card>
        </>
      )}

      <section aria-labelledby="titulo-historial" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="titulo-historial"
            className="flex items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <History className="size-5 shrink-0" aria-hidden="true" />
            Historial de citas
          </h2>
          <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
            {textoCantidadCitas(historial.length)}
          </span>
        </div>

        {historial.length === 0 ? (
          <Alert>
            <AlertTitle>Aún no hay citas</AlertTitle>
            <AlertDescription>
              Este cliente todavía no tiene citas registradas en tu negocio.
            </AlertDescription>
          </Alert>
        ) : (
          <ul
            aria-label="Citas del cliente"
            className="grid gap-3"
            data-testid="historial-citas"
          >
            {historial.map((cita) => {
              const rango = formatearRangoHorarioBogota(
                new Date(cita.inicio),
                new Date(cita.fin),
              );
              const precio = precioVisibleCitaHistorial(cita);

              return (
                <li
                  key={cita.id}
                  data-testid="historial-cita"
                  data-estado={cita.estado}
                >
                  <Card className="min-w-0">
                    <CardContent className="grid gap-3">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold break-words">
                            {rango}
                          </p>
                          <p className="mt-1 text-sm font-medium break-words">
                            {cita.servicioNombre}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium",
                            CLASE_ESTADO_AGENDA[cita.estado],
                          )}
                        >
                          {ETIQUETA_ESTADO_AGENDA[cita.estado]}
                        </span>
                      </div>
                      <div className="grid gap-1 text-sm text-muted-foreground">
                        <p className="flex items-start gap-1.5 break-words">
                          <UserRound
                            className="mt-0.5 size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{cita.profesionalNombre}</span>
                        </p>
                        <p className="text-xs break-words">
                          {cita.duracionMin} min · {precio.etiqueta}:{" "}
                          {precio.valor}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {cliente.anonimizado ? null : (
        <EliminarDatosCliente clienteId={cliente.id} />
      )}

      <div>
        <Link
          href="/clientes"
          className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
        >
          Volver a clientes
        </Link>
      </div>
    </div>
  );
}
