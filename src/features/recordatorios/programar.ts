import { normalizarTelefonoColombiano } from "@/lib/telefono";

/**
 * Planificación pura de recordatorios.
 *
 * Las mismas reglas se aplican en `public.crear_reserva_publica` (migración
 * 0019) al crear la cita; esta función existe para probar las reglas con reloj
 * falso y documentar el comportamiento esperado:
 * - en planes pagos (Básico/Pro) con consentimiento de WhatsApp se programa
 *   WhatsApp; el correo queda como respaldo si el envío falla;
 * - en Gratis, o sin consentimiento de WhatsApp, se programa correo solo si
 *   el cliente lo dejó;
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
  canal: "correo" | "whatsapp";
  programadoPara: Date;
}

export interface DatosPlanificacion {
  inicio: Date;
  ahora: Date;
  correo: string | null | undefined;
  plan?: "gratis" | "basico" | "pro";
  autorizaWhatsapp?: boolean;
  telefono?: string | null;
}

export function planificarRecordatorios({
  inicio,
  ahora,
  correo,
  plan = "gratis",
  autorizaWhatsapp = false,
  telefono,
}: DatosPlanificacion): PlanRecordatorio[] {
  const inicioMs = inicio.getTime();
  const ahoraMs = ahora.getTime();
  if (Number.isNaN(inicioMs) || Number.isNaN(ahoraMs)) {
    return [];
  }

  const usaWhatsapp =
    (plan === "basico" || plan === "pro") &&
    autorizaWhatsapp &&
    normalizarTelefonoColombiano(telefono ?? "") !== null;

  if (!usaWhatsapp && (!correo || correo.trim().length === 0)) {
    return [];
  }

  const canal: PlanRecordatorio["canal"] = usaWhatsapp ? "whatsapp" : "correo";
  const restante = inicioMs - ahoraMs;
  const planRecordatorios: PlanRecordatorio[] = [
    {
      tipo: "confirmacion",
      canal,
      programadoPara: new Date(ahoraMs),
    },
  ];

  if (restante >= HORAS_AVISO_24H * MS_POR_HORA) {
    planRecordatorios.push({
      tipo: "24h",
      canal,
      programadoPara: new Date(inicioMs - HORAS_AVISO_24H * MS_POR_HORA),
    });
  }

  if (restante >= HORAS_AVISO_2H * MS_POR_HORA) {
    planRecordatorios.push({
      tipo: "2h",
      canal,
      programadoPara: new Date(inicioMs - HORAS_AVISO_2H * MS_POR_HORA),
    });
  }

  return planRecordatorios;
}
