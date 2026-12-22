export interface EstadoConfiguracion {
  servicioActivo: boolean;
  profesionalConServicio: boolean;
  profesionalConHorario: boolean;
  tieneCitas: boolean;
  /** Miembro atendible del dueño; `null` si no atiende citas. */
  miembroPropioId: string | null;
}

export interface PasoConfiguracion {
  clave: "servicio" | "asignacion" | "horario" | "compartir";
  titulo: string;
  detalle: string;
  href: string | null;
  hecho: boolean;
}

/** Pasos para recibir la primera reserva, en el orden en que se hacen. */
export function pasosConfiguracion(
  estado: EstadoConfiguracion,
): PasoConfiguracion[] {
  return [
    {
      clave: "servicio",
      titulo: "Crea tu primer servicio",
      detalle: "Nombre, duración y precio.",
      href: "/servicios",
      hecho: estado.servicioActivo,
    },
    {
      clave: "asignacion",
      titulo: "Elige quién hace cada servicio",
      detalle: "Edita a la persona y marca sus servicios.",
      href: "/equipo",
      hecho: estado.profesionalConServicio,
    },
    {
      clave: "horario",
      titulo: "Define los horarios de atención",
      detalle: "Los días y horas en que se puede reservar.",
      href: estado.miembroPropioId
        ? `/equipo/${estado.miembroPropioId}/horarios`
        : "/equipo",
      hecho: estado.profesionalConHorario,
    },
    {
      clave: "compartir",
      titulo: "Comparte tu enlace y recibe la primera reserva",
      detalle: "Haz una reserva de prueba para ver cómo queda.",
      href: null,
      hecho: estado.tieneCitas,
    },
  ];
}

export function configuracionCompleta(
  pasos: readonly PasoConfiguracion[],
): boolean {
  return pasos.every((paso) => paso.hecho);
}
