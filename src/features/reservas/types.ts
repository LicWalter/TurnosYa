/**
 * Tipos de la página pública. No incluyen datos de clientes: solo negocio,
 * servicios, profesionales y huecos reservables.
 */

export interface NegocioPublico {
  nombre: string;
  slug: string;
  zonaHoraria: string;
  moneda: string;
  /** Solo llega con plan Pro vigente. */
  colorMarca: string | null;
}

export interface ServicioPublico {
  id: string;
  nombre: string;
  duracionMin: number;
  precioCentavos: number;
}

export interface ProfesionalPublico {
  id: string;
  nombre: string;
  servicios: string[];
}

export interface DatosNegocioPublico {
  negocio: NegocioPublico;
  servicios: ServicioPublico[];
  profesionales: ProfesionalPublico[];
}

export interface ConfiguracionAgendaPublica {
  slotIntervalMin: number;
  minAdvanceMin: number;
  maxAdvanceDays: number;
}

export interface TramoPublico {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

export interface RangoPublico {
  inicio: string;
  fin: string;
}

export interface ProfesionalDisponibilidadPublica {
  id: string;
  nombre: string;
  tramos: TramoPublico[];
  bloqueos: RangoPublico[];
  citas: RangoPublico[];
}

export interface DatosDisponibilidadPublica {
  negocio: ConfiguracionAgendaPublica;
  servicio: ServicioPublico;
  profesionales: ProfesionalDisponibilidadPublica[];
}

export interface HuecoPublico {
  inicio: string;
  fin: string;
  miembroId: string;
}

export interface DiaPublico {
  fecha: string;
  huecos: HuecoPublico[];
}

export interface RespuestaDisponibilidadPublica {
  servicio: ServicioPublico;
  dias: DiaPublico[];
}

export const ESTADOS_CITA_PUBLICA = [
  "confirmada",
  "cancelada",
  "atendida",
  "no_asistio",
] as const;

export type EstadoCitaPublica = (typeof ESTADOS_CITA_PUBLICA)[number];

export const ETIQUETA_ESTADO_CITA: Record<EstadoCitaPublica, string> = {
  confirmada: "Confirmada",
  cancelada: "Cancelada",
  atendida: "Atendida",
  no_asistio: "No asistió",
};

/** Cita creada por la RPC pública; no incluye datos personales del cliente. */
export interface CitaPublicaReservada {
  inicio: string;
  fin: string;
  estado: EstadoCitaPublica;
  servicio: string;
  duracionMin: number;
  precioCentavos: number;
  profesional: string;
  negocio: string;
}

/** Datos que devuelve la lectura pública por token (sin PII del cliente). */
export interface CitaPublicaPorToken {
  negocio: {
    nombre: string;
    slug: string;
  };
  servicio: {
    nombre: string;
    duracionMin: number;
    precioCentavos: number;
  };
  profesional: string;
  inicio: string;
  fin: string;
  estado: EstadoCitaPublica;
}

export type CodigoErrorReserva =
  | "negocio_no_encontrado"
  | "datos_invalidos"
  | "consentimiento_requerido"
  | "telefono_invalido"
  | "servicio_no_disponible"
  | "profesional_no_disponible"
  | "horario_no_disponible"
  | "conflicto_horario"
  | "cupo_plan"
  | "plan_no_disponible"
  | "demasiados_intentos"
  | "error_interno";

export interface ReservaPublicaCreada {
  ok: true;
  cita: CitaPublicaReservada;
  tokenConfirmacion: string;
  expiraEn: string;
  repetida: boolean;
}

export interface ErrorReservaPublica {
  ok: false;
  codigo: CodigoErrorReserva | "solicitud_invalida";
  estadoHttp: number;
  mensaje: string;
  reintentarEnSegundos?: number;
}

export type ResultadoCrearReserva = ReservaPublicaCreada | ErrorReservaPublica;
