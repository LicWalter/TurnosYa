import { z } from "zod";

export const TIPOS_RECORDATORIO = ["confirmacion", "24h", "2h"] as const;
export type TipoRecordatorio = (typeof TIPOS_RECORDATORIO)[number];

export const CANALES_RECORDATORIO = ["correo", "whatsapp"] as const;
export type CanalRecordatorio = (typeof CANALES_RECORDATORIO)[number];

export const ESTADOS_RECORDATORIO = [
  "programado",
  "procesando",
  "enviado",
  "fallido",
  "omitido",
  "cancelado",
] as const;
export type EstadoRecordatorio = (typeof ESTADOS_RECORDATORIO)[number];

export const LOTE_RECORDATORIOS_POR_DEFECTO = 20;
export const MAX_LOTE_RECORDATORIOS = 100;

const fechaBd = z
  .union([z.date(), z.string()])
  .transform((valor) => (valor instanceof Date ? valor : new Date(valor)));

/**
 * Fila que devuelve `public.reclamar_recordatorios`. La ruta del cron valida
 * la forma antes de construir mensajes para no confiar en datos inesperados.
 */
export const esquemaRecordatorioReclamado = z.object({
  id: z.uuid(),
  business_id: z.uuid(),
  appointment_id: z.uuid(),
  canal: z.enum(CANALES_RECORDATORIO),
  tipo: z.enum(TIPOS_RECORDATORIO),
  intentos: z.number().int().positive(),
  negocio_nombre: z.string().min(1),
  negocio_slug: z.string().min(1),
  cliente_nombre: z.string(),
  cliente_correo: z.string().nullable(),
  cliente_telefono: z.string(),
  cliente_autoriza_whatsapp: z.boolean(),
  plan: z.enum(["gratis", "basico", "pro"]),
  servicio_nombre: z.string().min(1),
  profesional_nombre: z.string().min(1),
  inicio: fechaBd,
  fin: fechaBd,
});

export type RecordatorioReclamado = z.infer<
  typeof esquemaRecordatorioReclamado
>;

const PATRON_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Validación mínima y compartida del correo antes de intentar enviarlo. */
export function esCorreoValido(correo: string | null | undefined): boolean {
  if (!correo) {
    return false;
  }
  const normalizado = correo.trim();
  return normalizado.length <= 254 && PATRON_CORREO.test(normalizado);
}
