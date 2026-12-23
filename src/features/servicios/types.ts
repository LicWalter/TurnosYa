export interface Servicio {
  id: string;
  nombre: string;
  duracionMin: number;
  precioCentavos: number;
  activo: boolean;
  actualizadoEn: Date;
}

export type CampoServicio = "nombre" | "duracionMin" | "precioCop";

export type ResultadoServicio =
  | { ok: true; servicio: Servicio }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoServicio, string>>;
    };
