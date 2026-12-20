/**
 * Tipos de la página pública. No incluyen datos de clientes: solo negocio,
 * servicios, profesionales y huecos reservables.
 */

export interface NegocioPublico {
  nombre: string;
  slug: string;
  zonaHoraria: string;
  moneda: string;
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
