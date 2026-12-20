import type { DerechosPlan } from "@/config/planes";

export type RolMiembro = "owner" | "staff";
export type EstadoInvitacion = "pendiente" | "aceptada";

export interface MiembroEquipo {
  id: string;
  nombre: string;
  correo: string | null;
  rol: RolMiembro;
  esAtendible: boolean;
  activo: boolean;
  estadoInvitacion: EstadoInvitacion;
  userId: string | null;
  servicioIds: string[];
  creadoEn: Date;
}

export interface ServicioEquipo {
  id: string;
  nombre: string;
  activo: boolean;
}

export interface ResumenEquipo {
  miembros: MiembroEquipo[];
  servicios: ServicioEquipo[];
  derechos: DerechosPlan;
  profesionalesActivos: number;
}

export interface PerfilEquipoStaff {
  miembro: MiembroEquipo;
  serviciosAsignados: ServicioEquipo[];
}

export interface InvitacionPendiente {
  memberId: string;
  negocioNombre: string;
  rol: RolMiembro;
  creadoEn: Date;
}

export type CampoInvitacion = "nombre" | "correo";
export type CampoActualizacion =
  "nombre" | "activo" | "esAtendible" | "serviceIds";
export type CampoAceptacion = "password" | "confirmacionPassword";

export type ResultadoInvitacion =
  | { ok: true; miembro: MiembroEquipo; mensaje: string }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoInvitacion, string>>;
    };

export type ResultadoActualizacion =
  | { ok: true; miembro: MiembroEquipo }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoActualizacion, string>>;
    };

export type ResultadoCancelacion =
  { ok: true } | { ok: false; mensaje: string };

export type ResultadoAceptacion =
  | { ok: true; negocioId: string }
  | {
      ok: false;
      mensaje: string;
      campos?: Partial<Record<CampoAceptacion, string>>;
    };
