"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatearPrecioCop,
  precioCentavosACop,
} from "@/features/servicios/precio";
import {
  fechaLocalBogota,
  fechaUtcAInputLocalBogota,
  formatearFechaLocalLegible,
  formatearRangoHorarioBogota,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import { useDisponibilidad } from "../hooks/useDisponibilidad";
import {
  esquemaDatosClienteReserva,
  type DatosClienteReserva,
} from "../schemas";
import type {
  ErrorReservaPublica,
  HuecoPublico,
  NegocioPublico,
  ProfesionalPublico,
  ReservaPublicaCreada,
  ServicioPublico,
} from "../types";

type Paso = "servicio" | "profesional" | "dia" | "hora" | "resumen";

const ETIQUETA_PASO: Record<Paso, string> = {
  servicio: "Servicio",
  profesional: "Profesional",
  dia: "Día",
  hora: "Hora",
  resumen: "Resumen",
};

const ORDEN_PASOS: readonly Paso[] = [
  "servicio",
  "profesional",
  "dia",
  "hora",
  "resumen",
];

const DIAS_CONSULTA = 14;
const OPCION_BOTON =
  "min-h-11 w-full rounded-lg border border-border bg-background px-4 py-3 text-left text-sm transition-colors hover:bg-muted focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const CAMPO_CHECKBOX =
  "mt-0.5 size-5 shrink-0 rounded border-input accent-[#087c60] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

type RespuestaApiReserva = ReservaPublicaCreada | ErrorReservaPublica;

interface ErrorReservaVista {
  codigo: ErrorReservaPublica["codigo"];
  mensaje: string;
}

function horaDesdeIso(iso: string): string {
  return fechaUtcAInputLocalBogota(new Date(iso)).slice(11);
}

function descripcionDuracion(minutos: number): string {
  if (minutos < 60) {
    return `${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

function generarIdempotencia(): string {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function esConflictoDeHorario(codigo: string): boolean {
  return (
    codigo === "conflicto_horario" ||
    codigo === "horario_no_disponible" ||
    codigo === "profesional_no_disponible"
  );
}

export interface ReservaWizardProps {
  slug: string;
  negocio: NegocioPublico;
  servicios: readonly ServicioPublico[];
  profesionales: readonly ProfesionalPublico[];
  servicioInicialId?: string | null;
}

export function ReservaWizard({
  slug,
  negocio,
  servicios,
  profesionales,
  servicioInicialId = null,
}: ReservaWizardProps) {
  const router = useRouter();
  const servicioInicial = servicios.find(
    (servicio) => servicio.id === servicioInicialId,
  );
  const [paso, setPaso] = useState<Paso>(
    servicioInicial ? "profesional" : "servicio",
  );
  const [servicioId, setServicioId] = useState<string | null>(
    servicioInicial?.id ?? null,
  );
  const [miembroId, setMiembroId] = useState<string | null>(null);
  const [fecha, setFecha] = useState<string | null>(null);
  const [hueco, setHueco] = useState<HuecoPublico | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [errorReserva, setErrorReserva] = useState<ErrorReservaVista | null>(
    null,
  );
  const [idempotencia, setIdempotencia] = useState<string | null>(null);

  const form = useForm<DatosClienteReserva>({
    resolver: zodResolver(esquemaDatosClienteReserva),
    defaultValues: {
      nombre: "",
      telefono: "",
      correo: "",
      autorizaDatos: false,
      autorizaWhatsapp: false,
    },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = form;

  const rango = useMemo(() => {
    const hoy = fechaLocalBogota(new Date());
    const hasta = hoy ? sumarDiasFechaLocal(hoy, DIAS_CONSULTA) : null;
    return { desde: hoy, hasta: hasta ?? hoy };
  }, []);

  const servicio = servicios.find((item) => item.id === servicioId) ?? null;
  const profesional = miembroId
    ? (profesionales.find((item) => item.id === miembroId) ?? null)
    : null;
  const consultaHabilitada =
    paso === "dia" || paso === "hora" || paso === "resumen";
  const disponibilidad = useDisponibilidad(
    {
      slug,
      servicioId,
      miembroId,
      desde: rango.desde,
      hasta: rango.hasta,
    },
    consultaHabilitada,
  );

  const profesionalesDelServicio = servicioId
    ? profesionales.filter((item) => item.servicios.includes(servicioId))
    : [];
  const dias = disponibilidad.data?.dias ?? [];
  const diaSeleccionado = fecha
    ? (dias.find((item) => item.fecha === fecha) ?? null)
    : null;

  function volver() {
    if (paso === "profesional") {
      setPaso("servicio");
    } else if (paso === "dia") {
      setPaso("profesional");
    } else if (paso === "hora") {
      setHueco(null);
      setPaso("dia");
    } else if (paso === "resumen") {
      setHueco(null);
      setErrorReserva(null);
      setIdempotencia(null);
      setPaso("hora");
      void disponibilidad.refetch();
    }
  }

  function elegirServicio(id: string) {
    setServicioId(id);
    setMiembroId(null);
    setFecha(null);
    setHueco(null);
    setErrorReserva(null);
    setIdempotencia(null);
    setPaso("profesional");
  }

  function elegirProfesional(id: string | null) {
    setMiembroId(id);
    setFecha(null);
    setHueco(null);
    setErrorReserva(null);
    setIdempotencia(null);
    setPaso("dia");
  }

  function elegirDia(fechaElegida: string) {
    setFecha(fechaElegida);
    setHueco(null);
    setErrorReserva(null);
    setIdempotencia(null);
    setPaso("hora");
  }

  function elegirHueco(huecoElegido: HuecoPublico) {
    setHueco(huecoElegido);
    setErrorReserva(null);
    setIdempotencia(generarIdempotencia());
    setPaso("resumen");
  }

  function elegirOtraHora() {
    setHueco(null);
    setErrorReserva(null);
    setIdempotencia(null);
    setPaso("hora");
    void disponibilidad.refetch();
  }

  function reiniciar() {
    setServicioId(null);
    setMiembroId(null);
    setFecha(null);
    setHueco(null);
    setErrorReserva(null);
    setIdempotencia(null);
    reset();
    setPaso("servicio");
  }

  function nombreProfesional(id: string): string {
    return (
      profesionales.find((item) => item.id === id)?.nombre ?? "Profesional"
    );
  }

  const onSubmit = handleSubmit(async (valores) => {
    if (!servicioId || !hueco || enviando) {
      return;
    }
    setErrorReserva(null);
    setEnviando(true);
    const claveIdempotencia = idempotencia ?? generarIdempotencia();
    if (!idempotencia) {
      setIdempotencia(claveIdempotencia);
    }
    try {
      const respuesta = await fetch(
        `/api/publico/${encodeURIComponent(slug)}/reservas`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            servicioId,
            miembroId,
            inicio: hueco.inicio,
            cliente: valores,
            idempotencia: claveIdempotencia,
          }),
        },
      );
      let cuerpo: RespuestaApiReserva | null = null;
      try {
        cuerpo = (await respuesta.json()) as RespuestaApiReserva;
      } catch {
        cuerpo = null;
      }

      if (respuesta.ok && cuerpo && cuerpo.ok === true) {
        router.push(
          `/${slug}/confirmacion/${encodeURIComponent(cuerpo.tokenConfirmacion)}`,
        );
        return;
      }

      if (cuerpo && cuerpo.ok === false) {
        setErrorReserva({ codigo: cuerpo.codigo, mensaje: cuerpo.mensaje });
      } else {
        setErrorReserva({
          codigo: "error_interno",
          mensaje:
            "No pudimos confirmar tu cita. Intenta de nuevo en unos segundos.",
        });
      }
    } catch {
      setErrorReserva({
        codigo: "error_interno",
        mensaje:
          "No pudimos confirmar tu cita. Revisa tu conexión e intenta de nuevo.",
      });
    } finally {
      setEnviando(false);
    }
  });

  const indicePaso = ORDEN_PASOS.indexOf(paso);

  return (
    <section className="flex flex-col gap-5" aria-label="Reservar cita">
      <ol
        className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
        aria-label="Pasos de la reserva"
      >
        {ORDEN_PASOS.map((item, indice) => (
          <li
            key={item}
            aria-current={item === paso ? "step" : undefined}
            className={
              item === paso
                ? "font-semibold text-foreground"
                : indice < indicePaso
                  ? "text-foreground/80"
                  : undefined
            }
          >
            {indice + 1}. {ETIQUETA_PASO[item]}
          </li>
        ))}
      </ol>

      {paso === "servicio" ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">¿Qué servicio quieres?</h2>
          {servicios.length === 0 ? (
            <Alert>
              <AlertTitle>Sin servicios disponibles</AlertTitle>
              <AlertDescription>
                Este negocio todavía no tiene servicios para reservar.
              </AlertDescription>
            </Alert>
          ) : (
            <ul className="flex flex-col gap-2">
              {servicios.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={OPCION_BOTON}
                    onClick={() => elegirServicio(item.id)}
                  >
                    <span className="block font-medium">{item.nombre}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {descripcionDuracion(item.duracionMin)} ·{" "}
                      {formatearPrecioCop(
                        precioCentavosACop(item.precioCentavos),
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {paso === "profesional" && servicio ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              ¿Con quién quieres tu cita?
            </h2>
          </div>
          <p className="text-sm text-muted-foreground">
            {servicio.nombre} · {descripcionDuracion(servicio.duracionMin)}
          </p>
          <ul className="flex flex-col gap-2">
            <li>
              <button
                type="button"
                className={OPCION_BOTON}
                onClick={() => elegirProfesional(null)}
              >
                <span className="block font-medium">Cualquiera</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Te asignamos un profesional disponible
                </span>
              </button>
            </li>
            {profesionalesDelServicio.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={OPCION_BOTON}
                  onClick={() => elegirProfesional(item.id)}
                >
                  <span className="block font-medium">{item.nombre}</span>
                </button>
              </li>
            ))}
          </ul>
          {profesionalesDelServicio.length === 0 ? (
            <Alert>
              <AlertTitle>Sin profesionales disponibles</AlertTitle>
              <AlertDescription>
                Este servicio aún no tiene profesionales asignados. Prueba con
                otro servicio.
              </AlertDescription>
            </Alert>
          ) : null}
          <div>
            <Button type="button" variant="outline" onClick={volver}>
              Volver
            </Button>
          </div>
        </div>
      ) : null}

      {paso === "dia" && servicio ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Elige un día</h2>
          <p className="text-sm text-muted-foreground">
            {profesional
              ? `Con ${profesional.nombre}`
              : "Con el primer profesional disponible"}{" "}
            · {servicio.nombre}
          </p>
          {disponibilidad.isPending || disponibilidad.isLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Cargando horarios…
            </p>
          ) : disponibilidad.isError ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos cargar los horarios</AlertTitle>
              <AlertDescription>
                {disponibilidad.error instanceof Error
                  ? disponibilidad.error.message
                  : "Intenta de nuevo en unos segundos."}
              </AlertDescription>
              <div className="mt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void disponibilidad.refetch()}
                >
                  Reintentar
                </Button>
              </div>
            </Alert>
          ) : dias.length === 0 ? (
            <Alert>
              <AlertTitle>Sin horarios disponibles</AlertTitle>
              <AlertDescription>
                No hay horarios libres en los próximos {DIAS_CONSULTA} días.
                Prueba con otro profesional o servicio.
              </AlertDescription>
            </Alert>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {dias.map((dia) => (
                <li key={dia.fecha}>
                  <button
                    type="button"
                    className={OPCION_BOTON}
                    onClick={() => elegirDia(dia.fecha)}
                  >
                    <span className="block font-medium first-letter:uppercase">
                      {formatearFechaLocalLegible(dia.fecha)}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {dia.huecos.length}{" "}
                      {dia.huecos.length === 1 ? "hora libre" : "horas libres"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div>
            <Button type="button" variant="outline" onClick={volver}>
              Volver
            </Button>
          </div>
        </div>
      ) : null}

      {paso === "hora" && servicio && fecha ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Elige una hora</h2>
          <p className="text-sm text-muted-foreground first-letter:uppercase">
            {formatearFechaLocalLegible(fecha)}
          </p>
          {diaSeleccionado ? (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {diaSeleccionado.huecos.map((item) => (
                <li key={item.inicio}>
                  <button
                    type="button"
                    className="min-h-11 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    aria-label={`${horaDesdeIso(item.inicio)} con ${nombreProfesional(item.miembroId)}`}
                    onClick={() => elegirHueco(item)}
                  >
                    {horaDesdeIso(item.inicio)}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Alert>
              <AlertTitle>Ese día ya no tiene horarios</AlertTitle>
              <AlertDescription>
                Vuelve atrás y elige otra fecha.
              </AlertDescription>
            </Alert>
          )}
          <div>
            <Button type="button" variant="outline" onClick={volver}>
              Volver
            </Button>
          </div>
        </div>
      ) : null}

      {paso === "resumen" && servicio && hueco ? (
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-4"
          aria-label="Confirmar cita"
        >
          <h2 className="text-lg font-semibold">Resumen de tu cita</h2>
          <dl className="divide-y divide-border rounded-xl border border-border bg-background">
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Servicio</dt>
              <dd className="text-sm font-medium">{servicio.nombre}</dd>
            </div>
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Profesional</dt>
              <dd className="text-sm font-medium">
                {nombreProfesional(hueco.miembroId)}
                {miembroId ? null : (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Asignado por disponibilidad (elegiste «Cualquiera»)
                  </span>
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Fecha y hora</dt>
              <dd className="text-sm font-medium first-letter:uppercase">
                {formatearRangoHorarioBogota(
                  new Date(hueco.inicio),
                  new Date(hueco.fin),
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Duración</dt>
              <dd className="text-sm font-medium">
                {descripcionDuracion(servicio.duracionMin)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Precio</dt>
              <dd className="text-sm font-medium">
                {formatearPrecioCop(
                  precioCentavosACop(servicio.precioCentavos),
                )}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold">Tus datos</h3>

            <div className="grid gap-2">
              <Label htmlFor="cliente-nombre">Nombre completo</Label>
              <Input
                id="cliente-nombre"
                type="text"
                autoComplete="name"
                maxLength={120}
                placeholder="Ej.: María Pérez"
                className="min-h-11 text-base md:text-base"
                aria-invalid={errors.nombre ? true : undefined}
                aria-describedby={
                  errors.nombre ? "cliente-nombre-error" : undefined
                }
                {...register("nombre")}
              />
              {errors.nombre?.message ? (
                <p
                  id="cliente-nombre-error"
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {errors.nombre.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="cliente-telefono">Teléfono celular</Label>
              <Input
                id="cliente-telefono"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={30}
                placeholder="Ej.: 300 123 4567"
                className="min-h-11 text-base md:text-base"
                aria-invalid={errors.telefono ? true : undefined}
                aria-describedby={
                  errors.telefono
                    ? "cliente-telefono-error"
                    : "cliente-telefono-ayuda"
                }
                {...register("telefono")}
              />
              <p
                id="cliente-telefono-ayuda"
                className="text-xs text-muted-foreground"
              >
                Número colombiano de 10 dígitos. Puedes escribirlo con o sin
                +57.
              </p>
              {errors.telefono?.message ? (
                <p
                  id="cliente-telefono-error"
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {errors.telefono.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="cliente-correo">
                Correo electrónico (opcional)
              </Label>
              <Input
                id="cliente-correo"
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={254}
                placeholder="tucorreo@ejemplo.com"
                className="min-h-11 text-base md:text-base"
                aria-invalid={errors.correo ? true : undefined}
                aria-describedby={
                  errors.correo
                    ? "cliente-correo-error"
                    : "cliente-correo-ayuda"
                }
                {...register("correo")}
              />
              <p
                id="cliente-correo-ayuda"
                className="text-xs text-muted-foreground"
              >
                Si lo dejas, podremos enviarte la confirmación de tu cita.
              </p>
              {errors.correo?.message ? (
                <p
                  id="cliente-correo-error"
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {errors.correo.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <label
                htmlFor="cliente-autoriza-datos"
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-1 text-sm"
              >
                <input
                  id="cliente-autoriza-datos"
                  type="checkbox"
                  className={CAMPO_CHECKBOX}
                  aria-invalid={errors.autorizaDatos ? true : undefined}
                  aria-describedby={
                    errors.autorizaDatos
                      ? "cliente-autoriza-datos-error"
                      : undefined
                  }
                  {...register("autorizaDatos")}
                />
                <span>
                  Autorizo el tratamiento de mis datos personales para gestionar
                  esta cita.
                </span>
              </label>
              <Link
                href="/privacidad"
                target="_blank"
                className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
              >
                Cómo se usan tus datos
              </Link>
              {errors.autorizaDatos?.message ? (
                <p
                  id="cliente-autoriza-datos-error"
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {errors.autorizaDatos.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <label
                htmlFor="cliente-autoriza-whatsapp"
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-1 text-sm"
              >
                <input
                  id="cliente-autoriza-whatsapp"
                  type="checkbox"
                  className={CAMPO_CHECKBOX}
                  {...register("autorizaWhatsapp")}
                />
                <span>
                  Quiero recibir recordatorios de mi cita por WhatsApp
                  (opcional).
                </span>
              </label>
            </div>
          </div>

          {errorReserva ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos confirmar tu cita</AlertTitle>
              <AlertDescription>
                <p>{errorReserva.mensaje}</p>
                {esConflictoDeHorario(errorReserva.codigo) ? (
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={elegirOtraHora}
                      disabled={enviando}
                    >
                      Elegir otra hora
                    </Button>
                  </div>
                ) : null}
                {errorReserva.codigo === "servicio_no_disponible" ? (
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={reiniciar}
                      disabled={enviando}
                    >
                      Elegir otro servicio
                    </Button>
                  </div>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-col gap-2">
            <Button
              type="submit"
              className="min-h-11 w-full"
              disabled={enviando}
            >
              {enviando ? "Confirmando cita…" : "Confirmar cita"}
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={volver}
                disabled={enviando}
              >
                Cambiar horario
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={reiniciar}
                disabled={enviando}
              >
                Empezar de nuevo
              </Button>
            </div>
          </div>
        </form>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Reserva en {negocio.nombre} · Horarios de Colombia (UTC-5)
      </p>
      <Link
        href={`/${slug}`}
        className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Ver servicios del negocio
      </Link>
    </section>
  );
}
