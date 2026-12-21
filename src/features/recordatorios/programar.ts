/**
 * Planificación pura de recordatorios por correo.
 *
 * Las mismas reglas se aplican en `public.crear_reserva_publica` (migración
 * 0018) al crear la cita; esta función existe para probar las reglas con reloj
 * falso y documentar el comportamiento esperado:
 * - sin correo no se crea ningún envío;
 * - la confirmación se programa para el instante de la reserva;
 * - el aviso de 24 h solo existe si faltan 24 h o más y se programa a las
 *   `inicio - 24 h`;
 * - el aviso de 2 h solo existe si faltan 2 h o más y se programa a las
 *   `inicio - 2 h`.
 */

export const HORAS_AVISO_24H = 24;
export const HORAS_AVISO_2H = 2;
export const MS_POR_HORA = 3_600_000;

export interface PlanRecordatorio {
  tipo: "confirmacion" | "24h" | "2h";
  canal: "correo";
  programadoPara: Date;
}

export interface DatosPlanificacion {
  inicio: Date;
  ahora: Date;
  correo: string | null | undefined;
}

export function planificarRecordatorios({
  inicio,
  ahora,
  correo,
}: DatosPlanificacion): PlanRecordatorio[] {
  if (!correo || correo.trim().length === 0) {
    return [];
  }
  const inicioMs = inicio.getTime();
  const ahoraMs = ahora.getTime();
  if (Number.isNaN(inicioMs) || Number.isNaN(ahoraMs)) {
    return [];
  }

  const restante = inicioMs - ahoraMs;
  const plan: PlanRecordatorio[] = [
    {
      tipo: "confirmacion",
      canal: "correo",
      programadoPara: new Date(ahoraMs),
    },
  ];

  if (restante >= HORAS_AVISO_24H * MS_POR_HORA) {
    plan.push({
      tipo: "24h",
      canal: "correo",
      programadoPara: new Date(inicioMs - HORAS_AVISO_24H * MS_POR_HORA),
    });
  }

  if (restante >= HORAS_AVISO_2H * MS_POR_HORA) {
    plan.push({
      tipo: "2h",
      canal: "correo",
      programadoPara: new Date(inicioMs - HORAS_AVISO_2H * MS_POR_HORA),
    });
  }

  return plan;
}
