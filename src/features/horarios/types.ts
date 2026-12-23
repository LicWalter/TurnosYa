export interface TramoHorario {
  id: string;
  memberId: string;
  diaSemana: number;
  /** Hora local de Colombia en formato `HH:MM` (sin zona horaria). */
  horaInicio: string;
  /** Hora local de Colombia en formato `HH:MM` (sin zona horaria). */
  horaFin: string;
}

export interface BloqueoHorario {
  id: string;
  memberId: string;
  /** Instante UTC de inicio del bloqueo. */
  inicio: Date;
  /** Instante UTC de fin del bloqueo. */
  fin: Date;
  motivo: string | null;
}

export interface MiembroHorarios {
  id: string;
  nombre: string;
  activo: boolean;
  esAtendible: boolean;
}

export interface ResumenHorarios {
  miembro: MiembroHorarios;
  tramos: TramoHorario[];
  bloqueos: BloqueoHorario[];
  puedeEditar: boolean;
}

export type CampoTramo = "diaSemana" | "horaInicio" | "horaFin";
export type CampoBloqueo = "inicioLocal" | "finLocal" | "motivo";

export type ResultadoTramo =
  | { ok: true; tramo: TramoHorario }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoTramo, string>>;
    };

export type ResultadoBloqueo =
  | { ok: true; bloqueo: BloqueoHorario }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoBloqueo, string>>;
    };

export type ResultadoEliminar = { ok: true } | { ok: false; mensaje: string };
