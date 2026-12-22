import type { EstadoCita } from "@/features/agenda/types";

/** Resumen de un cliente para la lista y la búsqueda del dueño. */
export interface ClienteResumen {
  id: string;
  nombre: string;
  telefono: string;
  correo: string | null;
  totalCitas: number;
}

/** Datos completos de un cliente del negocio (solo visibles al dueño). */
export interface ClienteDetalle {
  id: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  notas: string | null;
  autorizaDatos: boolean;
  autorizaWhatsapp: boolean;
  anonimizado: boolean;
  creadoEn: string;
  actualizadoEn: string;
}

/** Cita del historial de un cliente, con el snapshot del servicio. */
export interface CitaHistorial {
  id: string;
  inicio: string;
  fin: string;
  estado: EstadoCita;
  servicioNombre: string;
  duracionMin: number;
  precioCentavos: number;
  precioFinalCentavos: number | null;
  profesionalNombre: string;
  origen: "publico" | "panel";
}

export interface DetalleCliente {
  cliente: ClienteDetalle;
  historial: CitaHistorial[];
}

export interface DatosActualizacionNotas {
  id: string;
  notas: string | null;
}

export type CodigoErrorNotasCliente =
  "validacion" | "sin_permiso" | "no_encontrado" | "error_interno";

export type ResultadoNotasCliente =
  | { ok: true; cliente: ClienteDetalle }
  | {
      ok: false;
      codigo: CodigoErrorNotasCliente;
      mensaje: string;
      campos?: Partial<Record<"notas", string>>;
    };
