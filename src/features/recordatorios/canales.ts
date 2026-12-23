import { formatearFechaHoraBogota } from "@/lib/fechas";
import type { CorreoSalida } from "@/lib/email";
import {
  esCorreoValido,
  type RecordatorioReclamado,
  type TipoRecordatorio,
} from "./schemas";

/**
 * Construye el correo del recordatorio con el enlace para cancelar o
 * reprogramar, si la app tiene una URL pública. Todo el texto está en español y la fecha se muestra en hora
 * local de Colombia.
 */

interface TextoPorTipo {
  asunto: (negocio: string) => string;
  introduccion: (negocio: string) => string;
}

const TEXTOS: Record<TipoRecordatorio, TextoPorTipo> = {
  confirmacion: {
    asunto: (negocio) => `Confirmación de tu cita en ${negocio}`,
    introduccion: (negocio) => `Confirmamos tu cita en ${negocio}.`,
  },
  "24h": {
    asunto: (negocio) => `Recordatorio: tu cita en ${negocio} es en 24 horas`,
    introduccion: (negocio) =>
      `Te recordamos tu cita en ${negocio}, programada dentro de aproximadamente 24 horas.`,
  },
  "2h": {
    asunto: (negocio) => `Recordatorio: tu cita en ${negocio} es en 2 horas`,
    introduccion: (negocio) =>
      `Te recordamos tu cita en ${negocio}, programada dentro de aproximadamente 2 horas.`,
  },
};

function nombreParaSaludo(nombre: string): string {
  const limpio = nombre.trim();
  return limpio.length > 0 ? limpio : "cliente";
}

export function construirMensajeCorreoRecordatorio(
  recordatorio: RecordatorioReclamado,
  enlaceGestion: string | null = null,
): CorreoSalida | null {
  if (!esCorreoValido(recordatorio.cliente_correo)) {
    return null;
  }
  const texto = TEXTOS[recordatorio.tipo];
  const fecha = formatearFechaHoraBogota(recordatorio.inicio);
  const lineas = [
    `Hola ${nombreParaSaludo(recordatorio.cliente_nombre)},`,
    "",
    texto.introduccion(recordatorio.negocio_nombre),
    "",
    `Servicio: ${recordatorio.servicio_nombre}`,
    `Profesional: ${recordatorio.profesional_nombre}`,
    `Fecha y hora: ${fecha} (hora de Colombia)`,
    "",
    ...(enlaceGestion
      ? [
          "Para cancelar o cambiar la hora de tu cita, entra aquí:",
          enlaceGestion,
        ]
      : ["Si no puedes asistir, comunícate con el negocio."]),
  ];

  return {
    para: recordatorio.cliente_correo!.trim().toLowerCase(),
    asunto: texto.asunto(recordatorio.negocio_nombre),
    texto: lineas.join("\n"),
  };
}
