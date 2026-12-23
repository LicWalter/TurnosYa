export const ESTADOS_CITA = [
  "confirmada",
  "cancelada",
  "atendida",
  "no_asistio",
] as const;

export type EstadoCita = (typeof ESTADOS_CITA)[number];

export const VISTAS_AGENDA = ["dia", "semana"] as const;

export type VistaAgenda = (typeof VISTAS_AGENDA)[number];

export interface CitaAgenda {
  id: string;
  inicio: string;
  fin: string;
  estado: EstadoCita;
  servicioNombre: string;
  duracionMin: number;
  precioCentavos: number;
  precioFinalCentavos: number | null;
  memberId: string;
  profesionalNombre: string;
  clienteNombre: string | null;
  clienteTelefono: string | null;
  origen: "publico" | "panel";
}

export interface RespuestaAgenda {
  fecha: string;
  vista: VistaAgenda;
  desdeLocal: string;
  hastaLocal: string;
  inicio: string;
  fin: string;
  dias: string[];
  citas: CitaAgenda[];
}

export type CodigoErrorCambioEstado =
  | "validacion"
  | "transicion_invalida"
  | "no_encontrada"
  | "sin_permiso"
  | "error_interno";

export interface DatosCambioEstadoCita {
  id: string;
  estado: EstadoCita;
  precioFinalCop?: number;
}

export type ResultadoCambioEstado =
  | { ok: true; cita: CitaAgenda }
  | {
      ok: false;
      codigo: CodigoErrorCambioEstado;
      mensaje: string;
      campos?: Partial<Record<"precioFinalCop", string>>;
    };
